/**
 * Labs formats, offline: the SQL guard (pure — no execution), curated SQL / debug / notebook / code-review /
 * system-design / frontend catalogs load and never expose their answer keys, the system-design quick check,
 * and — when the local code runner is available — the curated keys actually hold (reference SQL solves,
 * buggy programs fail, fixed programs pass, notebook answers recompute).
 */
import { eq as dEq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import type { User } from "@/server/db/schema";
import { createInterview } from "@/server/engine";
import type { DebugCodingProblem } from "@/lib/formats";
import { checkSqlQuery, runSql } from "@/server/runner/sql";
import { getRunnerStatus, runCustom } from "@/server/runner";
import { SQL_BANK } from "@/server/formats/sql-bank";
import { findSqlProblem, listSqlProblems, publicSqlProblem } from "@/server/formats/sql";
import { DEBUG_BANK_IDS, curatedDebugMeta, curatedDebugTask } from "@/server/formats/debug-bank";
import { codingProblems, getBankItem } from "@/server/bank";
import { debugReveal, listDebugTasks, publicDebugTask, runDebug } from "@/server/formats/debug";
import { NOTEBOOK_BANK_META, curatedNotebookTask } from "@/server/formats/notebook-bank";
import { checkNotebookCell, listNotebookTasks, publicNotebookTask } from "@/server/formats/notebook";
import { REVIEW_BANK } from "@/server/formats/review-bank";
import { gradeReview, publicReviewTask } from "@/server/formats/review";
import { CURATED_PROMPTS } from "@/server/sysdesign/catalog";
import { curatedFor, gradeSubmission, quickGrade, toPromptView } from "@/server/sysdesign";
import { CURATED_TASKS } from "@/server/frontend-task/tasks";
import { findTask, frontendTip, publicTasks } from "@/server/frontend-task";
import { SYS_DESIGN_STAGE_IDS, type DiagramDoc, type DiagramNodeKind } from "@/lib/diagram";
import * as A from "./lib/assert";
import { defineSuite, knownBug, pendingFix, sourceHas } from "./lib/harness";
import { activeItem, createUser, finishInterview, requireRunner } from "./lib/fixture";

const FX2_1 = "FX2.1 debug lab = solution + hidden-test oracle for interview bank problems (formats/debug-bank.ts)";
const fx21Landed = () => sourceHas("src/server/formats/debug-bank.ts", /from "\.\/debug-problems"/);
const fx21GuardLanded = () => sourceHas("src/server/formats/debug.ts", /export function assertNotInLiveInterview/);

/** SMOKE_FULL=1 runs every curated key through the runner; by default one representative each (time budget). */
const FULL = process.env.SMOKE_FULL === "1";
const sample = <T>(xs: readonly T[], preferred?: (x: T) => boolean): T[] =>
  FULL ? [...xs] : [xs.find((x) => preferred?.(x)) ?? xs[0]].filter((x): x is T => x !== undefined);
const sampleNote = (n: number, total: number) => (FULL ? `all ${total}` : `${n} of ${total}; SMOKE_FULL=1 for all`);

const ALLOWED = [
  "SELECT 1",
  "select * from orders;",
  "  WITH t AS (SELECT 1 AS x) SELECT x FROM t  ",
  "SELECT 'drop table users; delete' AS s",
  'SELECT "delete", [update] FROM t',
  "SELECT 1 -- ; DROP TABLE x",
  "SELECT 1 /* ; attach */",
  "SELECT created_at, updated_at FROM t",
];

const REJECTED: [string, RegExp][] = [
  ["", /Write a query/],
  ["   ;  ", /Write a query/],
  ["DELETE FROM orders", /single SELECT/],
  ["PRAGMA table_info(orders)", /single SELECT/],
  ["ATTACH DATABASE '/etc/passwd' AS x", /single SELECT/],
  ["EXPLAIN SELECT 1", /single SELECT/],
  ["VACUUM", /single SELECT/],
  ["SELECT 1; DROP TABLE orders", /one statement/],
  ["select * from t; attach database 'x' as y", /one statement/],
  ["WITH x AS (SELECT 1) DELETE FROM t", /DELETE/],
  ["WITH x AS (SELECT 1) INSERT INTO t SELECT * FROM x", /INSERT/],
  ["SELECT * FROM pragma_table_info('t') WHERE 1 AND (SELECT 1) OR pragma", /PRAGMA/],
  ["SELECT load_extension('evil.so')", /LOAD_EXTENSION/],
  ["SELECT 1 WHERE 1 = 1 AND replace into", /REPLACE/],
  ["SELECT * FROM t WHERE name = 'unterminated", /never closed/],
  ["SELECT 1 /* unterminated comment", /never closed/],
  ["SELECT 1\u0000", /invalid character/],
  [`SELECT '${"x".repeat(11 * 1024)}'`, /too long/],
];

function richBoard(): DiagramDoc {
  const kinds: [DiagramNodeKind, string][] = [
    ["client", "Web client"],
    ["cdn", "CDN"],
    ["lb", "Load balancer"],
    ["service", "API service"],
    ["service", "Worker"],
    ["cache", "Redis cache"],
    ["database", "Primary DB + read replicas"],
    ["queue", "Kafka queue"],
    ["storage", "Object storage"],
  ];
  const nodes = kinds.map(([kind, label], i) => ({ id: `n${i}`, kind, label, x: i * 120, y: 0, w: 100, h: 60 }));
  const edges = nodes.slice(1).map((n, i) => ({ id: `e${i}`, from: nodes[i].id, to: n.id, label: "HTTPS requests" }));
  return { nodes, edges };
}

export default defineSuite("labs", ({ test, before }) => {
  let user: User;
  before(async () => {
    user = (await createUser({ roleId: "backend" })).user;
  });

  test("SQL guard: one read-only SELECT / WITH only", () => {
    for (const q of ALLOWED) {
      const r = checkSqlQuery(q);
      A.ok(r.ok, `allowed: ${JSON.stringify(q)} → ${r.ok ? "" : r.message}`);
      if (r.ok) A.noMatch(r.sql, /;\s*$/, "trailing ; trimmed");
    }
    for (const [q, why] of REJECTED) {
      const r = checkSqlQuery(q);
      A.ok(!r.ok, `rejected: ${JSON.stringify(q.slice(0, 80))}`);
      if (!r.ok) A.match(r.message, why, `reason for ${JSON.stringify(q.slice(0, 40))}`);
    }
  });

  test("SQL guard: indentation can't smuggle in a second statement", () =>
    knownBug(
      "src/server/runner/sql.ts:237 records `;` offsets in the untrimmed text but :249 trims leading whitespace before :263 compares, so `<20 spaces>SELECT 1;SELECT 2` passes the one-statement check (the sandbox harness still refuses it)",
      () => {
        for (const q of [`${" ".repeat(20)}SELECT 1;SELECT 2`, `/* a */${"\n".repeat(14)} SELECT 1;SELECT 2`]) {
          const r = checkSqlQuery(q);
          A.ok(!r.ok, `rejected: ${JSON.stringify(q)}`);
        }
      },
    ),
  );

  test("SQL: the sandbox harness still refuses a second statement (local runner)", async () => {
    await requireRunner();
    const res = await runSql(SQL_BANK[0], `${" ".repeat(20)}SELECT 1;SELECT 2`, "run");
    A.eq(res.solved, false, "not solved");
    A.match(`${res.result.compileOutput ?? ""} ${res.sample?.error ?? ""}`, /one statement/i, "refused inside the sandbox");
  });

  test("SQL: curated problems load, keys stay server-side, references pass the guard", () => {
    A.ok(SQL_BANK.length >= 5, `curated SQL problems (${SQL_BANK.length})`);
    const listed = new Set(listSqlProblems(user.id).map((p) => p.id));
    for (const p of SQL_BANK) {
      A.ok(listed.has(p.id), `${p.id} listed`);
      A.eq(findSqlProblem(user.id, p.id)?.id, p.id, `${p.id} found`);
      A.ok(checkSqlQuery(p.referenceQuery).ok, `${p.id} reference query passes the guard`);
      A.ok(p.hiddenSeeds.length >= 1, `${p.id} has hidden datasets`);
      const pub = publicSqlProblem(p);
      A.noKeys(pub, ["referenceQuery", "hiddenSeeds", "seedSql"], `${p.id} public view`);
      A.eq(pub.hiddenDatasets, p.hiddenSeeds.length, `${p.id} hidden dataset count`);
      A.ok(pub.schemaSql.length > 0, `${p.id} schema shown`);
    }
    A.eq(findSqlProblem(user.id, "sql-does-not-exist"), null, "unknown id");
  });

  test("SQL: a guarded query never reaches the runner", async () => {
    const res = await runSql(SQL_BANK[0], "PRAGMA table_info(orders)", "run");
    A.eq(res.result.status, "compile_error", "rejected up front");
    A.eq(res.result.tests.length, 0, "nothing executed");
    A.eq(res.solved, false, "not solved");
  });

  test(`SQL: reference queries solve their problems (local runner, ${sampleNote(1, SQL_BANK.length)})`, async () => {
    await requireRunner();
    for (const p of sample(SQL_BANK)) {
      const res = await runSql(p, p.referenceQuery, "submit");
      A.eq(res.result.total, 1 + p.hiddenSeeds.length, `${p.id} datasets`);
      A.ok(res.solved, `${p.id} reference solves (${res.result.passed}/${res.result.total}) ${res.result.compileOutput ?? ""}`);
      A.noKeys(res.result.tests.filter((t) => t.hidden), ["expected", "actual"], `${p.id} hidden results`);
    }
    const wrong = await runSql(SQL_BANK[0], "SELECT 1 AS x", "run");
    A.eq(wrong.solved, false, "a wrong query is not solved");
    A.some(wrong.sample, "sample comparison shown for the visible dataset");
  }, { timeoutMs: FULL ? 90_000 : 30_000 });

  test("debug: curated tasks load; public view hides the fix", () => {
    A.ok(DEBUG_BANK_IDS.length >= 4, "curated debug tasks");
    A.eq(listDebugTasks(user.id).length, DEBUG_BANK_IDS.length, "all curated tasks listed");
    for (const id of DEBUG_BANK_IDS) {
      const t = A.some(curatedDebugTask(id), `${id} builds`);
      const pub = publicDebugTask(t);
      A.noKeys(pub, ["fixedCode", "referencePython", "notes", "tests", "bugKinds"], `${id} public view`);
      A.ok(t.debug.languages.length > 0, `${id} has at least one buggy variant`);
      for (const l of t.debug.languages) {
        A.ok((pub.buggyCode[l] ?? "").length > 0, `${id} buggy ${l} shown`);
        const reveal = debugReveal(t, l);
        A.eq(reveal.language, l, `${id} reveal in ${l}`);
        A.ok(reveal.fixedCode.length > 0 && reveal.diff.includes("@@"), `${id} ${l} reveal has a fix + diff`);
        A.ok(reveal.fixedCode !== t.starterCode[l], `${id} ${l} fix differs from the buggy code`);
      }
      A.ok(pub.sampleTests > 0 && pub.totalTests > pub.sampleTests, `${id} sample + hidden tests`);
    }
  });

  test("debug: lab tasks are never built from interview-servable bank problems", () =>
    pendingFix(FX2_1, fx21Landed, () => {
      const statements = new Set(codingProblems.map((p) => p.statement.trim()));
      for (const m of curatedDebugMeta()) {
        A.eq(getBankItem(m.sourceId), undefined, `${m.id}: source ${m.sourceId} is not in the interview bank`);
        A.eq(getBankItem(m.id), undefined, `${m.id} is not a bank id`);
        const t = A.some(curatedDebugTask(m.id), `${m.id} builds`);
        A.ok(!statements.has(t.statement.trim()), `${m.id}: not a re-titled bank problem`);
      }
      for (const d of [1, 2, 3] as const) {
        A.ok(codingProblems.filter((p) => p.difficulty === d).length >= 2, `offline interviews keep ≥ 2 coding problems at difficulty ${d}`);
      }
    }));

  test("debug: fix + full run stay locked while the same question is open in a live session", () =>
    pendingFix(FX2_1, fx21GuardLanded, async () => {
      const mod = (await import("@/server/formats/debug")) as Record<string, unknown>;
      const guard = mod.assertNotInLiveInterview as ((userId: string, t: DebugCodingProblem) => void) | undefined;
      A.ok(typeof guard === "function", "formats/debug.ts exports assertNotInLiveInterview");
      const { bankCousinOf } = (await import("@/server/formats/debug-problems")) as { bankCousinOf?: (id: string) => string | null };
      const t = A.some(curatedDebugTask(DEBUG_BANK_IDS[0]), "a curated debug task");
      const openId = bankCousinOf?.(t.debug.sourceId) ?? t.debug.sourceId;
      const u = (await createUser({ roleId: "backend" })).user;
      guard(u.id, t); // no live session → unlocked
      const { id } = await createInterview(u, { mode: "practice", roleId: "backend", practice: { difficulty: "easy", kinds: ["coding"], topics: [] } });
      db.update(schema.interviewItems).set({ bankId: openId }).where(dEq(schema.interviewItems.id, A.some(activeItem(id), "coding item").id)).run();
      await A.rejectsStatus(() => guard(u.id, t), 409, `locked while ${openId} is the open question`);
      guard(user.id, t); // someone else's session doesn't lock it
      await finishInterview(id);
      guard(u.id, t); // unlocked once the session ended
      for (const route of ["reveal", "run"]) {
        A.ok(sourceHas(`src/app/api/labs/debug/${route}/route.ts`, /assertNotInLiveInterview/), `POST /api/labs/debug/${route} applies the lock`);
      }
    }));

  test(`debug: buggy programs fail, fixed programs pass (local runner, ${sampleNote(1, DEBUG_BANK_IDS.length)})`, async () => {
    await requireRunner();
    const local = (await getRunnerStatus()).local; // null = Docker (every language available)
    // smallest python task by default (the curated tests are multi-MB stress inputs)
    for (const id of sample(DEBUG_BANK_IDS, (x) => x === "dbg-balanced-brackets")) {
      const t = curatedDebugTask(id)!;
      for (const lang of FULL ? t.debug.languages : t.debug.languages.slice(0, 1)) {
        if (local && !local[lang]) continue; // no local toolchain for this language
        const buggy = await runDebug(t, lang, t.starterCode[lang], "submit");
        A.eq(buggy.solved, false, `${id}/${lang}: the buggy program fails at least one test (${buggy.result.passed}/${buggy.result.total})`);
        const fixed = await runDebug(t, lang, debugReveal(t, lang).fixedCode, "submit");
        A.ok(fixed.solved, `${id}/${lang}: the fix passes (${fixed.result.passed}/${fixed.result.total}) ${fixed.result.compileOutput ?? ""}`);
        A.some(fixed.reveal, `${id}/${lang}: reveal comes with a solve`);
      }
    }
  }, { timeoutMs: FULL ? 180_000 : 30_000 });

  test("notebook: curated tasks load, answers hidden, cells grade", async () => {
    A.eq(listNotebookTasks(user.id).length, NOTEBOOK_BANK_META.length, "all curated notebooks listed");
    for (const meta of NOTEBOOK_BANK_META) {
      const t = A.some(curatedNotebookTask(meta.id), `${meta.id} builds`);
      A.eq(t.cells.length, meta.cellCount, `${meta.id} cell count matches the listing`);
      A.ok(t.dataset.csv.split("\n").length > 10, `${meta.id} has data`);
      A.noKeys(publicNotebookTask(t), ["answer", "answerIndex", "sampleAnswer", "referencePython", "rubric", "explanation", "tolerance"], `${meta.id} public view`);
      for (const c of t.cells) {
        const ans =
          c.kind === "compute"
            ? { kind: "compute" as const, value: c.answer }
            : c.kind === "choice"
              ? { kind: "choice" as const, index: c.answerIndex }
              : { kind: "short" as const, text: c.sampleAnswer };
        const r = A.some(await checkNotebookCell(t, c.id, ans, false), `${meta.id}/${c.id} graded`);
        A.ok(r.correct, `${meta.id}/${c.id} (${c.kind}): the key is accepted — ${r.feedback}`);
        A.some(r.reveal, `${meta.id}/${c.id} answer revealed once correct`);
        if (c.kind === "compute") {
          const off = await checkNotebookCell(t, c.id, { kind: "compute", value: c.answer + 1000 }, false);
          A.eq(off?.correct, false, `${meta.id}/${c.id} a wrong number is rejected`);
          A.eq(off?.reveal, null, `${meta.id}/${c.id} no reveal when wrong`);
        }
      }
      A.eq(await checkNotebookCell(t, "no-such-cell", undefined, true), null, `${meta.id} unknown cell`);
    }
  });

  test(`notebook: compute answers recompute from the dataset (local runner, ${sampleNote(1, NOTEBOOK_BANK_META.length)})`, async () => {
    await requireRunner();
    for (const meta of sample(NOTEBOOK_BANK_META)) {
      const t = curatedNotebookTask(meta.id)!;
      for (const c of t.cells) {
        if (c.kind !== "compute") continue;
        const r = await runCustom({ language: "python", code: c.referencePython, input: t.dataset.csv, timeLimitMs: 5000 });
        A.eq(r.status, "ok", `${meta.id}/${c.id} reference runs (${r.stderr.slice(0, 200)})`);
        const v = Number(r.stdout.trim());
        A.ok(Math.abs(v - c.answer) <= c.tolerance.abs + c.tolerance.rel * Math.abs(c.answer), `${meta.id}/${c.id}: stored ${c.answer}, recomputed ${v}`);
      }
    }
  }, { timeoutMs: FULL ? 90_000 : 30_000 });

  test("code review: curated tasks hide issues; line matching grades offline", async () => {
    A.ok(REVIEW_BANK.length >= 3, "curated review tasks");
    for (const t of REVIEW_BANK) {
      A.ok(t.issues.length > 0 && t.diff.includes("@@"), `${t.id} has a diff + issues`);
      A.noKeys(publicReviewTask(t), ["issues", "keywords", "explanation"], `${t.id} public view`);
      const none = await gradeReview(t, []);
      A.deepEq([none.found, none.score], [0, 0], `${t.id} no comments → nothing found`);
      const all = await gradeReview(
        t,
        t.issues.map((i) => ({ file: i.file, line: i.line, text: `${i.keywords.join(" ")} — ${i.title}` })),
      );
      A.eq(all.found, all.total, `${t.id} a comment on each issue finds it (${all.found}/${all.total})`);
      A.eq(all.score, 1, `${t.id} full score`);
      A.eq(all.matchedBy, "lines", `${t.id} offline matching`);
    }
  });

  test("system design: catalog + quick check grading", async () => {
    A.ok(CURATED_PROMPTS.length >= 4, "curated prompts");
    for (const spec of CURATED_PROMPTS) {
      for (const id of SYS_DESIGN_STAGE_IDS) A.ok(spec.stages[id]?.points.length > 0, `${spec.id} stage ${id} has key points`);
      A.noKeys(toPromptView(spec), ["points", "keywords", "deepDives"], `${spec.id} prompt view`);
    }
    for (const roleId of ["backend", "frontend", "ml"] as const) A.ok(curatedFor(roleId, "mid").length === CURATED_PROMPTS.length, `${roleId} prompts`);

    const spec = CURATED_PROMPTS[0];
    const empty = quickGrade({ spec, diagram: { nodes: [], edges: [] }, notes: "", png: null });
    A.eq(empty.method, "quick", "quick check");
    A.ok(empty.overall < 0.15, `empty answer scores ~0 (${empty.overall})`);
    A.eq(empty.stages.length, SYS_DESIGN_STAGE_IDS.length, "every stage graded");
    A.ok(empty.improvements.length > 0, "improvements suggested");

    const keywords = SYS_DESIGN_STAGE_IDS.flatMap((id) => spec.stages[id].points.flatMap((p) => p.keywords));
    const notes = `Requirements and estimates: 10k requests per second, 5 TB per year, 200 ms p99. ${keywords.join(". ")}.`;
    const rich = quickGrade({ spec, diagram: richBoard(), notes, png: null });
    A.ok(rich.overall > 0.8, `a complete answer scores high (${rich.overall.toFixed(2)})`);
    A.ok(rich.stages.every((s) => s.score > 0.5), "every stage credited");
    A.ok(rich.strengths.length > 0, "strengths listed");
    A.ok(rich.overall > empty.overall, "more coverage → higher score");
    A.ok(rich.nextQuestion.length > 10, "follow-up question");

    const graded = await gradeSubmission(user.id, { promptId: spec.id, diagram: richBoard(), notes, png: null }, "mid");
    A.eq(graded.method, "quick", "offline grading = quick check");
    A.eq(graded.promptId, spec.id, "graded against the curated key");
    await A.rejectsStatus(
      () => gradeSubmission(user.id, { promptId: spec.id, diagram: richBoard(), notes, png: "data:image/jpeg;base64,AAAA" }, "mid"),
      400,
      "only PNG boards",
    );
    const generic = await gradeSubmission(user.id, { promptId: "gen-unknown", prompt: { title: "Design a chat app", brief: "1:1 messaging" }, diagram: richBoard(), notes, png: null }, "mid");
    A.eq(generic.promptId, "gen-unknown", "unknown prompts use the generic key");
  });

  test("frontend tasks: catalog shape, keys stay server-side, offline tip", async () => {
    const tasks = publicTasks();
    A.eq(tasks.length, CURATED_TASKS.length, "every curated task public");
    A.eq(new Set(tasks.map((t) => t.id)).size, tasks.length, "unique ids");
    A.noKeys(tasks, ["reference", "hints", "stretch"], "public tasks");
    for (const t of tasks) {
      A.includes(["easy", "medium", "hard"], t.difficulty, `${t.id} difficulty`);
      A.ok(t.title.length > 0 && t.brief.length > 20, `${t.id} title + brief`);
      A.ok(["html", "css", "js"].every((k) => typeof t.starter[k as "html"] === "string"), `${t.id} starter files`);
      A.ok(t.tests.length >= 2, `${t.id} tests`);
      A.eq(new Set(t.tests.map((x) => x.name)).size, t.tests.length, `${t.id} unique test names`);
      A.ok(t.tests.every((x) => x.code.trim().length > 0), `${t.id} test bodies`);
      const spec = A.some(findTask(user.id, t.id), `${t.id} full spec`);
      A.ok(spec.reference.js.length > 0 && spec.reference.html.length > 0, `${t.id} reference solution`);
      for (const k of Object.keys(spec.hints)) A.includes(t.tests.map((x) => x.name), k, `${t.id} hint keyed by a real test name`);
    }
    const t = tasks[0];
    const tip = await frontendTip(user.id, {
      taskId: t.id,
      results: t.tests.map((x, i) => ({ name: x.name, status: i === 0 ? ("failed" as const) : ("passed" as const), message: "expected 1, got 0" })),
      files: t.starter,
    });
    A.ok(tip.length > 10, `offline tip (${tip})`);
    A.eq(findTask(user.id, "no-such-task"), null, "unknown task");
  });
});
