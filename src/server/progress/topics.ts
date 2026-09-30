import "server-only";
import { getMastery } from "@/server/prep/mastery";
import { practiceHref } from "@/lib/prep";
import { practiceTopic, rolePreset, type PracticeTopic } from "@/lib/roles";
import type { TopicHeat, TopicStatus } from "@/lib/progress";
import type { ItemKind, PracticeDifficulty, RoleId } from "@/lib/types";
import type { ActivityItem } from "./activity";
import { localDate } from "./dates";

/**
 * Per-topic skill for the heatmap. The prep module's mastery model (ability per topic with forgetting) is the
 * source; if it fails for any reason we fall back to plain accuracy per topic so the page still renders.
 */

export interface TopicTally {
  topicId: string;
  attempts: number;
  solved: number;
  /** 0..1 mean score */
  accuracy: number;
  last: string | null;
}

/**
 * Plain accuracy per practice topic over closed questions — optionally only those closed before a local
 * date (`before` YYYY-MM-DD in `tz`), so today's answers don't reshuffle today's pick.
 */
export function topicTallies(items: ActivityItem[], opts: { before?: string; tz?: string } = {}): Map<string, TopicTally> {
  const out = new Map<string, TopicTally & { sum: number }>();
  for (const it of items) {
    if (it.score == null || !it.at) continue;
    if (opts.before && localDate(it.at, opts.tz ?? "UTC") >= opts.before) continue;
    for (const id of it.topics) {
      const t = out.get(id) ?? { topicId: id, attempts: 0, solved: 0, accuracy: 0, last: null, sum: 0 };
      t.attempts++;
      t.sum += it.score;
      if (it.solved) t.solved++;
      if (!t.last || it.at > t.last) t.last = it.at;
      t.accuracy = t.sum / t.attempts;
      out.set(id, t);
    }
  }
  return out;
}

/** Question types to practice a topic with: coding when it has coding, else what it supports. */
export function kindsFor(t: PracticeTopic): ItemKind[] {
  if (t.kinds.includes("coding")) return ["coding"];
  return t.kinds.filter((k) => k !== "coding");
}

function statusFor(level: number, attempts: number): TopicStatus {
  if (attempts === 0) return "new";
  if (level < 45) return "weak";
  if (level < 72) return "developing";
  return "strong";
}

function fallbackHeat(items: ActivityItem[], roleId: RoleId): TopicHeat[] {
  const tallies = topicTallies(items);
  const ids = new Set<string>([...rolePreset(roleId).practiceTopics, ...tallies.keys()]);
  const out: TopicHeat[] = [];
  for (const id of ids) {
    const t = practiceTopic(id);
    if (!t) continue;
    const tally = tallies.get(id);
    const level = tally ? Math.round(tally.accuracy * 100) : null;
    const difficulty: PracticeDifficulty = level == null ? "adaptive" : level < 45 ? "easy" : level > 80 ? "hard" : "medium";
    out.push({
      topicId: id,
      label: t.label,
      group: t.group,
      level,
      attempts: tally?.attempts ?? 0,
      solved: tally?.solved ?? 0,
      status: statusFor(level ?? 0, tally?.attempts ?? 0),
      trend: "flat",
      lastPracticed: tally?.last ?? null,
      href: practiceHref({ topics: [id], difficulty, kinds: kindsFor(t), role: roleId }),
    });
  }
  return out;
}

/** Topics relevant to the role (plus any the user has touched), weakest tried topics first. */
export function topicHeat(userId: string, roleId: RoleId, items: ActivityItem[]): TopicHeat[] {
  let heat: TopicHeat[];
  try {
    heat = getMastery(userId, { roleId }).topics.map((m) => ({
      topicId: m.topicId,
      label: m.label,
      group: m.group,
      level: m.attempts > 0 ? Math.round(m.level * 100) : null,
      attempts: m.attempts,
      solved: m.solved,
      status: m.status,
      trend: m.trend,
      lastPracticed: m.lastPracticed,
      href: m.practiceHref,
    }));
  } catch (err) {
    console.error("[progress] mastery unavailable, using plain accuracy:", err);
    heat = fallbackHeat(items, roleId);
  }
  const order = new Map(rolePreset(roleId).practiceTopics.map((id, i) => [id as string, i]));
  return heat.sort(
    (a, b) =>
      Number(b.attempts > 0) - Number(a.attempts > 0) ||
      (a.level ?? 101) - (b.level ?? 101) ||
      (order.get(a.topicId) ?? 99) - (order.get(b.topicId) ?? 99) ||
      a.label.localeCompare(b.label),
  );
}
