import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "../db";
import { getProfile, getUserById } from "../queries";
import { thetaToDifficulty } from "../engine/irt";
import { isTag, skillToTags, type Tag } from "@/lib/tags";
import { matchRolePreset, practiceTopic, rolePreset } from "@/lib/roles";
import { EXPERIENCE_LEVELS, type Difficulty, type ExperienceLevel, type ResumeProfile, type RoleId } from "@/lib/types";
import { focusAreasFor } from "../resume/focus";
import { DOMAIN_SCENARIOS, GENERIC_SCENARIOS } from "./catalog";
import type { GenerationContext } from "./types";
import { clip, shuffled, unique } from "./util";

/** Default difficulty when the user has no interview history yet. */
export const LEVEL_DIFFICULTY: Record<ExperienceLevel, Difficulty> = {
  student: 2,
  new_grad: 3,
  junior: 3,
  mid: 3,
  senior: 4,
};

/** A concrete piece of the candidate's work to anchor a question on. */
export interface StoryAnchor {
  kind: "project" | "experience" | "skill";
  name: string;
  /** one paragraph for the prompt */
  text: string;
  tags: Tag[];
}

export function storyAnchors(ctx: GenerationContext): StoryAnchor[] {
  const p = ctx.profile;
  const out: StoryAnchor[] = [];
  if (p) {
    for (const pr of p.projects) {
      if (!pr.name.trim()) continue;
      const tags = unique([...pr.tags.filter(isTag), ...pr.tech.flatMap((t) => skillToTags(t))]);
      out.push({
        kind: "project",
        name: pr.name.trim(),
        text: `Project "${pr.name.trim()}": ${clip(pr.description, 400)}${pr.tech.length ? ` (tech: ${pr.tech.join(", ")})` : ""}`,
        tags,
      });
    }
    for (const ex of p.experience) {
      if (!ex.company.trim()) continue;
      const tags = unique(ex.tech.flatMap((t) => skillToTags(t)));
      out.push({
        kind: "experience",
        name: ex.company.trim(),
        text: `${ex.role || "Engineer"} at ${ex.company.trim()}: ${clip(ex.highlights.join(" "), 400)}${ex.tech.length ? ` (tech: ${ex.tech.join(", ")})` : ""}`,
        tags,
      });
    }
  }
  return out;
}

/** Strong resume skills as anchors ("Redis — used in ShopEase"), for variety beyond projects and jobs. */
function skillAnchors(ctx: GenerationContext, max = 6): StoryAnchor[] {
  const p = ctx.profile;
  if (!p) return [];
  const usedIn = (skill: string) => {
    const s = skill.toLowerCase();
    const where = [
      ...p.projects.filter((pr) => pr.tech.some((t) => t.toLowerCase() === s)).map((pr) => pr.name),
      ...p.experience.filter((ex) => ex.tech.some((t) => t.toLowerCase() === s)).map((ex) => ex.company),
    ];
    return where.length ? ` — used in ${where.slice(0, 2).join(" and ")}` : "";
  };
  return p.skills
    .filter((s) => s.category !== "concept" && s.category !== "other" && s.confidence >= 0.5)
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, max)
    .map((s) => ({
      kind: "skill" as const,
      name: s.name,
      text: `Their ${s.category} skill "${s.name}"${usedIn(s.name)}`,
      tags: skillToTags(s.name),
    }));
}

/** Recently used anchors per user + purpose (process-local; survives dev HMR). */
const anchorMemory = ((globalThis as unknown as { __pmGenAnchors?: Map<string, string[]> }).__pmGenAnchors ??= new Map<string, string[]>());

/**
 * Pick an anchor for a question: honors `ctx.anchor`; otherwise scores projects, jobs and skills by overlap
 * with the (ordered) focus tags and rotates away from anchors used recently for this user or already named
 * in `ctx.avoidTitles`, so parallel calls with the same context spread over different anchors.
 * Null when there is no resume (use the target role instead).
 */
