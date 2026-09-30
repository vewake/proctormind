import "server-only";
import { PRACTICE_DIFFICULTIES, type PracticeReport } from "@/lib/types";
import { formatDuration, joinAnd } from "@/components/report/format";
import type { Narrative, NarrativeContext } from "./narrative";
import { topicLabel } from "./practice";
import type { ComputedReport, ItemFacts } from "./scoring";

/**
 * Coach-tone prose for untimed practice sessions: progress, topics going well / needing reps, how hints were
 * used and what to practise next — never a pass/fail verdict. The LLM sees a sample of ≤ 12 questions
 * (weakest + latest) plus the totals; this file also holds the deterministic fallback.
 */

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** ≤ max answered questions: the weakest half and the most recent, in session order. */
export function practiceSample(c: ComputedReport, max = 12): ItemFacts[] {
  const answered = c.facts.filter((f) => f.scored);
  if (answered.length <= max) return answered;
  const weakest = [...answered].sort((a, b) => a.score - b.score || b.row.seq - a.row.seq).slice(0, Math.floor(max / 2));
  const picked = new Set(weakest.map((f) => f.row.id));
  const latest = [...answered]
    .sort((a, b) => b.row.seq - a.row.seq)
    .filter((f) => !picked.has(f.row.id))
    .slice(0, max - weakest.length);
  return [...weakest, ...latest].sort((a, b) => a.row.seq - b.row.seq);
}

/** Totals for the LLM prompt (labels, not ids). */
export function practiceFacts(p: PracticeReport) {
  return {
    attempted: p.attempted,
    solved: p.solved,
    accuracy: p.accuracy,
    bestStreak: p.bestStreak,
    activeTime: formatDuration(p.activeSec),
    hintsUsed: p.hintsUsed,
    solutionsViewed: p.solutionsViewed,
    chosenDifficulty: PRACTICE_DIFFICULTIES[p.settings.difficulty].label,
    byTopic: p.byTopic.map((t) => ({ topic: topicLabel(t.topic), attempted: t.attempted, solved: t.solved })),
    level: { label: p.level.label, suggestedNext: PRACTICE_DIFFICULTIES[p.level.suggested].label, note: p.level.note },
  };
}

