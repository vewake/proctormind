import "server-only";
import { toPublicRunResult } from "@/server/runner";
import type { InterviewItem, TranscriptTurnRow } from "@/server/db/schema";
import type { Difficulty, InterviewItemView, ItemEvaluation, PublicEvaluation, TranscriptTurn } from "@/lib/types";

/** Strip anything answer-bearing that must never reach the browser (hidden test I/O). */
export function toPublicEvaluation(e: ItemEvaluation | null | undefined): PublicEvaluation | null {
  if (!e) return null;
  if (e.kind === "coding") return { ...e, run: toPublicRunResult(e.run) };
  return e;
}

export function toItemView(row: InterviewItem): InterviewItemView {
  return {
    id: row.id,
    seq: row.seq,
    bankId: row.bankId,
    kind: row.kind,
    status: row.status,
    difficulty: Math.min(5, Math.max(1, row.difficulty)) as Difficulty,
    content: row.content,
    personalization: row.personalization ?? null,
    startedAt: row.startedAt,
    submittedAt: row.submittedAt ?? null,
    draft: row.draft ?? null,
    evaluation: toPublicEvaluation(row.evaluation),
    source: itemSource(row.bankId),
    // practice help revealed so far (only ever set through the practice reveal endpoint)
    assist: row.assist ?? null,
  };
}

/**
 * The same item with its question withheld (a timed session before Begin): same shape, no prompt / statement /
 * options / title, so nothing about the question can be read before the clock starts.
 */
export function withheldItemView(view: InterviewItemView): InterviewItemView {
  const title = `Question ${view.seq}`;
  const c = view.content;
  const content: InterviewItemView["content"] =
    c.kind === "coding"
      ? {
          kind: "coding",
          title,
          statement: "",
          inputFormat: "",
          outputFormat: "",
          constraints: [],
          examples: [],
          starterCode: Object.fromEntries(Object.keys(c.starterCode).map((k) => [k, ""])) as typeof c.starterCode,
          topics: [],
        }
      : c.kind === "mcq"
        ? { kind: "mcq", title, category: c.category, prompt: "", options: [], topics: [] }
        : { kind: "conceptual", title, prompt: "", topics: [] };
  return { ...view, content, personalization: null, draft: null };
}

/** AI-generated items have bankIds starting with "gen:"; anything else came from the curated bank. */
export function itemSource(bankId: string): "generated" | "bank" {
  return bankId.startsWith("gen:") ? "generated" : "bank";
}

export function toTranscriptTurn(row: TranscriptTurnRow): TranscriptTurn {
  return {
    id: row.id,
    itemId: row.itemId ?? null,
    role: row.role,
    text: row.text,
    createdAt: row.createdAt,
    voice: row.voice ?? null,
    analysis: row.analysis ?? null,
  };
}
