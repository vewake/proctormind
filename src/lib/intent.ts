/**
 * What the candidate is asking the interviewer to DO — skip this question, end the session, "that's my
 * answer" — and yes/no replies to Mira's own questions ("Do you want to skip this one?", "Ready for the
 * next one?"). Pure and client-safe (no "use client": the server policy uses it; the room may too).
 *
 * Deliberately conservative, because candidates say "skip", "next", "end" and "stop" all the time while
 * describing code ("skip the duplicates", "compare it with the next one", "stop the loop when…"):
 * - EXPLICIT = the whole (short) utterance is an imperative aimed at the interviewer ("can we skip this
 *   one?", "let's end the interview"), optionally after a short lead-in ("I don't know this one, can we
 *   skip it?") that doesn't talk about code.
 * - POSSIBLE = a short utterance containing a keyword with no negation, no conditional and no technical
 *   noun anywhere.
 * Neither acts on its own: the server turns skip/end into a yes/no confirmation and "done" into permission
 * for Mira to wrap the question up. Scripts: `pnpm exec tsx scripts/intent-check.ts`.
 */

export type IntentKind = "skip" | "end" | "done";
export type IntentStrength = "explicit" | "possible";
export interface Intent {
  kind: IntentKind;
  strength: IntentStrength;
}
export type ConfirmReply = "yes" | "no" | "other";

// ───────────────────────────── normalisation ─────────────────────────────

