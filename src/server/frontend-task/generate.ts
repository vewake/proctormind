import "server-only";
import { z } from "zod";
import { nanoid } from "nanoid";
import { chatJSON, llmEnabled } from "@/server/llm";
import { takeBudget } from "@/server/ratelimit";
import {
  FRONTEND_LIMITS,
  FRONTEND_TEST_API,
  type FrontendDifficulty,
  type FrontendFiles,
  type FrontendTask,
} from "@/lib/frontend-task";
import { clip, errorMessage, log, timeboxed } from "../sysdesign/util";
import { curatedTask } from "./tasks";
import type { FrontendTaskSpec } from "./types";

/*
 * New frontend tasks from the LLM. There is no browser on the server, so a generated task can't be verified
 * here: it ships its reference solution and the Labs page runs it once in the sandbox (reference must pass
 * every test, the starter must fail at least one) before offering the task. The server only checks structure
 * and forbidden APIs, and keeps the spec in memory for tips.
 */

const GEN_TIMEOUT_MS = 60_000;

const GenSchema = z.object({
  title: z.string().describe("at most 6 words, e.g. 'Accordion with keyboard support'"),
  brief: z
    .string()
    .describe("markdown: one sentence, then 3–5 bullet points stating the exact required behaviour, naming every id / class / attribute the tests use"),
  difficulty: z.enum(["easy", "medium", "hard"]),
  tags: z.array(z.string()).describe("2–4 lowercase tags, e.g. 'events', 'accessibility', 'timers'"),
  starterHtml: z.string().describe("body markup only, with every element and id the tests need; the same markup the reference uses"),
  starterCss: z.string().describe("tasteful, compact CSS for the component"),
  starterJs: z.string().describe("queries the elements and leaves the behaviour as TODO comments with empty functions; must NOT pass the tests"),
  referenceJs: z.string().describe("a complete, clean vanilla-JS solution that passes every test"),
  tests: z
    .array(
      z.object({
        name: z.string().describe("short behaviour description, e.g. 'Escape closes the menu'"),
        code: z.string().describe("async function body using only the listed helpers"),
        hint: z.string().describe("one sentence nudging towards the fix without giving the code"),
      }),
    )
    .describe("4–6 independent tests; each runs on a fresh page"),
  stretch: z.string().describe("one sentence: what to try once everything passes"),
});

const SYSTEM = `You write small frontend build exercises for interview practice. The candidate edits HTML, CSS and JavaScript in the
browser; tests run inside a sandboxed page with no network.
Hard rules:
- Vanilla DOM only: no frameworks, no imports, no external URLs, no fetch/XMLHttpRequest, no localStorage/sessionStorage/cookies
  (they throw in the sandbox), no alert/confirm/prompt, no <form> submission (listen for keydown / click instead).
- The HTML is shared by the starter and the reference, so it must already contain every element, id, role and attribute the
  tests query. Behaviour lives only in the JavaScript.
- Tests are deterministic and independent (each gets a fresh page); waits are at most 1000 ms in total per test.
- Every test must FAIL on the starter and PASS on the reference.
- Scope: something a candidate can finish in 15–30 minutes (menus, accordions, carousels, form validation, drag-free sortable lists,
  toasts, pagination, character counters, OTP inputs, a stopwatch …).

${FRONTEND_TEST_API}`;

