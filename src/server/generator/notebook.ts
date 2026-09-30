import "server-only";
import { nanoid } from "nanoid";
import { z } from "zod";
import { parseCsv, type NotebookCell, type NotebookTask } from "@/lib/formats";
import type { RoleId } from "@/lib/types";
import { chatJSON } from "../llm";
import { runBatch } from "../runner";
import { candidateLine, errorMessage, log, type FormatContext, type Generated } from "../formats/context";

/*
 * Notebook task generation (ML / data roles).
 *
 *   draft (LLM): scenario, a Python program that PRINTS the dataset (seeded, stdlib only — the model never types
 *     200 rows of CSV), and 4–7 cells: compute (with a Python reference that reads the CSV on stdin), choice, short.
 *   verify in the sandbox: the dataset program runs twice with identical output, the CSV is well-formed
 *     (20–200 rows, ≤ 50 KB); every compute cell's reference runs on it and prints one finite number — that number
 *     IS the answer (never typed by the model); cells that fail are dropped.
 *   choice cells are solved independently from the prompt + a data summary and kept only on agreement.
 */

const MAX_CSV_BYTES = 50 * 1024;

const CellSchema = z.object({
  kind: z.enum(["compute", "choice", "short"]),
  prompt: z.string().describe("markdown question; compute cells state exactly what to compute, the units and the rounding"),
  explanation: z.string().describe("1–3 sentences shown after answering: why, and what it means for the scenario"),
  referencePython: z.string().describe("compute only: Python 3 (stdlib) reading the CSV from stdin and printing ONLY the number; else empty"),
  decimals: z.number().describe("compute only: decimals the prompt asks to round to (0–4); else 0"),
  unit: z.string().describe("compute only: short unit shown next to the input, e.g. %, ms, k; may be empty"),
  options: z.array(z.string()).describe("choice only: 4 options; else empty"),
  answerIndex: z.number().describe("choice only: index of the correct option; else 0"),
  rubric: z
    .array(z.object({ point: z.string(), keywords: z.array(z.string()).describe("4–7 lowercase words or stems") }))
    .describe("short only: 2–4 points a good answer covers; else empty"),
  sampleAnswer: z.string().describe("short only: a model answer, 2–4 sentences; else empty"),
});

const DraftSchema = z.object({
  title: z.string().describe("2–5 words"),
  intro: z.string().describe("markdown, 30–80 words: the scenario and what the candidate is asked to find out"),
  datasetName: z.string().describe("file name, e.g. churn.csv"),
  datasetDescription: z.string().describe("1–2 sentences: what one row is and what the key columns mean"),
  datasetPython: z.string().describe("Python 3 program (stdlib only) that prints the CSV: header + 60–200 rows"),
  cells: z.array(CellSchema).describe("4–7 cells in a sensible order"),
});
type Draft = z.infer<typeof DraftSchema>;

const SYSTEM = `You write notebook-style data exercises for ML and data interviews: a small realistic dataset and a sequence
of questions someone answers by exploring it. Everything is executed and checked — be exact.

DATASET: datasetPython is a Python 3 program using only the standard library (random, math, csv) that PRINTS the CSV to
stdout: a header row, then 60–200 rows, 4–9 columns. Use random.Random(<a fixed integer seed>) only, so every run prints
the same file. Realistic column names (snake_case) and values (round floats to 2–3 decimals). Plant the patterns the
questions are about (a leaky column, a skewed target, a confounder, class imbalance, outliers…).

CELLS (4–7, mixed):
- compute (2–4): a precise computation on the dataset — a rate, a difference of means, precision/recall at a threshold,
  a correlation, an RMSE of a baseline, a z statistic. The prompt names the columns, the formula when it's ambiguous,
  the units and the rounding ("rounded to 3 decimals"). referencePython reads the CSV from stdin (csv.DictReader) and
  prints only the unrounded number. Never state the answer anywhere.
- choice (1–2): judgment with one clearly right option — which feature leaks the label, which metric or model fits,
  what's wrong with an evaluation. 4 parallel options, no "all of the above".
- short (1): a "why / how would you" question with 2–4 rubric points (each with keywords) and a sample answer.`;

const ROLE_FOCUS: Partial<Record<RoleId, string>> = {
  ml: "model evaluation, leakage, class imbalance, thresholds, feature engineering, baselines",
  "data-scientist": "experiments and A/B tests, confounding, distributions, regression and classification metrics",
  "data-engineer": "data quality: duplicates, missing values, late or out-of-order records, skewed keys, aggregations",
};

function draftPrompt(ctx: FormatContext, avoid: string[]): string {
  return [
    "Write ONE notebook exercise.",
    candidateLine(ctx),
    `Focus for this role: ${ROLE_FOCUS[ctx.roleId] ?? "product analytics: funnels, rates, simple metrics and how to read them"}.`,
    `Difficulty ${ctx.difficulty}/5.`,
    ...(avoid.length ? [`Avoid these existing exercises: ${avoid.join("; ")}.`] : []),
  ].join("\n");
}

