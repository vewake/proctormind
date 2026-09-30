import "server-only";
import { getBankItem } from "./bank";
import type { CodingProblem, ItemInstance } from "@/lib/types";

/**
 * The single way to get the full (answer-bearing) coding problem behind an interview item —
 * works for curated bank problems and AI-generated ones stored in the instance.
 * Generated problems come back without `scaling`; use `prepareScaling` from `src/server/generator`
 * to build it (it runs the stored Python input generator in the sandbox). `checker` (float tolerance for
 * real-valued answers) is kept: pass it to `runTests` for sample runs; `evaluateCoding` applies it itself.
 */
export function resolveCodingProblem(instance: ItemInstance): CodingProblem | null {
  if (instance.kind !== "coding") return null;
  if (instance.problem) {
    const { generated: _g, scalingGenerator: _s, referencePython: _r, ...rest } = instance.problem;
    void _g;
    void _s;
    void _r;
    return { ...rest, kind: "coding" };
  }
  const item = getBankItem(instance.bankId);
  return item?.kind === "coding" ? item : null;
}