const FORBIDDEN =
  /\b(?:fetch|eval|alert|confirm|prompt|importScripts|import)\s*\(|\b(?:XMLHttpRequest|localStorage|sessionStorage|indexedDB|WebSocket|sendBeacon)\b|document\.cookie|<script\s[^>]*src=|<link\s/i;

interface Stored {
  spec: FrontendTaskSpec;
  userId: string;
  at: number;
}
const MAX_STORED = 300;
const store = ((globalThis as unknown as { __pmFrontendTasks?: Map<string, Stored> }).__pmFrontendTasks ??= new Map());

/** A task spec the user may ask about: curated, or generated for this same user (process memory). */
export function findTask(userId: string, id: string): FrontendTaskSpec | null {
  const curated = curatedTask(id);
  if (curated) return curated;
  const s = store.get(id);
  return s && s.userId === userId ? s.spec : null;
}

function remember(userId: string, spec: FrontendTaskSpec): void {
  store.set(spec.id, { spec, userId, at: Date.now() });
  if (store.size > MAX_STORED) {
    const oldest = [...store.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, store.size - MAX_STORED);
    for (const [id] of oldest) store.delete(id);
  }
}

function problemWith(raw: z.infer<typeof GenSchema>): string | null {
  const t = raw.title.trim();
  if (t.length < 4 || t.length > 60) return "bad title";
  if (raw.brief.trim().length < 60 || raw.brief.length > FRONTEND_LIMITS.brief) return "bad brief";
  for (const [name, code] of [
    ["starterHtml", raw.starterHtml],
    ["starterCss", raw.starterCss],
    ["starterJs", raw.starterJs],
    ["referenceJs", raw.referenceJs],
  ] as const) {
    if (code.length > FRONTEND_LIMITS.fileChars) return `${name} too long`;
    if (FORBIDDEN.test(code)) return `${name} uses a forbidden API`;
  }
  if (raw.starterHtml.trim().length < 20 || raw.referenceJs.trim().length < 40) return "missing code";
  const tests = raw.tests.filter((x) => x.name.trim() && x.code.trim());
  if (tests.length < 3) return `only ${tests.length} tests`;
  if (tests.length > FRONTEND_LIMITS.tests) return "too many tests";
  for (const x of tests) {
    if (x.code.length > FRONTEND_LIMITS.testChars) return "a test is too long";
    if (FORBIDDEN.test(x.code)) return "a test uses a forbidden API";
  }
  if (new Set(tests.map((x) => x.name.trim().toLowerCase())).size !== tests.length) return "duplicate test names";
  return null;
}

/** Generated task + its reference solution, or null (no LLM / budget spent / invalid output). */
export async function generateFrontendTask(
  userId: string,
  opts: { difficulty?: FrontendDifficulty; exclude: string[] },
): Promise<{ task: FrontendTask; reference: FrontendFiles } | { error: string }> {
  if (!llmEnabled()) return { error: "New tasks can't be created right now. Pick one of the tasks in the list." };
  if (!takeBudget("genCoding", userId)) return { error: "You've created the maximum number of new tasks for today. Pick one from the list." };
  const t0 = Date.now();
  try {
    const raw = await timeboxed(GEN_TIMEOUT_MS, (signal) =>
      chatJSON({
        system: SYSTEM,
        prompt: [
          `Write one ${opts.difficulty ?? "medium"} exercise.`,
          opts.exclude.length ? `Avoid these (already in the list): ${opts.exclude.slice(0, 30).join(" | ")}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        schema: GenSchema,
        name: "frontend_task",
        effort: "low",
        maxTokens: 7000,
        temperature: 0.8,
        signal,
      }),
    );
    const bad = problemWith(raw);
    if (bad) throw new Error(bad);
    const html = raw.starterHtml.trim() + "\n";
    const css = raw.starterCss.trim() + "\n";
    const tests = raw.tests
      .filter((x) => x.name.trim() && x.code.trim())
      .map((x) => ({ name: clip(x.name.trim(), FRONTEND_LIMITS.testName), code: x.code.trim(), hint: x.hint.trim() }));
    const spec: FrontendTaskSpec = {
      id: `gen-${nanoid(10)}`,
      title: raw.title.trim(),
      brief: raw.brief.trim(),
      difficulty: raw.difficulty,
      tags: raw.tags.map((x) => x.trim().toLowerCase()).filter(Boolean).slice(0, 4),
      source: "generated",
      starter: { html, css, js: raw.starterJs.trim() + "\n" },
      tests: tests.map(({ name, code }) => ({ name, code })),
      reference: { html, css, js: raw.referenceJs.trim() + "\n" },
      hints: Object.fromEntries(tests.map((x) => [x.name, x.hint])),
      stretch: raw.stretch.trim(),
    };
    remember(userId, spec);
    log(`frontend task generated in ${((Date.now() - t0) / 1000).toFixed(1)} s: "${spec.title}"`);
    const { reference, hints, stretch, ...task } = spec;
    void hints;
    void stretch;
    return { task, reference };
  } catch (err) {
    log(`frontend task generation failed after ${((Date.now() - t0) / 1000).toFixed(1)} s: ${clip(errorMessage(err), 200)}`);
    return { error: "Couldn't create a new task this time. Try again, or pick one from the list." };
  }
}