/** Runs several small programs on the same stdin in ONE sandbox job (one process, each in a fresh namespace). */
const MULTI_RUNNER_PY = String.raw`import contextlib, io, json, sys

job = json.loads(sys.stdin.read())
out = []
for code in job["programs"]:
    buf = io.StringIO()
    err = None
    try:
        sys.stdin = io.StringIO(job["stdin"])
        with contextlib.redirect_stdout(buf):
            exec(compile(code, "<cell>", "exec"), {"__name__": "__main__"})
    except SystemExit:
        pass
    except BaseException as e:
        err = type(e).__name__ + ": " + str(e)
    out.append({"stdout": buf.getvalue()[-2000:], "error": err})
sys.stdout = sys.__stdout__
print(json.dumps(out))
`;

/** Run several Python programs on the same stdin in one sandbox job; a string means the job itself failed. */
export async function runPrograms(stdin: string, programs: string[]): Promise<{ stdout: string; error: string | null }[] | string> {
  if (programs.length === 0) return [];
  const res = await runBatch({
    language: "python",
    code: MULTI_RUNNER_PY,
    inputs: [JSON.stringify({ stdin, programs })],
    timeLimitMs: 3000,
  });
  if (res.status !== "ok") return res.compileOutput ?? "sandbox error";
  const r = res.results[0];
  if (!r || r.status !== "ok") return r?.stderr.slice(-400) || "the programs didn't finish";
  try {
    const parsed = z.array(z.object({ stdout: z.string(), error: z.string().nullable() })).parse(JSON.parse(r.stdout.trim().split("\n").pop() ?? ""));
    return parsed;
  } catch {
    return "unreadable output";
  }
}

async function buildDataset(d: Draft): Promise<{ csv: string } | { error: string }> {
  const res = await runBatch({ language: "python", code: d.datasetPython, inputs: ["", ""], timeLimitMs: 3000, maxOutputBytes: 256 * 1024 });
  if (res.status !== "ok") return { error: `dataset program: ${res.compileOutput ?? res.status}` };
  const [a, b] = res.results;
  if (!a || a.status !== "ok") return { error: `dataset program failed: ${a?.stderr.slice(-400) ?? "no output"}` };
  if (!b || b.stdout !== a.stdout) return { error: "dataset program is not deterministic (use random.Random with a fixed seed)" };
  const csv = `${a.stdout.replace(/\r\n?/g, "\n").trim()}\n`;
  if (Buffer.byteLength(csv) > MAX_CSV_BYTES) return { error: "dataset is larger than 50 KB" };
  const { columns, rows } = parseCsv(csv);
  if (columns.length < 3 || columns.length > 12) return { error: `dataset has ${columns.length} columns (want 4–9)` };
  if (rows.length < 20 || rows.length > 200) return { error: `dataset has ${rows.length} rows (want 60–200)` };
  if (new Set(columns).size !== columns.length) return { error: "dataset has duplicate column names" };
  if (rows.some((r) => r.length !== columns.length)) return { error: "some rows have a different number of fields than the header" };
  return { csv };
}

function summary(csv: string): string {
  const { columns, rows } = parseCsv(csv);
  const lines = [columns.join(","), ...rows.slice(0, 12).map((r) => r.join(","))];
  const stats = columns.map((c, i) => {
    const vals = rows.map((r) => r[i]);
    const nums = vals.map(Number).filter((x, j) => vals[j] !== "" && Number.isFinite(x));
    if (nums.length === vals.length && nums.length > 0) {
      const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      return `${c}: numeric, min ${Math.min(...nums)}, max ${Math.max(...nums)}, mean ${mean.toFixed(3)}`;
    }
    const distinct = new Set(vals);
    const empty = vals.filter((v) => v === "").length;
    return `${c}: text, ${distinct.size} distinct${empty ? `, ${empty} empty` : ""}${distinct.size <= 6 ? ` (${[...distinct].join(" / ")})` : ""}`;
  });
  return `${rows.length} rows. First rows:\n${lines.join("\n")}\n\nColumns:\n${stats.join("\n")}`;
}

const SolveSchema = z.object({ answerIndex: z.number() });

async function solveChoice(intro: string, data: string, prompt: string, options: string[]): Promise<number | null> {
  try {
    const res = await chatJSON({
      system: "You are an experienced data scientist answering a multiple-choice question about a dataset. Pick the single best option.",
      prompt: `SCENARIO\n${intro}\n\nDATA\n${data}\n\nQUESTION\n${prompt}\n\nOPTIONS\n${options.map((o, i) => `${i}: ${o}`).join("\n")}\n\nReturn the index of the best option.`,
      schema: SolveSchema,
      effort: "medium",
      maxTokens: 1500,
      temperature: 0,
      name: "choice_answer",
    });
    return Number.isInteger(res.answerIndex) ? res.answerIndex : null;
  } catch {
    return null;
  }
}