function dedupe(xs: string[]): string[] {
  const seen = new Set<string>();
  return xs.filter((x) => {
    const k = x.trim().toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function practiceFallback(ctx: NarrativeContext, p: PracticeReport): Omit<Narrative, "highlights"> {
  const c = ctx.computed;
  const topics = p.byTopic.map((t) => ({ ...t, label: topicLabel(t.topic), rate: t.attempted ? t.solved / t.attempted : 0 }));
  const strong = topics.filter((t) => t.rate >= 0.7).sort((a, b) => b.rate - a.rate || b.attempted - a.attempted);
  const weak = topics.filter((t) => t.rate < 0.7).sort((a, b) => a.rate - b.rate || b.attempted - a.attempted);
  const answered = c.facts.filter((f) => f.scored);
  const needSolution = answered.filter((f) => f.row.assist?.solution || f.row.assist?.keyPoints);
  const missed = answered.filter((f) => !f.solved).sort((a, b) => a.score - b.score);
  const skipped = answered.filter((f) => !f.row.evaluation);
  const unaided = answered.filter((f) => f.solved && !(f.row.assist?.hints.length ?? 0));
  const next = PRACTICE_DIFFICULTIES[p.level.suggested].label;

  if (p.attempted === 0) {
    return {
      narrative:
        "You opened a practice session but didn't get an answer in yet. Next time pick a topic you enjoy, start on Easy and warm up with one or two questions — this summary fills in as you go.",
      strengths: ["You set up a session and got started — the hardest step for most people."],
      weaknesses: ["No questions were answered, so there's nothing to measure yet."],
      recommendations: [
        "Start a short practice session on Easy with one topic you like.",
        "Talk through your approach out loud before you write any code.",
        "Use a hint when you're stuck for more than a few minutes — that's what they're for.",
      ],
    };
  }

  const sentences: string[] = [];
  sentences.push(
    `${ctx.candidateName ? `Nice work, ${ctx.candidateName}. ` : ""}You worked through ${plural(p.attempted, "question")} and solved ${p.solved}${p.bestStreak >= 2 ? `, with a best streak of ${p.bestStreak} in a row` : ""}.`,
  );
  if (strong[0]) sentences.push(`${strong[0].label} went well — ${strong[0].solved} of ${strong[0].attempted} solved.`);
  if (weak[0]) {
    sentences.push(
      `${weak[0].label} is where the next gains are${weak[0].attempted > 1 ? ` — ${weak[0].solved} of ${weak[0].attempted} so far` : ""}.`,
    );
  }
  if (p.solutionsViewed > 0) {
    sentences.push(
      `You looked at ${plural(p.solutionsViewed, "solution")} — retry ${p.solutionsViewed === 1 ? "that one" : "those"} from scratch in a day or two to make it stick.`,
    );
  } else if (p.hintsUsed > 0) {
    sentences.push(`You used ${plural(p.hintsUsed, "hint")}, which is what they're for — next time give it one more minute before reaching for one.`);
  }
  sentences.push(p.level.note);

  const strengths: string[] = [];
  for (const t of strong.slice(0, 2)) strengths.push(`${t.label}: ${t.solved} of ${t.attempted} solved.`);
  if (p.bestStreak >= 3) strengths.push(`A streak of ${p.bestStreak} solved in a row.`);
  if (unaided.length) strengths.push(`${plural(unaided.length, "question")} solved without any hints.`);
  if (c.understanding.pattern === "consistent_strong") strengths.push("What you explained matched what your code did.");
  for (const f of answered.filter((f) => f.solved && f.score >= 0.9 && f.row.kind !== "mcq").slice(0, 2)) {
    strengths.push(`Clean solve on “${f.title}”.`);
  }
  if (strengths.length < 2) strengths.push("You kept going — every question you tried is a rep that counts.");

  const weaknesses: string[] = [];
  for (const t of weak.slice(0, 2)) weaknesses.push(`${t.label}: ${t.solved} of ${t.attempted} solved — this needs more reps.`);
  for (const f of needSolution.slice(0, 2)) weaknesses.push(`“${f.title}” needed the solution — worth retrying without help.`);
  if (skipped.length) weaknesses.push(`${plural(skipped.length, "question")} skipped — try one approach out loud before moving on.`);
  if (c.understanding.pattern === "code_only") weaknesses.push("You said little while coding — explaining as you go makes practice stick.");
  if (weaknesses.length < 2) weaknesses.push("Nothing held you back for long — push the difficulty a notch to find where it gets hard.");

  const recs: string[] = [];
  recs.push(
    weak.length
      ? `Next session: ${joinAnd(weak.slice(0, 2).map((t) => t.label))} at ${next} level.`
      : `Next session: keep going at ${next} level and add a topic you haven't tried.`,
  );
  for (const f of missed.filter((f) => f.row.evaluation).slice(0, 2)) {
    recs.push(
      f.row.kind === "coding"
        ? `Retry “${f.title}” from scratch without hints, then compare your approach with the solution.`
        : `Answer “${f.title}” again out loud, then check it against the key points.`,
    );
  }
  if (p.hintsUsed > 0) recs.push("Before taking a hint, say what you've tried and where you're stuck — that alone often unsticks you.");
  if (answered.some((f) => f.row.kind === "coding")) {
    recs.push("State the time and space complexity of each solution out loud before you submit.");
  }
  recs.push("Come back for a short session tomorrow — a little practice often beats one long session.");

  return {
    narrative: sentences.slice(0, 5).join(" "),
    strengths: dedupe(strengths).slice(0, 5),
    weaknesses: dedupe(weaknesses).slice(0, 5),
    recommendations: dedupe(recs).slice(0, 6),
  };
}
