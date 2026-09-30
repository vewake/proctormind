import { PRACTICE_TOPICS, isPracticeTopicId, practiceTopic } from "@/lib/roles";
import type { Tag } from "@/lib/tags";
import type { InterviewMode, ItemKind, McqCategory, PracticeDifficulty, RoleId } from "@/lib/types";
import { prettyTopic } from "./format";

/** Client-safe practice-topic helpers shared by the report engine and the report page. */

/** Best practice topic for an item's own content topics (tag, coding topic, then MCQ category), if any. */
export function practiceTopicForContent(topics: string[], category: McqCategory | null): string | null {
  const keys = topics.map((t) => t.trim().toLowerCase()).filter(Boolean);
  const direct = keys.find((k) => isPracticeTopicId(k));
  if (direct) return direct;
  for (const k of keys) {
    const hit = PRACTICE_TOPICS.find((p) => p.tags.includes(k as Tag) || p.codingTopics?.includes(k));
    if (hit) return hit.id;
  }
  if (category) return PRACTICE_TOPICS.find((p) => p.mcqCategories?.includes(category))?.id ?? null;
  return null;
}

/** Display label of a practice topic id (or a content topic). */
export function topicLabel(topic: string): string {
  return practiceTopic(topic)?.label ?? prettyTopic(topic);
}

/** Deep link into setup: /interview/new?mode=practice&role=ml&difficulty=medium&topics=dp,graphs&kinds=coding */
export function practiceHref(o: {
  roleId?: RoleId | null;
  difficulty?: PracticeDifficulty;
  topics?: string[];
  kinds?: ItemKind[];
}): string {
  const q = ["mode=practice"];
  if (o.roleId) q.push(`role=${o.roleId}`);
  if (o.difficulty) q.push(`difficulty=${o.difficulty}`);
  if (o.topics?.length) q.push(`topics=${o.topics.map(encodeURIComponent).join(",")}`);
  if (o.kinds?.length) q.push(`kinds=${o.kinds.join(",")}`);
  return `/interview/new?${q.join("&")}`;
}

/** Setup link for another session of the same format and role. */
export function sessionHref(mode: InterviewMode, roleId?: RoleId | null): string {
  return `/interview/new?mode=${mode}${roleId ? `&role=${roleId}` : ""}`;
}
