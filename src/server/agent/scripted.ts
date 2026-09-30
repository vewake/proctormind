import "server-only";
import type { AgentTurnRequest, PracticeDifficulty, PracticeSettings } from "@/lib/types";
import { PRACTICE_DIFFICULTIES } from "@/lib/types";
import { offersHint } from "@/lib/intent";
import { practiceTopic } from "@/lib/roles";
import { complexityRank, hash32, isUntouchedStarter, overlap, plainText, truncate } from "./code-facts";
import type { ItemContext, TurnContext } from "./context";
import { failureClass } from "./events";
import { PRACTICE_STUCK_SEC, type AdvancePlan, type TurnFacts } from "./policy";

/**
 * Deterministic interviewer used when the LLM is off or fails, and for confirmation lines (always — they
 * must be fast and exact). Varied templates per trigger, driven by the item's follow-ups/hints, the
 * candidate's first name and simple heuristics (complexity claims vs loop nesting, failing sample tests,
 * hint requests). Same inputs → same words. May end with a control marker (<<CONFIRM>>, <<OFFER_NEXT>>),
 * which turn.ts strips like the model's.
 */
export function scriptedReply(ctx: TurnContext, req: AgentTurnRequest, f: TurnFacts, plan?: AdvancePlan): string {
  const item = ctx.item;
  const practice = ctx.practice != null;
  const first = ctx.user.firstName;
  const named = (s: string) => (first ? `${s}, ${first}` : s);

  if (plan?.confirmed === "yes") {
    if (plan.end) return practice ? "Sure, let's wrap up here." : "Sure, let's wrap up.";
    return plan.skip ? "Okay, skipping this one." : "Sure, on to the next one.";
  }
  if (plan?.confirmed === "no") return "No problem, take your time.";
  if (plan?.confirm) return `${confirmPrompt(ctx, f, plan)} <<CONFIRM>>`;
  if (plan?.end) return practice ? "Sure, let's wrap up here." : "Sure, let's wrap up.";
  if (plan?.must) {
    const seedA = `${ctx.interview.id}:adv:${ctx.history.length}`;
    if (plan.last) return ["Thanks, that covers it.", "Good, that's a complete answer."][hash32(seedA) % 2];
    if (plan.skip) return "Okay, skipping this one.";
    if (f.acceptsOffer || f.intent?.kind === "skip") return ["Sure, here's the next one.", "Great, let's go to the next one."][hash32(seedA) % 2];
    if (item?.row.kind === "mcq") return "Okay, moving on.";
    return ["Good, that covers it. Let's move to the next one.", "Thanks, that's clear. Let's go to the next question.", "Got it. Let's move on to the next one."][hash32(seedA) % 3];
  }
  const kind = item?.row.kind;
  const seed = `${ctx.interview.id}:${req.trigger}:${item?.row.id ?? ""}:${ctx.history.length}`;
  const pick = (options: string[]) => options[hash32(seed) % options.length];
  const nextFollowUp = item?.followUps.find((x) => !x.asked)?.text;
  const nextHint = item?.hints.find((x) => !x.given)?.text;

  switch (req.trigger) {
    case "session_start": {
      const hello = practice
        ? pick([`${named("Hi")}, I'm Mira — I'll be your practice partner today.`, `${named("Hey")}, I'm Mira. Let's practice together.`])
        : pick([`${named("Hi")}, I'm Mira, and I'll be your interviewer today.`, `${named("Hey")}, I'm Mira — thanks for joining.`, `${named("Hi")}, I'm Mira. Good to meet you.`]);
      const expectations = practice
        ? "There's no clock here, so take your time, think out loud, and ask me for a hint whenever you want one."
        : "Think out loud as you work — this is a conversation, and you can always type in the chat instead.";
      if (kind === "conceptual" && item?.conceptual) return `${hello} ${expectations} Let's start here: ${asQuestion(item.conceptual.prompt)}`;
      if (kind === "mcq") return `${hello} ${expectations} We'll open with some quick multiple-choice questions, and I'll stay quiet so you can keep moving.`;
      if (kind === "coding") return `${hello} ${expectations} The first problem is on your screen — read it through, then walk me through your approach before you code.`;
      return `${hello} ${expectations}`;
    }

    case "item_started": {
      if (req.event?.resumed === true) return `${named("Welcome back")}. Pick up where you left off — where were you?`;
      if (kind === "mcq") return pick(["Next up, a few multiple-choice questions. Work at your own pace — I'll stay quiet.", "Let's do a quick multiple-choice round. I'll keep quiet so you can focus."]);
      if (kind === "conceptual" && item?.conceptual) return `${pick(["Here's the next one.", "Next question.", "Let's switch gears."])} ${asQuestion(item.conceptual.prompt)}`;
      const title = item ? item.title : "this problem";
      return pick([
        `Next up is ${title}. Before you write any code, walk me through how you'd approach it.`,
        `Let's look at ${title}. Take a minute to read it, then talk me through your first idea.`,
        `Okay, ${title}. What's your initial approach, and what would it cost in time?`,
      ]);
    }

    case "candidate_spoke":
      return respond(ctx, req, f, plan, pick, nextFollowUp, nextHint);

    case "run_result": {
      const run = f.run;
      if (!run) return "Okay. What did you see?";
      if (run.allPassed) return pick([`All ${run.total} sample tests pass. Before you submit, which edge cases worry you?`, "The samples are green. What inputs would you test before trusting it?"]);
      if (run.errorKind === "compile") return "It didn't compile. Take a look at the error — what's it pointing at?";
      if (run.errorKind === "timeout") return "That run timed out. Where do you think the time is going?";
      if (run.errorKind === "runtime") return "It crashed on one of the samples. What do you think triggers that?";
      const ff = run.firstFailure;
      if (ff?.expected !== undefined && ff.actual !== undefined && ff.expected.length < 40 && ff.actual.length < 40)
        return `Test ${ff.index} expected ${ff.expected.trim()} but got ${ff.actual.trim() || "nothing"}. What do you think is happening there?`;
      return `${run.passed} of ${run.total} samples pass. What's different about the failing case?`;
    }

    case "submitted": {
      const tip = f.suggest ? ` ${f.suggest.line}` : "";
      if (practice && kind === "coding" && item?.solved) {
        const offer = plan?.offer ? " Want to talk through the complexity, or try the next one? <<OFFER_NEXT>>" : " What's the time and space complexity?";
        return `${pick(["Nice — that passes every test.", "That passes every test."])}${tip}${offer}`;
      }
      if (practice && kind === "conceptual" && item) {
        const e = item.evaluation?.kind === "conceptual" ? item.evaluation : null;
        const covered = e?.coveredPoints[0];
        const missed = e?.missedPoints[0];
        const a = covered ? `Good — you covered ${shortPoint(covered)}.` : "Thanks, that's in.";
        const b = missed ? ` One point you didn't cover: ${shortPoint(missed)}.` : "";
        return `${a}${b}${tip}${plan?.offer ? " Want another angle, or the next one? <<OFFER_NEXT>>" : ""}`;
      }
      if (kind === "coding") {
        const e = item?.evaluation?.kind === "coding" ? item.evaluation : null;
        if (e && e.correctness < 1) {
          if (practice && item && item.failedSubmits >= 2) return `Close. It looks like ${failureClass(e)}. How would you handle that?`;
          if (practice) return pick(["Not every test passed yet. What kind of input do you think could trip it up?", "Some tests didn't pass. Walk me through what your code does on the smallest possible input."]);
          return pick(["Submitted — a few hidden tests didn't pass. Which inputs do you think might break it?", "It's in, though not every test passed. Any guess which edge case slipped through?"]);
        }
        const claimed = [...(item?.candidateTurns ?? [])].reverse().find((t) => t.analysis?.claimedComplexity)?.analysis?.claimedComplexity;
        const measured = e?.complexity?.estimated && e.complexity.estimated !== "unknown" ? e.complexity.estimated : null;
        if (claimed && measured && complexityRank(claimed) >= 0 && complexityRank(measured) > complexityRank(claimed))
          return `You mentioned ${claimed}, but it scaled more like ${measured} in our runs. Where could that extra cost come from?`;
        if (!claimed) return pick(["Nice, it's in. What's the time and space complexity of your solution?", "Submitted. Walk me through the time and space complexity."]);
        return nextFollowUp ? `Good. ${asQuestion(nextFollowUp)}` : "Good. How would this hold up if the input were a hundred times larger?";
      }
      if (kind === "conceptual") return nextFollowUp ? `Thanks. One more angle: ${asQuestion(nextFollowUp)}` : "Thanks, that's in. Anything you'd add?";
      if (practice && item) return `${mcqExplanation(item)}${tip}`;
      return "What made you pick that option?";
    }

    case "mcq_answered":
      if (item?.submitted || req.event?.kind === "mcq") {
        if (practice && item) {
          const e = item.evaluation?.kind === "mcq" ? item.evaluation : null;
          if (e?.correct) return `Right. ${f.suggest?.line ?? "Nice."}`;
          return `${mcqExplanation(item)}${f.suggest ? ` ${f.suggest.line}` : ""}`;
        }
        return pick(["Quick one before you move on: what made you pick that option?", "What pointed you to that answer?"]);
      }
      return "Go with your best reasoning and keep moving.";

    case "coding_idle": {
      if (kind === "conceptual") return pick(["Take your time. Want me to rephrase that, or start from a concrete example in your own work?", "No rush. Would it help if I rephrased the question?"]);
      const secOnItem = item?.secOnItem ?? 0;
      if (practice) {
        const offered = item?.interviewerTurns.some((t) => offersHint(t.text)) ?? false;
        if (secOnItem >= PRACTICE_STUCK_SEC && !offered && (nextHint || !item?.assist?.hintsExhausted))
          return "You've been on this one a while — would you like a hint?";
        return pick(["How's it going? Tell me where your head's at.", "Take your time — what are you trying right now?"]);
      }
      if (secOnItem > 480 && nextHint) return `Let me give you a nudge: ${truncate(plainText(nextHint), 160)} Does that spark anything?`;
      return pick(["How's it going? Tell me where your head's at.", "Take your time — what are you weighing right now?", "Talk me through what you're thinking at the moment."]);
    }

    case "code_progress":
      return pick(["You've got a good amount written. Walk me through what you have so far.", "Before you go further, talk me through the code you've written.", "Can you walk me through the main loop you've got there?"]);

    case "settings_changed":
      return settingsChangeLine(ctx, req);

    case "assist_revealed": {
      const what = req.event?.what;
      if (what === "solution") {
        if (kind === "conceptual") return "Compare those points with what you said — which one would you add to your answer?";
        return "Have a look at the key idea there, then try writing it yourself without peeking.";
      }
      if (kind === "conceptual") return "Take a moment with that — how would you work it into your answer?";
      if (kind === "mcq") return "That rules one out — what's your best pick now?";
      return pick(["Take a moment with that hint — how does it change your approach?", "See if that hint unlocks something. What would you try first?"]);
    }

    case "time_warning": {
      const m = Math.max(1, Math.round(f.minutesLeft));
      return `Quick heads-up: about ${m} minute${m === 1 ? "" : "s"} left. ${kind === "coding" ? "Focus on getting a working solution submitted." : "Keep a steady pace."}`;
    }

    case "session_end":
      if (practice) return `${named("Nice work today")}. Your practice summary is being prepared now.`;
      if (req.event?.reason === "user") return `${named("Thanks")} — we'll stop here. Your report is being prepared now.`;
      if (req.event?.reason === "done") return `${named("That's all the questions")}. Thanks for thinking out loud with me — your report is being prepared now.`;
      return pick([
        `${named("That's time")}. Thanks for walking me through your thinking today — your report is being prepared now.`,
        `${named("We're done")}. Thanks for thinking out loud with me; your report will be ready in a moment.`,
      ]);
  }
}

