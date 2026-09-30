import "server-only";
import { isPracticeTopicId, practiceTopic, rolePreset } from "@/lib/roles";
import {
  PRACTICE_DIFFICULTIES,
  type Difficulty,
  type ItemKind,
  type PracticeDifficulty,
  type PracticeReport,
  type PracticeSettings,
  type RoleId,
} from "@/lib/types";
import type { Interview } from "@/server/db/schema";
import { readEngineState } from "@/server/engine/state";
import { joinAnd } from "@/components/report/format";
import { practiceHref, practiceTopicForContent, topicLabel } from "@/components/report/practice-links";
import type { ItemFacts } from "./scoring";

/**
 * The practice section of a report (untimed sessions): what was attempted and solved, per topic / type /
 * difficulty, where the candidate's level sits and what to practise next. No pass/fail anywhere.
 *
 *   attempted = answered at least once; solved = item score ≥ 0.7 — the engine caps an item at 0.2 when the
 *   solution was shown before a correct submit, so a revealed solution never counts as solved (same rule as
 *   the live practice stats in the room).
 */

type Band = Exclude<PracticeDifficulty, "adaptive">;
const STEP_UP: Record<Band, Band> = { easy: "medium", medium: "hard", hard: "hard" };
const STEP_DOWN: Record<Band, Band> = { easy: "easy", medium: "easy", hard: "medium" };