export function pickAnchor(
  ctx: GenerationContext,
  purpose: "coding" | "mcq" | "conceptual",
  opts: { skills?: boolean } = {},
): StoryAnchor | null {
  const base = storyAnchors(ctx);
  const all = opts.skills === false ? base : [...base, ...skillAnchors(ctx)];
  if (ctx.anchor?.trim()) {
    const h = ctx.anchor.trim().toLowerCase();
    const hit = all.find((a) => a.name.toLowerCase() === h) ?? all.find((a) => a.name.toLowerCase().includes(h) || h.includes(a.name.toLowerCase()));
    return hit ?? { kind: "skill", name: ctx.anchor.trim(), text: `Their experience with "${ctx.anchor.trim()}"`, tags: skillToTags(ctx.anchor) };
  }
  if (all.length === 0) return null;
  const key = `${ctx.userId}:${purpose}`;
  const recent = anchorMemory.get(key) ?? [];
  const titles = ctx.avoidTitles.map((t) => t.toLowerCase());
  const weight = new Map(ctx.focusTags.map((t, i) => [t, i < 4 ? 2 : 1]));
  const scored = all.map((a) => {
    const overlap = a.tags.reduce((s, t) => s + (weight.get(t) ?? 0), 0);
    const kindBonus = a.kind === "project" ? 1.5 : a.kind === "experience" ? 1.2 : 0;
    const r = recent.indexOf(a.name);
    const recency = r < 0 ? 0 : 6 - Math.min(r, 5);
    const seen = titles.some((t) => t.includes(a.name.toLowerCase())) ? 3 : 0;
    return { a, score: Math.min(overlap, 6) + kindBonus - recency - seen + Math.random() * 0.8 };
  });
  scored.sort((x, y) => y.score - x.score);
  const pick = scored[0].a;
  anchorMemory.set(key, [pick.name, ...recent.filter((n) => n !== pick.name)].slice(0, 8));
  return pick;
}

/** Candidate tags: focus tags first, then resume tags and skills. */
export function candidateTags(ctx: GenerationContext): Tag[] {
  const p = ctx.profile;
  const fromProfile: string[] = p ? [...p.tags, ...p.skills.flatMap((s) => skillToTags(s.name))] : [];
  return unique([...ctx.focusTags, ...fromProfile].filter(isTag));
}

/** Scenario ideas that fit the candidate's tags (and the chosen anchor); `extraTags` (e.g. the topic's) come first. */
export function scenarioIdeas(ctx: GenerationContext, anchor: StoryAnchor | null, max = 5, extraTags: Tag[] = []): string[] {
  const tags = unique([...extraTags, ...(anchor?.tags ?? []), ...candidateTags(ctx)]);
  const ideas = unique(tags.flatMap((t) => DOMAIN_SCENARIOS[t] ?? []));
  const picked = shuffled(ideas).slice(0, max);
  return picked.length ? picked : shuffled(GENERIC_SCENARIOS).slice(0, 3);
}

/** The role preset a context generates for: explicit roleId, else matched from the free-text role. */
export function contextRole(ctx: Pick<GenerationContext, "roleId" | "targetRole">): RoleId {
  return ctx.roleId ?? matchRolePreset(ctx.targetRole);
}

/** A few lines describing the candidate for prompts. */
export function candidateSummary(ctx: GenerationContext): string {
  const p = ctx.profile;
  const preset = rolePreset(contextRole(ctx));
  const role = ctx.targetRole?.trim() || preset.label;
  const lines = [
    `Target role: ${role}${role.toLowerCase() === preset.label.toLowerCase() ? "" : ` (${preset.label} track)`} (${EXPERIENCE_LEVELS[ctx.experienceLevel]})`,
    `What this role's interviews emphasise: ${preset.persona.emphasis}`,
  ];
  const topic = ctx.topic ? practiceTopic(ctx.topic) : null;
  if (topic) lines.push(`Practice topic chosen by the candidate: ${topic.label}`);
  if (p?.headline) lines.push(`Headline: ${clip(p.headline, 160)}`);
  const skills = p?.skills
    .slice()
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 14)
    .map((s) => s.name);
  if (skills?.length) lines.push(`Skills: ${skills.join(", ")}`);
  const tags = candidateTags(ctx).slice(0, 14);
  if (tags.length) lines.push(`Focus tags: ${tags.join(", ")}`);
  return lines.join("\n");
}

