import "server-only";
import type {
  DebugCodingProblem,
  DebugReveal,
  DebugRunResponse,
  DebugTaskSummary,
  PublicDebugTask,
  RunMode,
} from "@/lib/formats";
import type { Language } from "@/lib/types";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "../db";
import { conflict } from "../http";
import { runTests, toPublicRunResult } from "../runner";
import { DEBUG_BANK_IDS, curatedDebugMeta, curatedDebugTask } from "./debug-bank";
import { bankCousinOf, labsProblem } from "./debug-problems";
import { changedLineCount, unifiedDiff } from "./diff";
import { getGenerated, listGenerated } from "./store";

/** "Fix the bug" service: find tasks, shape them for the browser, run the candidate's fix in the sandbox. */

const FILE_NAME: Record<Language, string> = {
  python: "solution.py",
  javascript: "solution.js",
  cpp: "solution.cpp",
  java: "Main.java",
};

export function debugSummary(t: DebugCodingProblem): DebugTaskSummary {
  return {
    id: t.id,
    title: t.title,
    difficulty: t.difficulty,
    topics: t.topics,
    bugCount: t.debug.bugCount,
    languages: t.debug.languages,
    source: t.source ?? "generated",
  };
}

/** Generated (newest first), then curated — summaries only (curated tests stay uncomputed). */
export function listDebugTasks(userId: string): DebugTaskSummary[] {
  const curated: DebugTaskSummary[] = curatedDebugMeta().flatMap((m) => {
    const src = labsProblem(m.sourceId);
    if (!src) return [];
    return [
      {
        id: m.id,
        title: src.title,
        difficulty: src.difficulty,
        topics: src.topics,
        bugCount: m.bugCount,
        languages: m.languages,
        source: "curated" as const,
      },
    ];
  });
  return [...listGenerated<DebugCodingProblem>(userId, "debug").map(debugSummary), ...curated];
}

export function findDebugTask(userId: string, id: string): DebugCodingProblem | null {
  if (DEBUG_BANK_IDS.includes(id)) return curatedDebugTask(id);
  return getGenerated<DebugCodingProblem>(userId, "debug", id);
}

/**
 * Defense in depth: debug tasks are built from labs-only problems, but while their source — or the bank problem
 * it resembles — is the open question in one of the user's live sessions, the fix and the full-test run stay
 * locked (they'd be a reference solution and a hidden-test oracle for it). Throws 409.
 */
export function assertNotInLiveInterview(userId: string, t: DebugCodingProblem): void {
  const cousin = bankCousinOf(t.debug.sourceId);
  const ids = [...new Set([t.debug.sourceId, t.id, ...(cousin ? [cousin] : [])])];
  const hit = db
    .select({ id: schema.interviewItems.id })
    .from(schema.interviewItems)
    .innerJoin(schema.interviews, eq(schema.interviews.id, schema.interviewItems.interviewId))
    .where(
      and(
        eq(schema.interviews.userId, userId),
        eq(schema.interviews.status, "active"),
        eq(schema.interviewItems.status, "active"),
        inArray(schema.interviewItems.bankId, ids),
      ),
    )
    .get();
  if (hit) throw conflict("This exercise is locked while the same question is open in one of your sessions. Finish that question first.");
}

export function publicDebugTask(t: DebugCodingProblem): PublicDebugTask {
  const buggyCode: Partial<Record<Language, string>> = {};
  for (const l of t.debug.languages) buggyCode[l] = t.starterCode[l];
  return {
    ...debugSummary(t),
    statement: t.statement,
    inputFormat: t.inputFormat,
    outputFormat: t.outputFormat,
    constraints: t.constraints,
    examples: t.examples,
    buggyCode,
    hint: t.debug.hint,
    sampleTests: t.tests.filter((x) => !x.hidden).length,
    totalTests: t.tests.length,
  };
}

export function debugReveal(t: DebugCodingProblem, language: Language): DebugReveal {
  const lang = t.debug.languages.includes(language) ? language : t.debug.languages[0];
  const buggy = t.starterCode[lang];
  const fixed = t.debug.fixedCode[lang] ?? (lang === "python" ? t.referencePython : "");
  return {
    bugKinds: t.debug.bugKinds,
    notes: t.debug.notes,
    language: lang,
    fixedCode: fixed,
    diff: fixed ? unifiedDiff(buggy, fixed, FILE_NAME[lang], 2) : "",
  };
}

/** Run the candidate's fix on the sample tests ("run") or every test ("submit"). Browser-safe result. */
export async function runDebug(t: DebugCodingProblem, language: Language, code: string, mode: RunMode): Promise<DebugRunResponse> {
  const tests = mode === "run" ? t.tests.filter((x) => !x.hidden) : t.tests;
  const raw = await runTests({ language, code, tests, timeLimitMs: t.timeLimitMs, checker: t.checker });
  const solved = mode === "submit" && raw.total > 0 && raw.passed === raw.total;
  return {
    result: toPublicRunResult(raw),
    solved,
    changedLines: changedLineCount(t.starterCode[language] ?? "", code),
    reveal: solved ? debugReveal(t, language) : null,
  };
}