function respond(
  ctx: TurnContext,
  req: AgentTurnRequest,
  f: TurnFacts,
  plan: AdvancePlan | undefined,
  pick: (o: string[]) => string,
  nextFollowUp: string | undefined,
  nextHint: string | undefined,
): string {
  const item = ctx.item;
  const kind = item?.row.kind;
  const practice = ctx.practice != null;
  const utter = (req.utterance ?? "").trim();
  const words = utter.split(/\s+/).filter(Boolean).length;

  if (f.smallTalk) return "Yes, I can hear you clearly. Go ahead whenever you're ready.";
  if (f.asksIfHuman) return "I'm an AI interviewer, here to run a realistic practice session with you. Let's keep going — where were you?";
  // their question was cut off mid-introduction: ask it again
  if (kind === "conceptual" && item?.conceptual && item.introCutOff && !f.substantive) return `Sure — here's the question: ${asQuestion(item.conceptual.prompt)}`;
  if (kind === "mcq" && !item?.submitted && practice && f.hintRequested) return "You can reveal a hint on screen — it rules out one option.";
  if (kind === "mcq" && !item?.submitted) return "I'll let you work through this one — go with your best reasoning.";
  if (kind === "mcq" && item?.submitted && (practice || f.isQuestion) && item.mcq) return mcqExplanation(item);

  if (f.hintRequested) {
    if (kind === "coding" && item?.assist?.solution) return "The reference solution is on your screen now — which part would you like to talk through?";
    if (kind === "coding" && nextHint) return `Here's a nudge: ${truncate(plainText(nextHint), 170)} What does that suggest?`;
    if (kind === "coding" && practice) return "That's all the hints I have for this one. You can reveal the solution on screen if you'd like, or tell me where you're stuck.";
    if (kind === "coding") return "Try a small example by hand first. What do you notice you keep recomputing?";
    if (kind === "conceptual" && practice && item) {
      const missed = missedPoint(item, utter);
      if (missed) return `Here's an angle: think about ${shortPoint(missed)}. How does that fit in?`;
    }
    return "Think about a concrete situation from your own work where this came up. What happened?";
  }

  if (f.claim && kind === "coding") {
    const cf = f.codeFacts;
    if (cf && cf.loopDepth >= 2 && complexityRank(f.claim) <= complexityRank("O(n)"))
      return `You said ${f.claim}, but I see a loop nested inside another loop. Walk me through why that's still ${f.claim}.`;
    if (cf && cf.sorts && complexityRank(f.claim) < complexityRank("O(n log n)"))
      return `You said ${f.claim}, but you're sorting. How does the sort factor into that?`;
    return pick(["Makes sense. And what about space?", "Okay. Could you do better on time, or is that the floor here?", "Got it. What would change if the input didn't fit in memory?"]);
  }

  if (f.isQuestion) return pick(["Good thing to pin down. Make a reasonable assumption, say it out loud, and I'll flag it if it's off.", "Your call — state your assumption and go with it."]);
  if (words < 6) return pick(["Can you say a bit more about that?", "Go on — what's your next step?", "Okay. What are you thinking?"]);

  if (kind === "conceptual" && item) {
    if (practice && f.complete) return conceptFeedback(item, utter, plan?.offer ?? false);
    const probes = item.interviewerTurns.filter((t) => t.trigger === "candidate_spoke").length;
    if (probes >= 2 || !nextFollowUp) return "That's a solid picture. Anything you'd add?";
    return asQuestion(nextFollowUp);
  }
  if (kind === "coding") {
    if (item?.submitted && plan?.offer) return pick(["Good, that wraps this one up nicely. Ready for the next one? <<OFFER_NEXT>>", "Nice. Want to try the next one? <<OFFER_NEXT>>"]);
    if (!ctx.code?.code.trim() || (f.codeFacts?.lines ?? 0) < 4)
      return pick(["That sounds workable. What's the time complexity of that approach?", "Okay. Which data structure are you reaching for, and why?", "Before you code it, what edge cases do you want to handle?"]);
    if (item?.submitted && nextFollowUp) return asQuestion(nextFollowUp);
    return pick(["Okay. What's the trickiest edge case for what you've written?", "Got it. How are you tracking what you've already seen?", nextFollowUp ? asQuestion(nextFollowUp) : "What would you test first once it runs?"]);
  }
  if (ctx.interview.mode === "behavioral")
    return pick(["What did you personally do there, as opposed to the team?", "How did it turn out — what changed, and how did you know?", "Looking back, what would you do differently?"]);
  if (ctx.interview.mode === "resume") return pick(["Interesting. What was the hardest trade-off there?", "What would you do differently if you rebuilt it today?", "How did you know it was working — what did you measure?"]);
  return pick(["Got it. Tell me more about why you'd go that way.", "Okay. What's the trade-off there?"]);
}

