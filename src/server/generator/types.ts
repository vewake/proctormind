import type { Difficulty, ExperienceLevel, Language, ResumeProfile, RoleId } from "@/lib/types";

export interface GenerationContext {
  userId: string;
  profile: ResumeProfile | null;
  targetRole: string;
  /** role preset (src/lib/roles.ts) — steers topics, MCQ categories and persona; default "swe" */
  roleId?: RoleId;
  /** practice topic id (src/lib/roles.ts PRACTICE_TOPICS) to generate for, if any */
  topic?: string;
  experienceLevel: ExperienceLevel;
  /** canonical tags to steer topic choice (focus areas first) */
  focusTags: string[];
  difficulty: Difficulty;
  /** titles already seen by this user — avoid near-duplicates */
  avoidTitles: string[];
  preferredLanguage: Language;
  /**
   * Optional: a project / company / skill name to anchor the question on (e.g. "ShopEase", "Redis").
   * Without it the generator rotates through the resume's projects, jobs and skills across calls.
   */
  anchor?: string;
}

export type GeneratedKind = "coding" | "mcq" | "conceptual";