async function verify(d: Draft): Promise<{ task: Omit<NotebookTask, "id" | "difficulty"> } | { failures: string[] }> {
  const ds = await buildDataset(d);
  if ("error" in ds) return { failures: [ds.error] };
  const failures: string[] = [];
  const computeIdx = d.cells.map((c, i) => (c.kind === "compute" ? i : -1)).filter((i) => i >= 0);
  const outputs = await runPrograms(ds.csv, computeIdx.map((i) => d.cells[i].referencePython));
  if (typeof outputs === "string") return { failures: [`compute programs: ${outputs}`] };
  const data = summary(ds.csv);

  const cells: NotebookCell[] = [];
  for (let i = 0; i < d.cells.length; i++) {
    const c = d.cells[i];
    const id = `c${i + 1}`;
    if (c.kind === "compute") {
      const o = outputs[computeIdx.indexOf(i)];
      const value = Number((o?.stdout ?? "").trim().split(/\s+/).pop());
      if (!o || o.error || !Number.isFinite(value)) {
        failures.push(`compute cell "${c.prompt.slice(0, 60)}…" failed: ${o?.error ?? `printed ${JSON.stringify(o?.stdout.slice(0, 80))}`}`);
        continue;
      }
      const decimals = Math.min(6, Math.max(0, Math.round(c.decimals)));
      cells.push({
        id,
        kind: "compute",
        prompt: c.prompt.trim(),
        explanation: c.explanation.trim(),
        answer: value,
        decimals,
        tolerance: { abs: 0.5 * 10 ** -decimals + 1e-9, rel: 1e-9 },
        referencePython: c.referencePython,
        ...(c.unit.trim() ? { unit: c.unit.trim().slice(0, 12) } : {}),
      });
    } else if (c.kind === "choice") {
      const options = c.options.map((o) => o.trim()).filter(Boolean);
      if (options.length < 3 || c.answerIndex < 0 || c.answerIndex >= options.length) {
        failures.push(`choice cell "${c.prompt.slice(0, 60)}…" is malformed`);
        continue;
      }
      const solved = await solveChoice(d.intro, data, c.prompt, options);
      if (solved !== c.answerIndex) {
        failures.push(`choice cell "${c.prompt.slice(0, 60)}…": an independent solver picked a different option`);
        continue;
      }
      cells.push({ id, kind: "choice", prompt: c.prompt.trim(), explanation: c.explanation.trim(), options, answerIndex: c.answerIndex });
    } else {
      const rubric = c.rubric
        .map((r) => ({ point: r.point.trim(), keywords: r.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean) }))
        .filter((r) => r.point && r.keywords.length > 0);
      if (rubric.length < 2 || !c.sampleAnswer.trim()) {
        failures.push(`short cell "${c.prompt.slice(0, 60)}…" needs 2–4 rubric points and a sample answer`);
        continue;
      }
      cells.push({ id, kind: "short", prompt: c.prompt.trim(), explanation: c.explanation.trim(), rubric, sampleAnswer: c.sampleAnswer.trim() });
    }
  }
  if (!cells.some((c) => c.kind === "compute") || cells.length < 4) {
    return { failures: failures.length ? failures : ["too few valid cells"] };
  }
  if (failures.length) log(`notebook "${d.title}": dropped ${failures.length} cell(s): ${failures.join(" | ")}`);
  return {
    task: {
      title: d.title.trim().slice(0, 80),
      intro: d.intro.trim(),
      dataset: {
        name: d.datasetName.trim().replace(/[^\w.-]+/g, "_").slice(0, 60) || "data.csv",
        csv: ds.csv,
        description: d.datasetDescription.trim(),
      },
      cells,
      topics: [],
      source: "generated",
    },
  };
}

/** Generate + verify one notebook task for the user's role. ~30–90 s. */
export async function generateNotebookTask(ctx: FormatContext, opts: { avoidTitles?: string[] } = {}): Promise<Generated<NotebookTask>> {
  let feedback = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const d = await chatJSON({
        system: SYSTEM,
        prompt: `${draftPrompt(ctx, opts.avoidTitles ?? [])}${feedback}`,
        schema: DraftSchema,
        effort: "medium",
        maxTokens: 10_000,
        temperature: 0.7,
        name: "notebook_task",
      });
      const v = await verify(d);
      if ("task" in v) {
        return { ok: true, item: { ...v.task, id: `gnb_${nanoid(10)}`, difficulty: ctx.difficulty, topics: [], roleId: ctx.roleId } };
      }
      feedback = `\n\nYOUR PREVIOUS ATTEMPT FAILED VERIFICATION:\n${v.failures.map((f) => `- ${f}`).join("\n")}\nWrite a corrected exercise.`;
      log(`notebook attempt ${attempt + 1} rejected: ${v.failures.join(" | ")}`);
    } catch (err) {
      log(`notebook generation failed: ${errorMessage(err)}`);
    }
  }
  return { ok: false, message: "Couldn't prepare a new notebook right now. Please try again." };
}
