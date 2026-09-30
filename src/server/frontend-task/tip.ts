import "server-only";
import { chat, llmEnabled } from "@/server/llm";
import { budgetLeft, takeBudget } from "@/server/ratelimit";
import type { FrontendTipRequest } from "@/lib/frontend-task";
import { clip, errorMessage, log, timeboxed } from "../sysdesign/util";
import { findTask } from "./generate";

/*
 * A short, Mira-style coaching line after a test run: what to look at next, never the code. One quick LLM call
 * when available; otherwise the failing test's hint (or the task's stretch goal when everything passes).
 */

const TIP_TIMEOUT_MS = 15_000;
/** Tips are frequent and optional: below this much daily genOther budget, keep it for interview questions. */
const TIP_BUDGET_RESERVE = 40;

const SYSTEM = `You are Mira, a senior frontend engineer coaching a candidate through a small build exercise in a practice session.
Reply with ONE or TWO short sentences (under 45 words), plain text, no markdown, no code blocks, no lists.
- If tests fail: point at the single most likely cause, in their code, of the FIRST failing test, as a nudge ("Your Escape handler is
  attached to the button, but the key event lands on the input…"). Never write the fix or paste code.
- If everything passes: one specific thing to improve next (accessibility, edge cases, code clarity) based on their code.
- No filler praise ("Great job", "Awesome"). Speak to them as "you".`;

function fallbackTip(req: FrontendTipRequest, hints: Record<string, string>, stretch: string | null): string {
  const total = req.results.length;
  const failing = req.results.filter((r) => r.status !== "passed");
  if (total > 0 && failing.length === 0) {
    return `All ${total} tests pass. ${stretch ?? "Now try it with only the keyboard: can you reach and use every control?"}`;
  }
  const first = failing[0];
  if (!first) return "Run the tests to see where you stand.";
  if (first.status === "timeout") return `"${first.name}" never finished: look for a loop that doesn't end, or a promise that never resolves.`;
  const hint = hints[first.name];
  if (hint) return `Start with "${first.name}". ${hint}`;
  return `Start with "${first.name}"${first.message ? `: ${clip(first.message, 140)}` : ""}. Re-read that line of the brief and check which element your code updates.`;
}

function clean(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, "")
    .replace(/[`*_#>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export async function frontendTip(userId: string, req: FrontendTipRequest): Promise<string> {
  const spec = findTask(userId, req.taskId);
  const fallback = fallbackTip(req, spec?.hints ?? {}, spec?.stretch ?? null);
  if (!llmEnabled() || budgetLeft("genOther", userId) <= TIP_BUDGET_RESERVE || !takeBudget("genOther", userId)) return fallback;

  const title = spec?.title ?? req.task?.title ?? "Frontend task";
  const brief = spec?.brief ?? req.task?.brief ?? "";
  const failing = req.results.filter((r) => r.status !== "passed");
  const hint = failing[0] && spec?.hints[failing[0].name];
  const prompt = [
    `TASK: ${title}`,
    clip(brief, 1500),
    "",
    `TEST RESULTS (${req.results.length - failing.length}/${req.results.length} passing):`,
    ...req.results.map((r) => `- ${r.status.toUpperCase()}: ${r.name}${r.message ? ` — ${clip(r.message, 200)}` : ""}`),
    hint ? `\nINTERNAL hint for the first failing test (rephrase, don't quote): ${hint}` : "",
    "",
    "CANDIDATE JAVASCRIPT:",
    clip(req.files.js, 5000),
    "",
    "CANDIDATE HTML:",
    clip(req.files.html, 2000),
  ]
    .filter((l) => l !== "")
    .join("\n");
  try {
    const text = await timeboxed(TIP_TIMEOUT_MS, (signal) =>
      chat({ system: SYSTEM, prompt, effort: "minimal", maxTokens: 220, temperature: 0.5, signal }),
    );
    const tip = clean(text);
    return tip.length >= 12 ? clip(tip, 360) : fallback;
  } catch (err) {
    log(`frontend tip failed: ${clip(errorMessage(err), 160)}`);
    return fallback;
  }
}