/** "Do you want to skip this one?" — deliberately without the word "yes", so an echo of it can't confirm */
function confirmPrompt(ctx: TurnContext, f: TurnFacts, plan: AdvancePlan): string {
  const item = ctx.item;
  if (plan.confirm === "end") {
    if (ctx.practice) return "Do you want to end this practice session?";
    if (plan.last && (f.intent?.kind === "skip" || f.acceptsOffer)) return "That's the last question — do you want to end the interview here?";
    return "Do you want to end the interview here?";
  }
  if (item?.row.kind === "coding" && !item.submitted) {
    const content = item.row.content;
    const starter = content.kind === "coding" && ctx.code ? content.starterCode[ctx.code.language] : null;
    const edited = Boolean(ctx.code?.code.trim()) && !isUntouchedStarter(ctx.code!.code, starter);
    return edited
      ? "Do you want to skip this problem? Your code won't be submitted — you can submit what you have instead."
      : "Do you want to skip this problem?";
  }
  return "Do you want to skip this question?";
}

/** practice: why the right option is right (MCQ answer key is fine to discuss once submitted) */
function mcqExplanation(item: ItemContext): string {
  const mcq = item.mcq;
  if (!mcq) return "Take a look at the explanation on screen.";
  const e = item.evaluation?.kind === "mcq" ? item.evaluation : null;
  const letter = String.fromCharCode(65 + mcq.answerIndex);
  const why = sentencesUpTo(plainText(mcq.explanation), 220);
  const lead = e && !e.correct ? `Not quite — the answer is ${letter}.` : `The answer is ${letter}.`;
  return why ? `${lead} ${/[.?!…]$/.test(why) ? why : `${why}.`}` : lead;
}

