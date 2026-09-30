import "server-only";
import { z } from "zod";
import { SQL_FOCUS_IDS, type SqlFocus } from "@/lib/formats";
import { LANGUAGES, type Language } from "@/lib/types";
import { MAX_QUERY_BYTES } from "../runner/sql";

/** Request validation for the Labs format routes (/api/labs/{sql,debug,notebook}/…). */

/** Candidate code cap (bytes). */
export const MAX_CODE_BYTES = 100 * 1024;

const id = z.string().min(1).max(80).regex(/^[\w-]+$/);
const bytesAtMost = (max: number) => (s: string) => Buffer.byteLength(s, "utf8") <= max;

export const DifficultySchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]);
export const RunModeSchema = z.enum(["run", "submit"]);
const LanguageSchema = z.enum(LANGUAGES as [Language, ...Language[]]);

export const SqlRunSchema = z.object({
  id,
  query: z.string().max(MAX_QUERY_BYTES * 2).refine(bytesAtMost(MAX_QUERY_BYTES), "The query is too long (the limit is 10 KB)."),
  mode: RunModeSchema,
});

export const SqlGenerateSchema = z.object({
  difficulty: DifficultySchema.optional(),
  focus: z.enum(SQL_FOCUS_IDS as [SqlFocus, ...SqlFocus[]]).optional(),
});

export const DebugRunSchema = z.object({
  id,
  language: LanguageSchema,
  code: z.string().max(MAX_CODE_BYTES * 2).refine(bytesAtMost(MAX_CODE_BYTES), "The code is too long (the limit is 100 KB)."),
  mode: RunModeSchema,
});

export const DebugRevealSchema = z.object({ id, language: LanguageSchema });

export const ReviewSubmitSchema = z.object({
  id,
  comments: z
    .array(
      z.object({
        file: z.string().max(200),
        line: z.number().int().min(0).max(100_000),
        text: z.string().trim().min(1).max(1000),
      }),
    )
    .max(30),
});

export const DebugGenerateSchema = z.object({
  kind: z.enum(["debug", "review"]),
  difficulty: DifficultySchema.optional(),
  language: LanguageSchema.optional(),
});

export const NotebookCheckSchema = z.object({
  id,
  cellId: z.string().min(1).max(40),
  answer: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("compute"), value: z.number().finite() }),
      z.object({ kind: z.literal("choice"), index: z.number().int().min(0).max(20) }),
      z.object({ kind: z.literal("short"), text: z.string().max(3000) }),
    ])
    .optional(),
  reveal: z.boolean().optional(),
});

export const NotebookGenerateSchema = z.object({ difficulty: DifficultySchema.optional() });

/** GET ?id= — ids are short slugs. */
export function queryId(req: Request, name = "id"): string | null {
  const v = new URL(req.url).searchParams.get(name);
  return v && /^[\w-]{1,80}$/.test(v) ? v : null;
}

export const NotebookRunSchema = z.object({
  id,
  code: z.string().max(MAX_CODE_BYTES * 2).refine(bytesAtMost(MAX_CODE_BYTES), "The code is too long (the limit is 100 KB)."),
});
