import "server-only";
import { z } from "zod";
import { PRACTICE_TOPICS, ROLE_IDS, type PracticeTopicId } from "@/lib/roles";
import type { RoleId } from "@/lib/types";

/** Request body schemas for the interview lifecycle routes. */

export const LanguageSchema = z.enum(["python", "javascript", "cpp", "java"]);

const MAX_CODE = 100_000;
const MAX_TEXT = 20_000;

export const ItemResponseSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("coding"), language: LanguageSchema, code: z.string().max(MAX_CODE, "Code is too long") }),
  z.object({ kind: z.literal("mcq"), choiceIndex: z.number().int().min(0) }),
  z.object({ kind: z.literal("conceptual"), text: z.string().max(MAX_TEXT, "Answer is too long") }),
]);

export const RoleIdSchema = z.enum(ROLE_IDS as [RoleId, ...RoleId[]]);
export const PracticeTopicSchema = z.enum(PRACTICE_TOPICS.map((t) => t.id) as [PracticeTopicId, ...PracticeTopicId[]]);
const ItemKindSchema = z.enum(["coding", "mcq", "conceptual"]);

export const PracticeSettingsSchema = z.object({
  difficulty: z.enum(["easy", "medium", "hard", "adaptive"]),
  kinds: z.array(ItemKindSchema).min(1).max(3).transform((k) => [...new Set(k)]),
  topics: z.array(PracticeTopicSchema).max(PRACTICE_TOPICS.length).transform((t) => [...new Set(t)] as string[]),
});

export const CreateInterviewSchema = z.object({
  mode: z.enum(["oa", "technical", "resume", "behavioral", "practice"]),
  durationMin: z.number().int().min(5).max(180).optional(),
  targetRole: z.string().trim().max(120).optional(),
  roleId: RoleIdSchema.optional(),
  language: LanguageSchema.optional(),
  practice: PracticeSettingsSchema.optional(),
});

/** PATCH /api/interviews/:id/settings */
export const UpdatePracticeSettingsSchema = PracticeSettingsSchema.partial();

/** POST /api/interviews/:id/reveal */
export const RevealSchema = z.object({
  itemId: z.string().min(1),
  what: z.enum(["hint", "solution"]),
});

export const RunSchema = z.object({
  itemId: z.string().min(1),
  language: LanguageSchema,
  code: z.string().max(MAX_CODE, "Code is too long"),
  customInput: z.string().max(64_000, "Custom input is too long").optional(),
});

export const SubmitSchema = z.object({
  itemId: z.string().min(1),
  response: ItemResponseSchema,
});

export const NextSchema = z.object({
  /** the item the client is currently on; lets the server tell a double click from a real skip */
  itemId: z.string().min(1).optional(),
});

export const DraftSchema = z.object({
  itemId: z.string().min(1),
  draft: ItemResponseSchema,
});

export const ProctorEventTypeSchema = z.enum([
  "tab_hidden",
  "window_blur",
  "paste",
  "fullscreen_exit",
  "face_missing",
  "multiple_faces",
  "looking_away",
  "phone_detected",
]);

export const ProctorSchema = z.union([
  z.object({
    frame: z.string().min(1).max(1_000_000, "Frame too large (max 400 KB)"),
    itemId: z.string().nullish(),
  }),
  z.object({
    type: ProctorEventTypeSchema,
    itemId: z.string().nullish(),
    detail: z.string().max(2_000).nullish(),
  }),
]);
