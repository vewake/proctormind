import "server-only";
import { z } from "zod";
import { ROLE_IDS } from "@/lib/roles";
import {
  DIAGRAM_LIMITS,
  DIAGRAM_NODE_KINDS,
  SYS_DESIGN_NOTES_MAX,
  sanitizeDiagram,
  type DiagramDoc,
  type SysDesignFeedback,
  type SysDesignLevel,
} from "@/lib/diagram";
import type { RoleId } from "@/lib/types";
import { HttpError, badRequest } from "@/server/http";
import { gradeSystemDesign } from "./grade";
import { findPrompt, genericSpec } from "./prompts";

/**
 * System-design round (Labs now; interviews later). Public surface:
 * - curatedFor(roleId, level) / toPromptView(spec) — question views for the page
 * - newPrompt(userId, { roleId, level, exclude }) — a fresh (generated or curated) question
 * - gradeSubmission(userId, body) — feedback for a board + notes
 * - request schemas for the API routes
 */
export { curatedFor, findPrompt, toPromptView } from "./prompts";
export { newPrompt } from "./generate";
export { quickGrade } from "./grade";
export { labsProfile } from "./util";
export type { SysDesignSpec } from "./types";

const RoleIdSchema = z.enum(ROLE_IDS as [RoleId, ...RoleId[]]);
const LevelSchema = z.enum(["junior", "mid", "senior"]);

export const PromptRequestSchema = z.object({
  roleId: RoleIdSchema.optional(),
  level: LevelSchema.optional(),
  exclude: z.array(z.string().max(120)).max(50).optional(),
});

const idStr = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);

/** Shape + caps only; `sanitizeDiagram` then drops dangling / duplicate pieces. */
export const DiagramSchema = z.object({
  nodes: z
    .array(
      z.object({
        id: idStr,
        kind: z.enum(DIAGRAM_NODE_KINDS),
        label: z.string().max(DIAGRAM_LIMITS.note * 2),
        x: z.number(),
        y: z.number(),
        w: z.number(),
        h: z.number(),
      }),
    )
    .max(DIAGRAM_LIMITS.nodes),
  edges: z
    .array(z.object({ id: idStr, from: idStr, to: idStr, label: z.string().max(DIAGRAM_LIMITS.label * 2).optional() }))
    .max(DIAGRAM_LIMITS.edges),
});

export const GradeRequestSchema = z.object({
  promptId: z.string().min(1).max(60),
  prompt: z.object({ title: z.string().max(120), brief: z.string().max(800) }).optional(),
  diagram: DiagramSchema,
  notes: z.string().max(SYS_DESIGN_NOTES_MAX),
  png: z.string().max(Math.ceil((DIAGRAM_LIMITS.pngBytes * 4) / 3) + 64).nullish(),
});

/** Largest body the grade route accepts (PNG as base64 + diagram + notes). */
export const GRADE_MAX_BYTES = 1_200_000;

const PNG_PREFIX = "data:image/png;base64,";

/** Validates the PNG data URL (type, base64, decoded size). null when absent. */
function checkPng(png: string | null | undefined): string | null {
  if (!png) return null;
  if (!png.startsWith(PNG_PREFIX)) throw badRequest("The board image must be a PNG");
  const b64 = png.slice(PNG_PREFIX.length);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw badRequest("The board image is not valid base64");
  const bytes = Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);
  if (bytes > DIAGRAM_LIMITS.pngBytes) throw new HttpError(413, "The board image is too large (max 600 KB)");
  return png;
}

export async function gradeSubmission(
  userId: string,
  body: z.infer<typeof GradeRequestSchema>,
  level: SysDesignLevel,
): Promise<SysDesignFeedback> {
  const spec =
    findPrompt(userId, body.promptId) ??
    genericSpec(body.promptId, body.prompt?.title ?? "System design", body.prompt?.brief ?? "", level);
  const diagram: DiagramDoc = sanitizeDiagram(body.diagram);
  return gradeSystemDesign(userId, { spec, diagram, notes: body.notes, png: checkPng(body.png) });
}