/** lowercase, curly quotes → ', punctuation → spaces (apostrophes kept), single spaces */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[^a-z0-9'\s]/g, " ")
    .replace(/(^|\s)'+|'+(?=\s|$)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

const LEAD_FILLERS =
  /^(?:(?:um+|uh+|uhm|erm|er|hmm+|hm|mm+|ah|oh|so|okay|ok|well|actually|mira|hey|hi|hello|alright|all right|right|yeah|yes|and|but|like|you know|i mean|also|please|sorry|basically|honestly)\s+)+/;
const TRAIL_FILLERS = /(?:\s+(?:please|thanks|thank you|mira|okay|ok|yeah|then|right))+$/;

/** normalize + drop leading fillers ("um so okay …") and trailing politeness ("… please", "… now") */
export function coreText(text: string): string {
  let t = normalize(text);
  for (let i = 0; i < 3; i++) {
    const next = t.replace(LEAD_FILLERS, "").replace(TRAIL_FILLERS, "").trim();
    if (next === t) break;
    t = next;
  }
  return t;
}

function words(t: string): string[] {
  return t ? t.split(" ") : [];
}

/** Utterances that look unfinished — trailing off with "and", "so", "because", a comma, "…". */
export function looksIncomplete(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t) return false;
  if (/(?:\.\.\.|…)$/.test(t)) return true;
  if (/[,:;—-]$/.test(t)) return true;
  const last = t.replace(/[.?!…]+$/, "").split(/\s+/).pop() ?? "";
  return /^(and|so|but|or|because|like|um|uh|umm|uhh|the|a|an|to|of|with|if|then|which|that|for|in|on|is|was|my|i|we|it's|its|basically|also|maybe)$/.test(
    last,
  );
}

const QUESTION_LEAD =
  /^(?:(?:um+|uh+|erm|hmm+|hm|oh|so|okay|ok|well|actually|mira|hey|wait|sorry|and|but|also|right|yeah|quick question|one question|just to clarify|just to confirm)\s+)+/;

/** The candidate asked something (ends with "?" or opens like a question). */
export function isQuestion(text: string): boolean {
  if (/\?["”')\]]?\s*$/.test(text.trim())) return true;
  const t = normalize(text).replace(QUESTION_LEAD, "");
  // "what I'd do is…", "how we handle it is…" are statements
  if (/^(?:what|how) (?:i|we)\b/.test(t)) return false;
  return /^(?:can|could|should|shall|do|does|did|is|isn't|are|aren't|was|were|what|what's|whats|how|how's|why|when|where|which|who|whose|would|will|won't|may|might|am i|have you|has|is there|are there)\b/.test(t);
}

// ───────────────────────────── intent ─────────────────────────────

/** a request aimed at the interviewer (optional in explicit patterns) */
const REQ =
  "(?:(?:can|could|shall|may) (?:we|i|you)(?: please| just| maybe)? |let'?s (?:just )?|let us (?:just )?|i'?d like to (?:just )?|i would like to |i (?:want|wanna|need)(?: to)? (?:just )?|i'?d rather (?:just )?|i'?m going to |i'?ll just |(?:please |just )+)";
/** "is it okay if we…", "do you mind if I…" */
const PERMISSION = "(?:(?:is it|would it be) (?:ok|okay|alright|all right|fine) if (?:we|i) (?:just )?|(?:do you )?mind if (?:we|i) (?:just )?)";
const OBJ = "(?:this|that|it)(?: one| question| problem)?";
const NEXT = "(?:the )?next(?: one| question| problem)?";
const SESSION = "(?:the|this|our) (?:interview|session|practice session|practice|assessment|mock interview)";

const EXPLICIT: Record<IntentKind, RegExp[]> = {
  skip: [
    new RegExp(`^(?:${REQ}|${PERMISSION})?(?:skip|pass on|move on from|move past|give up on) ${OBJ}(?: for now| now| and move on| and come back(?: to it)?(?: later)?)?$`),
    new RegExp(`^${REQ}?(?:go|move|skip|jump|get)(?: on| ahead| straight)? (?:to|onto) ${NEXT}$`),
    new RegExp(`^${REQ}move on(?: to ${NEXT})?(?: now)?$`),
    /^(?:skip|next question|next problem|skip question|skip this|skip it)$/,
    /^i (?:give up|pass)(?: on (?:this|it)(?: one| question| problem)?)?$/,
    /^i'?ll pass(?: on (?:this|it)(?: one| question| problem)?)?$/,
    new RegExp(`^(?:i'?m )?(?:ready|good) (?:for|to go to) ${NEXT}$`),
  ],
  end: [
    new RegExp(`^(?:${REQ}|${PERMISSION})?(?:end|stop|finish|wrap up|quit|close|conclude|leave) ${SESSION}(?: here| for today| early| now| right now)?$`),
    new RegExp(`^${REQ}?call it a day$`),
    /^(?:i'?m|i am|we'?re|we are) done for (?:today|the day)$/,
    /^i'?m done with (?:the|this) (?:interview|session|practice)$/,
  ],
  done: [
    /^(?:i think |i guess |i believe )?(?:that'?s (?:it|all|about it|pretty much it|everything|my answer|my final answer|all i have|all i've got|all i got|all i can think of)|that covers it|that'?s all from me|i'?m done|i am done|i'?m finished|i am finished|nothing (?:more|else) to add|i have nothing (?:more|else) to add|i don'?t have anything (?:more|else) to add|done answering)$/,
  ],
};

/** where a trailing request can start ("…, can we skip it?") */
const REQ_START = /(?:^|\s)(?=(?:can|could|shall|may) (?:we|i|you)\b|let'?s\b|let us\b|i'?d like to\b|i would like to\b|i (?:want|wanna|need)\b|please\b|so can\b)/g;

const NEGATION = /\b(?:don'?t|do not|doesn'?t|does not|didn'?t|not|never|no|won'?t|can'?t|cannot|shouldn'?t|wouldn'?t|isn'?t|aren'?t|wasn'?t|without|instead)\b/;
const CONDITIONAL = /\b(?:if|when|whenever|then|until|unless|while|once|before|after|because|since|whether|otherwise)\b/;
const ALTERNATIVE = /\b(?:or|should i|shall i|do i|we'?d|we would|would we|could i)\b/;
const TECH =
  /\b(?:pointers?|index(?:es)?|indices|elements?|nodes?|loops?|arrays?|lists?|strings?|chars?|characters?|stacks?|queues?|trees?|values?|rows?|columns?|lines?|functions?|methods?|windows?|left|right|first|last|cases?|duplicates?|numbers?|digits?|words?|letters?|spaces?|keys?|cells?|edges?|vertex|vertices|neighbou?rs?|child(?:ren)?|parents?|pairs?|sums?|counts?|counters?|iterations?|steps?|half|halves|parts?|entry|entries|items?|bits?|intervals?|substrings?|prefix|suffix|variables?|recursion|calls?|base|helpers?|null|none|zero|empty|inputs?|outputs?|layers?|features?|queries|query|tables?|records?|requests?|packets?|threads?|process(?:es)?|files?|tokens?|batch(?:es)?|epochs?|samples?|vectors?|matrix|grid|pixels?|branch(?:es)?|block|blocks|slice|range|segment|comma|hash|map|set|heap|graph|dp|memo|cache|mid|pivot|head|tail|root|leaf|leaves|level|depth|bound|boundary|boundaries|limit|target|result)\b/;
/** "we skip the duplicates", "it moves to the next node" — describing the algorithm, not asking */
const DESCRIPTION = /\b(?:we|they|it|you|he|she|this|that|which|i)(?: just| then| also| simply)? (?:skip|skips|skipped|pass|passes|passed|move|moves|moved|jump|jumps|go|goes)\b/;
const REQUEST_VERB = /\b(?:can|could|shall|may|let'?s|let us|please|want to|wanna|would like to|'d like to)\b/;

const POSSIBLE: Record<IntentKind, RegExp[]> = {
  // the request has to END the utterance: "we can move on to the implementation" is not a skip
  skip: [
    /\b(?:skip|pass on|move on|moving on|give up|move past)(?: (?:this|it|that)(?: one| question| problem)?)?(?: (?:here|for now|now|already|i think|i guess))?$/,
    /\b(?:go|move|jump|get|skip|on|onto|ready for|do|try) (?:on )?(?:to )?(?:the )?next (?:one|question|problem)(?: (?:here|now))?$/,
    /\bnext (?:question|problem)$/,
    /^(?:the )?next(?: one)?$/,
    /^pass$/,
  ],
  end: [
    /\b(?:end|stop|finish|quit|wrap up|close|conclude|leave)\b.*\b(?:interview|session|practice|assessment|for today|for the day)\b/,
    /\b(?:stop|end|wrap (?:it |this |things )?up) (?:it )?here\b/,
    /\bwrap (?:it|this|things) up(?: for today| now)?$/,
    /\bcall it a day\b/,
    /\b(?:i'?m|i am) done for (?:today|now|the day)\b/,
    /\bthat'?s enough for (?:today|now)\b/,
  ],
  done: [
    /(?:^|\s)(?:that'?s (?:it|all|about it|pretty much it|everything|my answer|all i have|all i've got|all i got|all i can think of)|that covers it|i'?m done|i am done|i'?m finished|nothing (?:more|else) to add|and done)$/,
  ],
};

function explicitKind(core: string): IntentKind | null {
  if (words(core).length > 10) return null;
  for (const kind of ["end", "skip", "done"] as const) if (EXPLICIT[kind].some((re) => re.test(core))) return kind;
  return null;
}

/**
 * Does the candidate want to skip the question / end the session / say their answer is complete?
 * null for anything that could be them talking about their solution.
 */
export function detectIntent(text: string): Intent | null {
  const core = coreText(text);
  const w = words(core);
  if (w.length === 0) return null;

  const whole = explicitKind(core);
  if (whole) return { kind: whole, strength: "explicit" };

  // "I don't know this one, can we skip it?" — an explicit request at the end, after a lead-in that
  // doesn't talk about code or conditions
  if (w.length <= 20) {
    for (const m of core.matchAll(REQ_START)) {
      const at = (m.index ?? 0) + (m[0].startsWith(" ") ? 1 : 0);
      if (at === 0) continue;
      const tail = coreText(core.slice(at).replace(/^so /, ""));
      const kind = explicitKind(tail);
      const head = core.slice(0, at);
      if (kind && kind !== "done" && !TECH.test(head) && !CONDITIONAL.test(head) && !ALTERNATIVE.test(head)) {
        return { kind, strength: "explicit" };
      }
    }
  }

  if (w.length > 14) return null;
  if (NEGATION.test(core) || CONDITIONAL.test(core) || ALTERNATIVE.test(core)) return null;

  // "that's it" / "…and that's all" closing a longer answer (technical words are expected here)
  if (POSSIBLE.done.some((re) => re.test(core))) return { kind: "done", strength: "possible" };

  if (TECH.test(core)) return null;
  if (POSSIBLE.end.some((re) => re.test(core))) return { kind: "end", strength: "possible" };
  if (POSSIBLE.skip.some((re) => re.test(core))) {
    if (DESCRIPTION.test(core) && !REQUEST_VERB.test(core)) return null;
    return { kind: "skip", strength: "possible" };
  }
  return null;
}

// ───────────────────────────── yes / no replies ─────────────────────────────

const YES_WORDS = new Set(["yes", "yeah", "yep", "yup", "ya", "yea", "sure", "okay", "ok", "alright", "absolutely", "definitely", "correct", "please", "fine", "affirmative"]);
/** every token of a "yes" reply must come from here ("sure, next one", "yes please skip it", "let's do the next one") */
const YES_VOCAB = new Set([
  ...YES_WORDS,
  "all", "right", "go", "ahead", "do", "it", "that", "let's", "lets", "let", "us", "for", "just", "sounds", "good", "great",
  "thanks", "thank", "you", "mira", "i'm", "im", "i", "am", "we", "can", "to", "the", "a", "this", "one", "on", "move", "course", "of",
  "skip", "next", "question", "problem", "end", "wrap", "up", "finish", "stop", "interview", "session", "here", "now", "please", "think", "so", "guess",
]);
/** words that make a yes about the WRONG action (a "next one" is not "end the interview") */
const ACTION_WORDS: Record<"skip" | "end" | "next", Set<string>> = {
  skip: new Set(["end", "wrap", "finish", "stop", "interview", "session"]),
  next: new Set(["end", "wrap", "finish", "stop", "interview", "session"]),
  end: new Set(["skip", "next", "question", "problem"]),
};
const YES_PHRASE =
  /^(?:(?:yes|yeah|yep|yup|ya|yea|sure|okay|ok|alright|all right|absolutely|definitely|correct|please|fine|of course|sounds good|i think so|i guess so)\b|go ahead\b|do it\b|let'?s do (?:it|that|the next)\b|let'?s go\b|go for it\b|please do\b|skip it\b|skip this\b|skip\b|end it\b|let'?s (?:end|wrap up|stop|finish)\b|wrap (?:it )?up\b|(?:the )?next(?: one| question| problem)?\b|let'?s (?:move on|go to the next|try the next|do the next)\b|move on\b|on to the next\b)/;
const NO_START =
  /^(?:no|nope|nah|not yet|not now|not really|wait|hold on|hang on|actually|keep (?:going|working|trying)|let me|never ?mind|don'?t|do not|i'?ll keep|i want to keep|i'?d rather|i would rather|one (?:more )?(?:sec|second|minute|moment)|give me (?:a )?(?:sec|second|minute|moment|a bit)|i'?m still|still|no thanks|i'?m good|i'?m fine|i'?ve got it|i got it|almost)\b/;
const NO_ANY =
  /\b(?:don'?t (?:skip|end|stop|move)|do not (?:skip|end|stop|move)|keep (?:working|going|trying)|not yet|let me (?:try|finish|think|keep|continue)|i'?m still (?:working|thinking|trying)|stay on (?:this|it))\b/;

/**
 * The candidate's reply to Mira's yes/no question. `action` is what she asked about ("skip" = skip this
 * question, "end" = end the session, "next" = ready for the next one?) — a yes about something else is
 * "other". Short and unambiguous only; anything longer or hedged is "other" (a normal turn).
 */
export function classifyConfirmReply(text: string, action?: "skip" | "end" | "next"): ConfirmReply {
  const t = normalize(text).replace(/^(?:(?:um+|uh+|uhm|erm|hmm+|hm|oh|mira|hey|well|so)\s+)+/, "").trim();
  const w = words(t);
  if (w.length === 0) return "other";
  if (NO_START.test(t)) {
    // "actually yes, skip it" is a yes
    const rest = t.replace(/^actually\s+/, "");
    if (rest !== t && isYes(rest, action)) return "yes";
    return "no";
  }
  if (w.length <= 12 && NO_ANY.test(t)) return "no";
  return isYes(t, action) ? "yes" : "other";
}

function isYes(t: string, action?: "skip" | "end" | "next"): boolean {
  const w = words(t);
  if (w.length === 0 || w.length > 8) return false;
  if (!YES_PHRASE.test(t)) return false;
  if (!w.every((x) => YES_VOCAB.has(x))) return false;
  if (action && w.some((x) => ACTION_WORDS[action].has(x))) return false;
  return true;
}

// ───────────────────────────── Mira's own lines ─────────────────────────────

/**
 * Mira's line offers the next question ("Ready for the next one?", "Want another angle, or the next one?",
 * "Shall we move on?"). Strict — the server trusts its <<OFFER_NEXT>> flag and uses this only for lines it can
 * no longer check (said before a restart): the closing question must be ABOUT moving on, so "Before we move on,
 * how would you test it?" or "Quick one before you move on: …?" never count.
 */
export function offersNextQuestion(interviewerText: string): boolean {
  const t = interviewerText.trim();
  if (!/\?["”')\]]?\s*$/.test(t)) return false;
  // the closing sentence (no lookbehind: this module ships to the browser)
  const q = t.replace(/^[\s\S]*[.!?]\s+(?=\S)/, "");
  if (/\b(?:before|first|skip)\b/i.test(q)) return false;
  return /^(?:(?:so|okay|ok|alright|all right|great|good|nice|cool|then|now)[,\s]+)*(?:do you |would you |are you |you )?(?:ready|want|wanna|like|shall we|should we|happy|good|okay|ok|keen|care)\b[^?]*\b(?:next (?:one|question|problem)|move on|moving on|another one)\b/i.test(
    q,
  );
}

/** Mira's line offers a hint ("Would you like a hint?") */
export function offersHint(interviewerText: string): boolean {
  const t = interviewerText.trim();
  return /\?["”')\]]?\s*$/.test(t) && /\b(?:hint|nudge|pointer|clue)\b/i.test(t);
}

// ───────────────────────────── echo ─────────────────────────────

function editDistanceAtMost1(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/**
 * How much of the candidate's utterance repeats Mira's line (speaker echo picked up by the mic):
 * token coverage (exact or one edit away for ≥ 4 letters) and in-order word pairs.
 */
export function echoScore(utterance: string, spoken: string): { tokens: number; fraction: number; bigramFraction: number } {
  const t = words(normalize(utterance));
  if (t.length === 0 || !spoken.trim()) return { tokens: t.length, fraction: 0, bigramFraction: 0 };
  const s = words(normalize(spoken));
  const exact = new Set(s);
  let matched = 0;
  for (const x of t) if (exact.has(x) || (x.length >= 4 && s.some((y) => y.length >= 4 && editDistanceAtMost1(x, y)))) matched++;
  const pairs = new Set<string>();
  for (let i = 1; i < s.length; i++) pairs.add(`${s[i - 1]} ${s[i]}`);
  let bigrams = 0;
  let hit = 0;
  for (let i = 1; i < t.length; i++) {
    bigrams++;
    if (pairs.has(`${t[i - 1]} ${t[i]}`)) hit++;
  }
  return { tokens: t.length, fraction: matched / t.length, bigramFraction: bigrams ? hit / bigrams : 0 };
}

/**
 * The utterance is (almost) entirely Mira's own words in her order — "next one" right after "…let's go
 * to the next one." Single words only count when they occur in her line verbatim.
 */
export function isEchoOf(utterance: string, spoken: string | null | undefined): boolean {
  if (!spoken) return false;
  const e = echoScore(utterance, spoken);
  if (e.tokens === 0) return false;
  if (e.tokens === 1) return e.fraction === 1;
  return e.fraction >= 0.85 && e.bigramFraction >= 0.5;
}
