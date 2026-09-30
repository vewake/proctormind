import "server-only";
import { practiceHref } from "@/lib/prep";
import { practiceTopic, rolePreset } from "@/lib/roles";
import type { DailyChallenge } from "@/lib/progress";
import type { ExperienceLevel, PracticeDifficulty, RoleId } from "@/lib/types";
import type { ActivityItem } from "./activity";
import { dayNumber, localDate } from "./dates";
import { kindsFor, topicTallies } from "./topics";

/**
 * Today's challenge: one topic at one difficulty, the same all day for a user + role. It comes from the
 * user's weak spots in that role when we know them (judged on answers from before today, so solving it
 * doesn't swap it for another), else from a daily rotation over the role's practice topics.
 * Done = at least one question in that topic solved today, in any session.
 */

/** FNV-1a — small, stable, good enough to spread picks. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function untriedDifficulty(level: ExperienceLevel): PracticeDifficulty {
  if (level === "student") return "easy";
  if (level === "mid" || level === "senior") return "hard";
  return "medium";
}

export function computeChallenge(opts: {
  userId: string;
  roleId: RoleId;
  today: string;
  tz: string;
  items: ActivityItem[];
  experienceLevel: ExperienceLevel;
}): DailyChallenge {
  const { userId, roleId, today, tz, items } = opts;
  const preset = rolePreset(roleId);
  const relevant = new Set<string>(preset.practiceTopics);
  for (const it of items) if (it.roleId === roleId) for (const t of it.topics) relevant.add(t);

  const before = topicTallies(items, { before: today, tz });
  const weak = [...before.values()]
    .filter((t) => relevant.has(t.topicId) && practiceTopic(t.topicId) && t.attempts >= 2 && t.accuracy < 0.7)
    .sort((a, b) => a.accuracy - b.accuracy || b.attempts - a.attempts || a.topicId.localeCompare(b.topicId))
    .slice(0, 3);

  let topicId: string;
  let difficulty: PracticeDifficulty;
  let reason: string;
  let source: DailyChallenge["source"];
  if (weak.length > 0) {
    const pick = weak[hash(`${userId}:${roleId}:${today}`) % weak.length];
    topicId = pick.topicId;
    difficulty = pick.accuracy < 0.4 ? "easy" : "medium";
    reason = `One of your weak spots — ${pick.solved} of ${pick.attempts} solved so far.`;
    source = "weak";
  } else {
    const list = preset.practiceTopics;
    const offset = hash(`${userId}:${roleId}`) % list.length;
    topicId = list[(dayNumber(today) + offset) % list.length];
    const tally = before.get(topicId);
    if (!tally) {
      difficulty = untriedDifficulty(opts.experienceLevel);
      reason = `Today's pick for ${preset.label}. You haven't tried it yet.`;
    } else {
      difficulty = tally.accuracy >= 0.8 && tally.attempts >= 2 ? "hard" : tally.accuracy < 0.4 ? "easy" : "medium";
      reason = `Today's pick for ${preset.label} — ${tally.solved} of ${tally.attempts} solved so far.`;
    }
    source = "rotation";
  }

  const topic = practiceTopic(topicId)!;
  let attemptedToday = 0;
  let solvedToday = 0;
  for (const it of items) {
    if (!it.submittedAt || !it.topics.includes(topicId) || localDate(it.submittedAt, tz) !== today) continue;
    attemptedToday++;
    if (it.solved) solvedToday++;
  }
  const kinds = kindsFor(topic);
  return {
    date: today,
    roleId,
    topicId,
    topicLabel: topic.label,
    difficulty,
    kinds,
    reason,
    source,
    href: practiceHref({ topics: [topicId], difficulty, kinds, role: roleId }),
    done: solvedToday > 0,
    solvedToday,
    attemptedToday,
  };
}
