import "server-only";
import { z } from "zod";
import { FRONTEND_LIMITS, type FrontendTask } from "@/lib/frontend-task";
import { CURATED_TASKS } from "./tasks";

/**
 * Frontend build tasks (Labs now; practice / interviews later). Public surface:
 * - publicTasks() — curated tasks without their solutions
 * - findTask(userId, id) — full spec (curated, or generated for this user)
 * - generateFrontendTask(userId, opts) — a new task + its reference (validated in the browser before use)
 * - frontendTip(userId, req) — a short coaching line after a test run
 */
export { findTask, generateFrontendTask } from "./generate";
export { frontendTip } from "./tip";
export type { FrontendTaskSpec } from "./types";

export function publicTasks(): FrontendTask[] {
  return CURATED_TASKS.map(({ reference, hints, stretch, ...task }) => {
    void reference;
    void hints;
    void stretch;
    return task;
  });
}

const fileStr = z.string().max(FRONTEND_LIMITS.fileChars);
const FilesSchema = z.object({ html: fileStr, css: fileStr, js: fileStr });
const taskId = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);

export const TipRequestSchema = z.object({
  taskId,
  task: z.object({ title: z.string().max(120), brief: z.string().max(FRONTEND_LIMITS.brief) }).optional(),
  results: z
    .array(
      z.object({
        name: z.string().max(FRONTEND_LIMITS.testName),
        status: z.enum(["passed", "failed", "error", "timeout"]),
        message: z.string().max(800).optional(),
      }),
    )
    .max(FRONTEND_LIMITS.tests),
  files: FilesSchema,
});

export const GenerateRequestSchema = z.object({
  difficulty: z.enum(["easy", "medium", "hard"]).optional(),
  exclude: z.array(z.string().max(120)).max(40).optional(),
});

export const RevealRequestSchema = z.object({ taskId });
