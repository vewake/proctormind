import { z } from "zod";
import { EXPERIENCE_LEVELS, LANGUAGES, type ExperienceLevel, type Language } from "@/lib/types";
import { requireUser } from "@/server/auth";
import { RoleIdSchema } from "@/server/engine/schemas";
import { warmPool } from "@/server/generator";
import { json, rateLimit, readJson, route } from "@/server/http";
import { getProfileView, updateProfile } from "@/server/resume";

/**
 * GET /api/profile → { profile }
 * PUT /api/profile — partial { targetRole, roleId, experienceLevel, preferredLanguage, resume, completeOnboarding }
 *   → re-normalizes an edited resume, recomputes focus areas for the role, optionally completes onboarding.
 *   Picking a role preset (`roleId`) also relabels a generic free-text role; editing the free-text role alone
 *   re-matches the preset. A role switch starts preparing questions for the new role in the background.
 */

export const GET = route(async () => {
  const user = await requireUser();
  return json({ profile: getProfileView(user.id) });
});

const str = (max: number) => z.string().max(max);
const optStr = (max: number) => z.string().max(max).optional();

const ResumeInput = z.object({
  name: optStr(120),
  email: optStr(200),
  headline: optStr(200),
  summary: optStr(1200),
  skills: z
    .array(z.object({ name: str(80), category: str(20), confidence: z.number() }))
    .max(120),
  projects: z
    .array(
      z.object({
        name: str(160),
        description: str(1200),
        tech: z.array(str(80)).max(40),
        tags: z.array(str(60)).max(40),
      }),
    )
    .max(30),
  experience: z
    .array(
      z.object({
        company: str(160),
        role: str(160),
        start: optStr(40),
        end: optStr(40),
        highlights: z.array(str(600)).max(20),
        tech: z.array(str(80)).max(40),
      }),
    )
    .max(30),
  education: z
    .array(z.object({ institution: str(200), degree: optStr(120), field: optStr(120), year: optStr(40) }))
    .max(12),
  tags: z.array(str(60)).max(120),
  yearsOfExperience: z.number().min(0).max(60).optional(),
  parsedBy: z.enum(["llm", "heuristic"]),
});

const levels = Object.keys(EXPERIENCE_LEVELS) as [ExperienceLevel, ...ExperienceLevel[]];

const PatchBody = z.object({
  targetRole: z.string().trim().min(1, "Enter a target role").max(80).optional(),
  roleId: RoleIdSchema.optional(),
  experienceLevel: z.enum(levels).optional(),
  preferredLanguage: z.enum(LANGUAGES as [Language, ...Language[]]).optional(),
  resume: ResumeInput.nullable().optional(),
  completeOnboarding: z.boolean().optional(),
});

export const PUT = route(async (req) => {
  const user = await requireUser();
  rateLimit(req, "profile", { user: user.id });
  const body = await readJson(req, PatchBody);
  const { profile, contentChanged, roleChanged } = updateProfile(user.id, body);
  // tailored questions: build the pool for the chosen role once onboarding completes, top it up when the
  // resume/role changes (a role switch goes quick: MCQ + conceptual first, then one coding problem)
  if (body.completeOnboarding || contentChanged) {
    try {
      warmPool(user.id, { roleId: profile.roleId, ...(roleChanged && !body.completeOnboarding ? { light: true } : {}) });
    } catch (err) {
      console.warn("[profile] warmPool failed:", err instanceof Error ? err.message : err);
    }
  }
  return json({ profile });
});