/** practice: covered / missed rubric points, then the choice of another angle or the next question */
function conceptFeedback(item: ItemContext, utterance: string, offer: boolean): string {
  const said = saidOnItem(item, utterance);
  const scored = (item.conceptual?.rubric ?? []).map((p) => ({ p, o: overlap(p, said) }));
  const best = [...scored].sort((a, b) => b.o - a.o)[0];
  const covered = best && best.o >= 0.15 ? best.p : null;
  const missed = missedPoint(item, utterance, covered);
  const a = covered ? `Good — you covered ${shortPoint(covered)}.` : "Good start.";
  const b = missed ? ` One point you didn't cover: ${shortPoint(missed)}.` : " That hits the key points.";
  return `${a}${b}${offer ? " Want another angle, or the next one? <<OFFER_NEXT>>" : ""}`;
}

function saidOnItem(item: ItemContext, utterance: string): string {
  return [...item.candidateTurns.map((t) => t.text), utterance].join(" ");
}

function missedPoint(item: ItemContext, utterance: string, except?: string | null): string | null {
  const said = saidOnItem(item, utterance);
  return (item.conceptual?.rubric ?? []).find((p) => p !== except && overlap(p, said) < 0.25) ?? null;
}

/** a rubric point short enough to say: no parentheticals, cut at a comma within ~14 words */
function shortPoint(point: string): string {
  let t = plainText(point)
    .replace(/\s*\([^)]*\)/g, "")
    .replace(/\s+/g, " ")
    .trim()
    // "Response semantics: HTTP 429 …" → "HTTP 429 …"
    .replace(/^[A-Z][\w-]*(?: [\w-]+){0,2}: /, "")
    .replace(/[.;:]+$/, "");
  const w = t.split(" ");
  if (w.length > 14) {
    const head = w.slice(0, 14).join(" ");
    const cut = Math.max(head.lastIndexOf(","), head.lastIndexOf(";"));
    t = cut > 20 ? head.slice(0, cut) : w.slice(0, 12).join(" ");
  }
  return lowerFirst(t);
}