function bandOf(meanDifficulty: number): Band {
  return meanDifficulty < 2.5 ? "easy" : meanDifficulty < 3.5 ? "medium" : "hard";
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export { practiceTopicForContent, topicLabel };

/** Practice topic id of each item's slot, from the engine's selection log (by seq). */
export function practiceTopicsBySeq(interview: Interview): Map<number, string> {
  const out = new Map<number, string>();
  for (const s of readEngineState(interview).selections) if (s.topic) out.set(s.seq, s.topic);
  return out;
}

function itemTopic(f: ItemFacts, bySeq: Map<number, string>): string | null {
  return bySeq.get(f.row.seq) ?? practiceTopicForContent(f.topics, f.mcqCategory) ?? f.topics[0] ?? null;
}

function difficultyPhrase(d: PracticeDifficulty): string {
  return PRACTICE_DIFFICULTIES[d].label;
}

function practiceLevel(attempted: ItemFacts[], chosen: PracticeDifficulty): PracticeReport["level"] {
  const n = attempted.length;
  if (n === 0) {
    return { label: "Just getting started", suggested: chosen, note: "Answer a few questions and this will show where you are." };
  }
  const solved = attempted.filter((f) => f.solved).length;
  const rate = solved / n;
  const band = bandOf(mean(attempted.map((f) => f.row.difficulty)) ?? 3);
  const at = difficultyPhrase(band);
  const adaptive = chosen === "adaptive";
  const adaptiveNote = `You solved ${solved} of ${n}, mostly at ${at} level — Adaptive keeps adjusting to you, so stay on it.`;

  if (n < 3) {
    // an average of one Easy and one Hard would read "Medium" — a level they never saw; don't name one yet
    return { label: "Warming up", suggested: chosen, note: "A few more questions will pin down your level." };
  }
  if (rate >= 0.75) {
    const up = STEP_UP[band];
    if (adaptive) return { label: up === band ? `Strong at ${at}` : `Ready for ${difficultyPhrase(up)}`, suggested: "adaptive", note: adaptiveNote };
    return up === band
      ? { label: `Strong at ${at}`, suggested: band, note: `You solved ${solved} of ${n} at the top level — keep it going with topics you haven't tried.` }
      : {
          label: `Ready for ${difficultyPhrase(up)}`,
          suggested: up,
          note: `You solved ${solved} of ${n} at ${at} level — step up to ${difficultyPhrase(up)} next time.`,
        };
  }
  if (rate < 0.4) {
    const down = STEP_DOWN[band];
    if (adaptive) return { label: `Stretching at ${at}`, suggested: "adaptive", note: adaptiveNote };
    return down === band
      ? { label: `Building up at ${at}`, suggested: band, note: "These were tough — take a hint early, then retry the ones you missed without it." }
      : {
          label: `Stretching at ${at}`,
          suggested: down,
          note: `${at} is a stretch right now — a few at ${difficultyPhrase(down)} will build momentum before you come back.`,
        };
  }
  return {
    label: `In your zone at ${at}`,
    suggested: adaptive ? "adaptive" : band,
    note: adaptive
      ? adaptiveNote
      : `Solving about ${Math.round(rate * 100)}% is the sweet spot for learning — keep practising at ${at}.`,
  };
}

function nextSteps(
  report: Omit<PracticeReport, "nextSteps">,
  roleId: RoleId,
  seen: Set<string>,
): PracticeReport["nextSteps"] {
  const { settings, level, byTopic } = report;
  const kinds = settings.kinds;
  const rate = (t: PracticeReport["byTopic"][number]) => (t.attempted ? t.solved / t.attempted : 1);
  const weak = byTopic
    .filter((t) => isPracticeTopicId(t.topic) && t.attempted > 0 && rate(t) < 0.7)
    .sort((a, b) => rate(a) - rate(b) || b.attempted - a.attempted)
    .map((t) => t.topic)
    .slice(0, 2);
  const d = level.suggested;
  const steps: PracticeReport["nextSteps"] = [];
  const push = (label: string, topics: string[], difficulty: PracticeDifficulty = d) => {
    const href = practiceHref({ roleId, difficulty, topics, kinds });
    if (!steps.some((s) => s.href === href)) steps.push({ label, href });
  };

  if (weak.length) push(`Practice ${joinAnd(weak.map(topicLabel))} · ${difficultyPhrase(d)}`, weak);
  else push(`Keep practicing · ${difficultyPhrase(d)}`, settings.topics);
  if (weak.length > 1) for (const id of weak) push(`Focus on ${topicLabel(id)}`, [id]);
  const fresh = rolePreset(roleId)
    .practiceTopics.filter((id) => !seen.has(id) && practiceTopic(id)?.kinds.some((k) => kinds.includes(k)))
    .slice(0, 2);
  if (fresh.length) push(`Try something new: ${joinAnd(fresh.map(topicLabel))}`, fresh);
  push(`Same setup again · ${difficultyPhrase(settings.difficulty)}`, settings.topics, settings.difficulty);
  return steps.slice(0, 4);
}

export function buildPracticeReport(interview: Interview, facts: ItemFacts[], roleId: RoleId): PracticeReport {
  const kindsSeen = [...new Set(facts.map((f) => f.row.kind))];
  const settings: PracticeSettings = interview.settings ?? { difficulty: "adaptive", kinds: kindsSeen, topics: [] };
  const bySeq = practiceTopicsBySeq(interview);
  const ordered = [...facts].sort((a, b) => a.row.seq - b.row.seq);
  const attempted = ordered.filter((f) => f.row.evaluation != null);
  const solved = attempted.filter((f) => f.solved);

  let streak = 0;
  let bestStreak = 0;
  for (const f of ordered) {
    if (f.solved) bestStreak = Math.max(bestStreak, ++streak);
    else if (f.row.status !== "active") streak = 0;
  }

  const topicAgg = new Map<string, { attempted: number; solved: number; secs: number[] }>();
  for (const f of attempted) {
    const topic = itemTopic(f, bySeq);
    if (!topic) continue;
    const a = topicAgg.get(topic) ?? { attempted: 0, solved: 0, secs: [] };
    a.attempted++;
    if (f.solved) a.solved++;
    if (f.timeOnItemSec != null) a.secs.push(f.timeOnItemSec);
    topicAgg.set(topic, a);
  }
  const byTopic = [...topicAgg.entries()]
    .map(([topic, a]) => {
      const avg = mean(a.secs);
      return { topic, attempted: a.attempted, solved: a.solved, avgSec: avg == null ? null : Math.round(avg) };
    })
    .sort((a, b) => b.attempted - a.attempted || topicLabel(a.topic).localeCompare(topicLabel(b.topic)));

  const kindAgg = new Map<ItemKind, { attempted: number; solved: number }>();
  const diffAgg = new Map<Difficulty, { attempted: number; solved: number }>();
  for (const f of attempted) {
    const k = kindAgg.get(f.row.kind) ?? { attempted: 0, solved: 0 };
    const d = diffAgg.get(f.row.difficulty as Difficulty) ?? { attempted: 0, solved: 0 };
    k.attempted++;
    d.attempted++;
    if (f.solved) {
      k.solved++;
      d.solved++;
    }
    kindAgg.set(f.row.kind, k);
    diffAgg.set(f.row.difficulty as Difficulty, d);
  }

  const base: Omit<PracticeReport, "nextSteps"> = {
    settings,
    attempted: attempted.length,
    solved: solved.length,
    accuracy: attempted.length ? Math.round((mean(attempted.map((f) => f.score)) ?? 0) * 100) : 0,
    bestStreak,
    activeSec: Math.round(facts.reduce((a, f) => a + (f.timeOnItemSec ?? 0), 0)),
    hintsUsed: facts.reduce((a, f) => a + (f.row.assist?.hints.length ?? 0), 0),
    solutionsViewed: facts.filter((f) => f.row.assist?.solution || f.row.assist?.keyPoints).length,
    byTopic,
    byKind: [...kindAgg.entries()].map(([kind, v]) => ({ kind, ...v })),
    byDifficulty: [...diffAgg.entries()].sort((a, b) => a[0] - b[0]).map(([difficulty, v]) => ({ difficulty, ...v })),
    level: practiceLevel(attempted, settings.difficulty),
  };
  const seen = new Set(facts.map((f) => itemTopic(f, bySeq)).filter((t): t is string => t != null));
  return { ...base, nextSteps: nextSteps(base, roleId, seen) };
}
