import type { ConceptualQuestion } from "@/lib/types";
import type { Tag } from "@/lib/tags";

/** Spoken-answer question. `rubric` = 4–6 key points a strong answer covers; `followUps` = 2–4 probes. */
export function concept(q: Omit<ConceptualQuestion, "kind" | "tags"> & { tags: Tag[] }): ConceptualQuestion {
  return { ...q, kind: "conceptual", prompt: q.prompt.trim() };
}