// ───────────────────────────── from the database ─────────────────────────────

function focusTagsFor(focusAreas: string[], resume: ResumeProfile | null): Tag[] {
  const fromFocus = focusAreas.flatMap((f) => (isTag(f) ? [f] : skillToTags(f)));
  const fromResume = resume ? resume.tags.filter(isTag) : [];
  return unique([...fromFocus, ...fromResume]).slice(0, 16);
}

/**
 * θ of the user's most recent interview that has at least one scored item — only interviews for `roleId`
 * when given (interviews without a stored role count as the role matched from their free-text role).
 */
export function latestTheta(userId: string, roleId?: RoleId): number | null {
  const rows = db
    .select({
      theta: schema.interviews.theta,
      history: schema.interviews.thetaHistory,
      roleId: schema.interviews.roleId,
      targetRole: schema.interviews.targetRole,
    })
    .from(schema.interviews)
    .where(eq(schema.interviews.userId, userId))
    .orderBy(desc(schema.interviews.startedAt))
    .limit(roleId ? 20 : 5)
    .all();
  const row = rows.find((r) => r.history.length > 0 && (!roleId || (r.roleId ?? matchRolePreset(r.targetRole)) === roleId));
  return row ? row.theta : null;
}

/** Titles the user has already seen (pool + interview items), most recent first. */
export function seenTitles(userId: string, limit = 60): string[] {
  const pool = db
    .select({ title: schema.generatedItems.title })
    .from(schema.generatedItems)
    .where(eq(schema.generatedItems.userId, userId))
    .orderBy(desc(schema.generatedItems.createdAt))
    .limit(limit)
    .all()
    .map((r) => r.title);
  const items = db
    .select({ content: schema.interviewItems.content })
    .from(schema.interviewItems)
    .innerJoin(schema.interviews, eq(schema.interviewItems.interviewId, schema.interviews.id))
    .where(and(eq(schema.interviews.userId, userId)))
    .orderBy(desc(schema.interviewItems.startedAt))
    .limit(limit)
    .all()
    .map((r) => r.content.title);
  return unique([...pool, ...items].filter(Boolean)).slice(0, limit);
}

/** The profile's role preset (explicit, else matched from its free-text role). */
export function profileRole(profile: { roleId: RoleId | null; targetRole: string }): RoleId {
  return profile.roleId ?? matchRolePreset(profile.targetRole);
}

/**
 * Build a generation context from the user's profile, history and pool. Null if the user doesn't exist.
 * `roleId` (default: the profile's) steers topics and focus; for a role other than the profile's the focus
 * areas are recomputed for that role and the free-text role becomes the preset's label.
 */
export function contextForUser(userId: string, difficulty?: Difficulty, roleId?: RoleId): GenerationContext | null {
  if (!getUserById(userId)) return null;
  const profile = getProfile(userId);
  const ownRole = profileRole(profile);
  const role = roleId ?? ownRole;
  const theta = latestTheta(userId, role) ?? (role === ownRole ? latestTheta(userId) : null);
  const d = difficulty ?? (theta !== null ? thetaToDifficulty(theta) : LEVEL_DIFFICULTY[profile.experienceLevel]);
  const focusAreas = role === ownRole ? profile.focusAreas : focusAreasFor(profile.resume ?? null, role, profile.experienceLevel);
  return {
    userId,
    profile: profile.resume ?? null,
    targetRole: role === ownRole ? profile.targetRole : rolePreset(role).label,
    roleId: role,
    experienceLevel: profile.experienceLevel,
    focusTags: focusTagsFor(focusAreas, profile.resume ?? null),
    difficulty: d,
    avoidTitles: seenTitles(userId),
    preferredLanguage: profile.preferredLanguage,
  };
}