/** whole sentences up to `max` characters (the first one truncated if it alone is longer) */
function sentencesUpTo(text: string, max: number): string {
  const parts = text.split(/(?<=[.!?])\s+/);
  let out = "";
  for (const p of parts) {
    if ((out ? out.length + 1 : 0) + p.length > max) break;
    out = out ? `${out} ${p}` : p;
  }
  return out || truncate(text, max);
}

const DIFFICULTY_RANK: Record<Exclude<PracticeDifficulty, "adaptive">, number> = { easy: 1, medium: 2, hard: 3 };

/** settings_changed: one short line — "Okay — stepping up to Hard from the next question." */
export function settingsChangeLine(ctx: TurnContext, req: AgentTurnRequest): string {
  const next = readSettings(req.event?.settings) ?? ctx.practice;
  const prev = readSettings(req.event?.previous ?? req.event?.prev);
  if (!next) return "Okay — your new settings kick in from the next question.";
  const label = PRACTICE_DIFFICULTIES[next.difficulty]?.label ?? next.difficulty;
  const topics = next.topics.map((id) => practiceTopic(id)?.label).filter((l): l is string => Boolean(l));
  const focus = topics.length ? joinList(topics.slice(0, 3).map((t) => lowerFirst(t.replace(/ & /g, " and ")))) : null;
  const focusLine = focus ? `Okay — from the next question I'll focus on ${focus}.` : null;
  if (prev && prev.difficulty === next.difficulty) return focusLine ?? "Okay — updated from the next question.";
  if (next.difficulty === "adaptive") return "Okay — I'll adapt the difficulty to how you're doing, starting with the next question.";
  // without the previous settings, compare with the current question's level
  const itemRank = ctx.item ? (ctx.item.row.difficulty <= 2 ? 1 : ctx.item.row.difficulty >= 4 ? 3 : 2) : null;
  const before = prev ? (prev.difficulty === "adaptive" ? null : DIFFICULTY_RANK[prev.difficulty]) : itemRank;
  const now = DIFFICULTY_RANK[next.difficulty];
  if (before != null && now > before) return `Okay — stepping up to ${label} from the next question.`;
  if (before != null && now < before) return `Okay — easing off to ${label} from the next question.`;
  return !prev && focusLine ? focusLine : `Okay — ${label} questions from the next one.`;
}

function readSettings(v: unknown): PracticeSettings | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const difficulty = typeof o.difficulty === "string" && o.difficulty in PRACTICE_DIFFICULTIES ? (o.difficulty as PracticeDifficulty) : null;
  if (!difficulty) return null;
  const kinds = Array.isArray(o.kinds) ? o.kinds.filter((k): k is PracticeSettings["kinds"][number] => k === "coding" || k === "mcq" || k === "conceptual") : [];
  const topics = Array.isArray(o.topics) ? o.topics.filter((t): t is string => typeof t === "string").slice(0, 20) : [];
  return { difficulty, kinds, topics };
}

function joinList(xs: string[]): string {
  if (xs.length <= 1) return xs[0] ?? "";
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

function lowerFirst(s: string): string {
  // keep acronyms ("SQL", "OS") as they are
  return /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s;
}

function asQuestion(text: string): string {
  const t = truncate(plainText(text), 220);
  return /[?.!]$/.test(t) ? t : `${t}?`;
}
