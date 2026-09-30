import "server-only";
import { isTag, type Tag } from "@/lib/tags";
import { isRoleId, matchRolePreset, rolePreset, ROLE_PRESETS, type RolePreset } from "@/lib/roles";
import type { ExperienceLevel, ResumeProfile, RoleId } from "@/lib/types";
import { tagsForSkill, tagsInText } from "./lexicon";
import { tagStrengths } from "./normalize";

/**
 * Focus areas = the resume's strongest role-relevant topics (probe deeper) + important role topics
 * the resume doesn't show (test the gaps). Deterministic, ≤ 8 canonical tags. Role data (expected core /
 * related topics) comes from the shared presets in src/lib/roles.ts.
 */

/** Role presets as focus templates (kept under the old name for existing imports). */
export const ROLE_TEMPLATES: RolePreset[] = ROLE_PRESETS;

/** Broad area tags aren't useful as probe targets on their own. */
const AREA_TAGS = new Set<Tag>([
  "backend", "frontend", "fullstack", "mobile", "data", "devops", "systems", "embedded", "games", "cloud",
  "quantitative", "logical", "verbal",
]);
const LANGUAGE_TAGS = new Set<Tag>([
  "python", "javascript", "typescript", "java", "cpp", "c", "go", "rust", "kotlin", "swift", "csharp", "php", "ruby",
]);

/** Pick the role preset for a free-text target role ("Sr. Backend Dev (Go)" → backend). Delegates to matchRolePreset. */
export function matchRoleTemplate(targetRole: string): RolePreset {
  return rolePreset(matchRolePreset(targetRole));
}

/** A role given as a preset id ("ml") or as free text ("Senior ML Engineer"). */
function presetFor(role: RoleId | string): RolePreset {
  return isRoleId(role) ? rolePreset(role) : matchRoleTemplate(role);
}

// ───────────────────────────── level adjustments ─────────────────────────────

const FUNDAMENTALS = new Set<Tag>(["data-structures", "algorithms", "oop", "operating-systems", "databases", "sql"]);
const SENIOR_TOPICS = new Set<Tag>(["system-design", "distributed-systems", "concurrency", "caching", "microservices", "messaging"]);

function levelMultiplier(tag: Tag, level: ExperienceLevel): number {
  switch (level) {
    case "student":
    case "new_grad":
      if (FUNDAMENTALS.has(tag)) return 1.35;
      if (tag === "system-design" || tag === "distributed-systems" || tag === "microservices") return 0.55;
      return 1;
    case "junior":
      if (FUNDAMENTALS.has(tag)) return 1.1;
      return 1;
    case "mid":
      if (SENIOR_TOPICS.has(tag)) return 1.25;
      if (tag === "oop" || tag === "operating-systems") return 0.8;
      return 1;
    case "senior":
      if (SENIOR_TOPICS.has(tag)) return 1.45;
      if (FUNDAMENTALS.has(tag) && tag !== "algorithms" && tag !== "databases") return 0.7;
      return 1;
  }
}

// ───────────────────────────── main ─────────────────────────────

export interface FocusArea {
  tag: Tag;
  kind: "strength" | "gap";
  score: number;
}

const MAX_FOCUS = 8;
const MAX_STRENGTHS = 5;
const STRENGTH_MIN = 0.3;
const GAP_MAX = 0.15;

/**
 * Evidence from what the candidate built (projects, work) — a bare skills-section listing counts
 * only a little. This is what the interviewer should probe deeper.
 */
function builtStrengths(profile: ResumeProfile): Map<Tag, number> {
  const raw = new Map<Tag, number>();
  const add = (t: Tag, w: number) => raw.set(t, (raw.get(t) ?? 0) + w);
  for (const p of profile.projects) {
    for (const t of p.tags) if (isTag(t)) add(t, 0.3);
    for (const tech of p.tech) {
      const [primary] = tagsForSkill(tech);
      if (primary) add(primary, 0.2);
    }
  }
  for (const e of profile.experience) {
    for (const tech of e.tech) for (const [i, t] of tagsForSkill(tech).entries()) add(t, i === 0 ? 0.4 : 0.15);
    for (const t of tagsInText(e.highlights.join("\n"))) add(t, 0.25);
  }
  for (const s of profile.skills) {
    const [primary] = tagsForSkill(s.name);
    if (primary) add(primary, 0.15 * s.confidence);
  }
  const out = new Map<Tag, number>();
  for (const [t, v] of raw) out.set(t, 1 - Math.exp(-v));
  return out;
}

/** `role` is a RoleId ("ml") or a free-text role ("Senior ML Engineer", matched to a preset). */
export function explainFocusAreas(
  profile: ResumeProfile | null,
  role: RoleId | string,
  experienceLevel: ExperienceLevel,
): FocusArea[] {
  const template = presetFor(role);
  const importance = new Map<Tag, number>();
  template.core.forEach((t, i) => importance.set(t, 1 - i * 0.045));
  template.related.forEach((t, i) => {
    if (!importance.has(t)) importance.set(t, 0.55 - i * 0.01);
  });

  const strengths = profile ? tagStrengths(profile) : new Map<Tag, number>();
  const built = profile ? builtStrengths(profile) : new Map<Tag, number>();

  // strengths: what they actually built (projects + work), weighted towards the role
  const strong: FocusArea[] = [];
  for (const [tag, b] of built) {
    if (AREA_TAGS.has(tag) || b < STRENGTH_MIN) continue;
    const rel = importance.get(tag) ?? 0;
    const langPenalty = LANGUAGE_TAGS.has(tag) ? 0.5 : 1;
    const score = b * (0.4 + 0.6 * rel) * langPenalty * levelMultiplier(tag, experienceLevel);
    strong.push({ tag, kind: "strength", score });
  }
  strong.sort((a, b) => b.score - a.score || a.tag.localeCompare(b.tag));

  // gaps: important role topics with no real evidence on the resume
  const gaps: FocusArea[] = [];
  for (const tag of template.core) {
    if (AREA_TAGS.has(tag)) continue;
    if ((strengths.get(tag) ?? 0) > GAP_MAX) continue;
    gaps.push({ tag, kind: "gap", score: (importance.get(tag) ?? 0.5) * levelMultiplier(tag, experienceLevel) });
  }
  gaps.sort((a, b) => b.score - a.score || a.tag.localeCompare(b.tag));

  // no resume → it's all "gaps" (what the role expects)
  if (!profile) return gaps.slice(0, MAX_FOCUS);

  const nStrong = Math.min(strong.length, Math.max(MAX_STRENGTHS, MAX_FOCUS - gaps.length));
  const nGaps = Math.min(gaps.length, MAX_FOCUS - nStrong);
  return [...strong.slice(0, nStrong), ...gaps.slice(0, nGaps)];
}

/** ≤ 8 canonical tags: strengths to probe deeper first, then gaps to test. `role`: RoleId or free text. */
export function computeFocusAreas(
  profile: ResumeProfile | null,
  role: RoleId | string,
  experienceLevel: ExperienceLevel,
): string[] {
  return explainFocusAreas(profile, role, experienceLevel).map((f) => f.tag);
}

/** Focus areas of a resume for a role preset — e.g. an interview whose role differs from the profile's. */
export function focusAreasFor(resume: ResumeProfile | null, roleId: RoleId, experienceLevel: ExperienceLevel): string[] {
  return computeFocusAreas(resume, roleId, experienceLevel);
}
