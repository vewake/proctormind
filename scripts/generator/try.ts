/**
 * Try the question generator end to end (real LLM + real sandbox).
 *
 *   set -a; . ./.env.local; set +a
 *   DATABASE_PATH=/tmp/gen-try.db NODE_OPTIONS=--conditions=react-server npx tsx scripts/generator/try.ts \
 *     [--profile backend|ml|none] [--coding 3] [--mcq 4] [--conceptual 3] [--difficulty 3] [--pool] \
 *     [--show] [--out result.json]
 *
 * --pool   also creates a throwaway user with the profile, warms its pool (awaited) and takes items.
 * --show   prints the first generated coding problem in full (statement, tests summary, starters).
 * --reserve  interview flow: pregenerateForInterview + awaitPoolItem + generateItem (timeout) + reservation isolation.
 * --scaling  runs prepareScaling on each generated problem and the runner's complexity estimate of its reference.
 * GENERATOR_DEBUG=1 prints verification failures and repair diagnoses.
 */
import fs from "node:fs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { newId } from "@/server/auth";
import { generateCodingDetailed, type CodingReport } from "@/server/generator/coding";
import { awaitPoolItem, generateItem, pregenerateForInterview, prepareScaling } from "@/server/generator";
import { estimateComplexity } from "@/server/runner";
import { generateMcqDetailed, type McqReport } from "@/server/generator/mcq";
import { generateConceptualDetailed, type ConceptualReport } from "@/server/generator/conceptual";
import { mcqCategoriesFor, takeFromPool, warmPoolNow } from "@/server/generator/pool";
import type { GenerationContext } from "@/server/generator/types";
import type { ConceptualQuestion, Difficulty, McqCategory, ResumeProfile, StoredCodingProblem } from "@/lib/types";

const BACKEND: ResumeProfile = {
  name: "Aarav Mehta",
  headline: "Backend engineer — Node.js, PostgreSQL, Redis",
  summary: "Backend engineer with 2 years building order and payments services.",
  skills: [
    { name: "Node.js", category: "framework", confidence: 0.95 },
    { name: "TypeScript", category: "language", confidence: 0.9 },
    { name: "PostgreSQL", category: "database", confidence: 0.9 },
    { name: "Redis", category: "database", confidence: 0.85 },
    { name: "Kafka", category: "tool", confidence: 0.6 },
    { name: "Docker", category: "tool", confidence: 0.7 },
    { name: "Express", category: "framework", confidence: 0.8 },
  ],
  projects: [
    {
      name: "ShopEase",
      description:
        "E-commerce order service: REST API for carts, checkout and inventory; token-bucket rate limiter in Redis; product listing cache with invalidation on writes; PostgreSQL transactions with row-level locks to prevent overselling.",
      tech: ["Node.js", "Express", "PostgreSQL", "Redis", "Docker"],
      tags: ["backend", "rest-api", "caching", "rate-limiting", "postgres", "redis"],
    },
    {
      name: "LogLens",
      description:
        "Log aggregation pipeline: services ship JSON logs to Kafka, a consumer groups them by request id and flags error bursts; dashboards over hourly aggregates.",
      tech: ["Kafka", "Node.js", "PostgreSQL"],
      tags: ["logging", "kafka", "streaming", "backend"],
    },
  ],
  experience: [
    {
      company: "Northwind Payments",
      role: "Backend Engineer",
      start: "2023",
      highlights: [
        "Built the refund reconciliation job matching ledger entries across two providers.",
        "Cut p99 latency of the payment status API from 420 ms to 90 ms with a Redis read-through cache.",
      ],
      tech: ["Node.js", "PostgreSQL", "Redis"],
    },
  ],
  education: [{ institution: "Pune Institute of Technology", degree: "B.E.", field: "Computer Engineering", year: "2023" }],
  tags: ["nodejs", "javascript", "typescript", "backend", "postgres", "sql", "databases", "redis", "caching", "kafka", "rest-api", "docker"],
  yearsOfExperience: 2,
  parsedBy: "llm",
};

const ML: ResumeProfile = {
  name: "Priya Nair",
  headline: "ML engineer — model evaluation and data pipelines",
  skills: [
    { name: "Python", category: "language", confidence: 0.95 },
    { name: "PyTorch", category: "framework", confidence: 0.85 },
    { name: "pandas", category: "framework", confidence: 0.9 },
    { name: "scikit-learn", category: "framework", confidence: 0.85 },
    { name: "SQL", category: "language", confidence: 0.6 },
    { name: "Airflow", category: "tool", confidence: 0.5 },
  ],
  projects: [
    {
      name: "FraudScope",
      description:
        "Real-time fraud scoring for card transactions: gradient-boosted model served behind FastAPI, sliding-window features per card (spend velocity, merchant diversity), drift monitoring on daily score distributions.",
      tech: ["Python", "scikit-learn", "FastAPI", "pandas"],
      tags: ["ml", "python", "fastapi", "payments", "streaming"],
    },
    {
      name: "ReviewSense",
      description: "Sentiment classifier for product reviews: fine-tuned DistilBERT, active learning loop to pick reviews for labeling.",
      tech: ["PyTorch", "Python"],
      tags: ["nlp", "ml", "pytorch"],
    },
  ],
  experience: [
    {
      company: "Acme Analytics",
      role: "ML Engineering Intern",
      highlights: ["Built an evaluation harness computing rolling precision/recall over prediction logs.", "Automated nightly retraining with Airflow."],
      tech: ["Python", "Airflow", "pandas"],
    },
  ],
  education: [{ institution: "IIIT Hyderabad", degree: "B.Tech", field: "CSE", year: "2025" }],
  tags: ["python", "ml", "pytorch", "pandas", "scikit-learn", "nlp", "data", "statistics", "sql"],
  yearsOfExperience: 1,
  parsedBy: "llm",
};

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);
const num = (name: string, d: number) => Number(arg(name) ?? d);

function contextFor(profileName: string, difficulty: Difficulty): GenerationContext {
  const profile = profileName === "ml" ? ML : profileName === "none" ? null : BACKEND;
  return {
    userId: `try-${profileName}`,
    profile,
    targetRole: profileName === "ml" ? "ML Engineer" : "Backend Engineer",
    experienceLevel: profileName === "ml" ? "new_grad" : "junior",
    focusTags: profile ? profile.tags.slice(0, 8) : ["backend", "algorithms"],
    difficulty,
    avoidTitles: [],
    preferredLanguage: "python",
  };
}

function pct(ok: number, n: number): string {
  return n ? `${ok}/${n} (${Math.round((100 * ok) / n)}%)` : "0/0";
}
function stat(ms: number[]): string {
  if (!ms.length) return "-";
  const s = [...ms].sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  return `mean ${(mean / 1000).toFixed(1)}s, median ${(s[s.length >> 1] / 1000).toFixed(1)}s, max ${(s[s.length - 1] / 1000).toFixed(1)}s`;
}

function printProblem(p: StoredCodingProblem) {
  console.log(`\n══════════ ${p.title} (d${p.difficulty}) ══════════`);
  console.log(`topics: ${p.topics.join(", ")} | tags: ${p.tags.join(", ")} | optimal ${p.optimal.time} / ${p.optimal.space} | limit ${p.timeLimitMs} ms`);
  console.log(`\n${p.statement}\n\nINPUT\n${p.inputFormat}\n\nOUTPUT\n${p.outputFormat}\n\nCONSTRAINTS\n${p.constraints.map((c) => `- ${c}`).join("\n")}`);
  p.examples.forEach((e, i) => console.log(`\nExample ${i + 1}\n${e.input}\n→ ${e.output}\n${e.explanation ?? ""}`));
  console.log(`\nAPPROACH: ${p.optimal.approach}`);
  console.log(`HINTS:\n${p.hints.map((h) => `- ${h}`).join("\n")}`);
  console.log(`FOLLOW-UPS:\n${p.followUps.map((h) => `- ${h}`).join("\n")}`);
  console.log(`TESTS: ${p.tests.length} — ${p.tests.map((t) => `${t.hidden ? "H" : "V"}:${t.input.length}B→${JSON.stringify(t.expected.slice(0, 24))}`).join("  ")}`);
  console.log(`SCALING sizes: ${p.scalingGenerator?.sizes.join(", ")}`);
  console.log(`\nSTARTER (python):\n${p.starterCode.python}\nSTARTER (java):\n${p.starterCode.java}`);
  console.log(`\nREFERENCE:\n${p.referencePython}`);
}

async function main() {
  const profileName = arg("profile") ?? "backend";
  const difficulty = num("difficulty", 3) as Difficulty;
  const nCoding = num("coding", 3);
  const nMcq = num("mcq", 4);
  const nConceptual = num("conceptual", 3);
  const ctx = contextFor(profileName, difficulty);
  const out: Record<string, unknown> = { profile: profileName, difficulty };

  // conceptual (fast) — run in parallel like the engine does
  const conceptual: { q: ConceptualQuestion | null; r: ConceptualReport }[] = await Promise.all(
    Array.from({ length: nConceptual }, async () => {
      const { question, report } = await generateConceptualDetailed(ctx);
      return { q: question, r: report };
    }),
  );
  for (const c of conceptual) {
    if (c.q) console.log(`  [conceptual] ${c.q.title}: ${c.q.prompt}\n     rubric: ${c.q.rubric.join(" | ")}`);
  }

  // MCQs over the categories the pool would pick
  const cats = mcqCategoriesFor(ctx);
  const mcq: McqReport[] = [];
  for (let i = 0; i < nMcq; i++) {
    const category: McqCategory = cats[i % cats.length];
    const { mcq: m, report } = await generateMcqDetailed({ ...ctx, category });
    mcq.push(report);
    if (m) {
      console.log(`  [mcq/${category}] ${m.title}\n     ${m.instance.prompt.replace(/\n/g, "\n     ")}`);
      m.instance.options.forEach((o, j) => console.log(`       ${j === m.instance.answerIndex ? "*" : " "} ${o}`));
    }
  }

  // coding (sequential, like the pool)
  const coding: { p: StoredCodingProblem | null; r: CodingReport }[] = [];
  const titles: string[] = [];
  for (let i = 0; i < nCoding; i++) {
    const d = (nCoding >= 3 ? [difficulty, Math.max(1, difficulty - 1), Math.min(5, difficulty + 1)][i % 3] : difficulty) as Difficulty;
    const { problem, report } = await generateCodingDetailed({ ...ctx, difficulty: d, avoidTitles: titles });
    coding.push({ p: problem, r: report });
    if (problem) titles.push(problem.title);
    if (report.rounds.length) console.log(`  rounds: ${JSON.stringify(report.rounds).slice(0, 1200)}`);
  }
  const firstOk = coding.find((c) => c.p)?.p;
  if (flag("show") && firstOk) printProblem(firstOk);
  if (flag("scaling")) {
    for (const { p } of coding) {
      if (!p) continue;
      const t = Date.now();
      const scaling = await prepareScaling(p);
      const prepMs = Date.now() - t;
      if (!scaling) {
        console.log(`  [scaling] ${p.title}: prepareScaling returned undefined (${prepMs} ms)`);
        continue;
      }
      const extras = [1, 2, 4, 8].map((f) => (f === 1 ? 1 : scaling.sizes[scaling.sizes.length - 1] * f)).filter((n) => {
        try {
          scaling.generate(n);
          return true;
        } catch {
          return false;
        }
      });
      const est = await estimateComplexity({ language: "python", code: p.referencePython, scaling });
      const again = Date.now();
      await prepareScaling(p);
      console.log(
        `  [scaling] ${p.title}: sizes ${scaling.sizes.join(",")} + extras/tiny ${extras.join(",")} | prepared in ${prepMs} ms (cached ${Date.now() - again} ms) | reference measured ${est.estimated} (slope ${est.slope?.toFixed(2)}) vs optimal ${p.optimal.time}`,
      );
    }
  }

  console.log("\n────────── summary ──────────");
  const okC = coding.filter((c) => c.r.ok);
  console.log(`coding     ${pct(okC.length, coding.length)} | ${stat(coding.map((c) => c.r.timings.totalMs))} | repaired-ok ${okC.filter((c) => c.r.repairs).length}, starter fixes ${okC.reduce((a, c) => a + c.r.starterFixes.length, 0)}`);
  for (const c of coding) {
    console.log(`  ${c.r.ok ? "OK  " : "FAIL"} d${c.r.difficulty} ${c.r.topic.padEnd(20)} ${(c.r.title ?? "-").padEnd(36)} ${(c.r.timings.totalMs / 1000).toFixed(1)}s${c.r.ok ? ` tests=${c.p?.tests.length} brute=${c.r.stats?.stressAgree} ref=${c.r.stats?.refMaxMs}ms@${c.r.stats?.refMaxN} slope=${c.r.stats?.slope?.toFixed(2) ?? "-"}` : ` ${c.r.reason?.slice(0, 200)}`}`);
  }
  console.log(`mcq        ${pct(mcq.filter((m) => m.ok).length, mcq.length)} | ${stat(mcq.map((m) => m.ms))}`);
  for (const m of mcq) console.log(`  ${m.ok ? "OK  " : "FAIL"} ${m.category.padEnd(12)} ${(m.title ?? "-").padEnd(44)} ${(m.ms / 1000).toFixed(1)}s ${m.ok ? m.checks.join(",") : m.reason}`);
  console.log(`conceptual ${pct(conceptual.filter((c) => c.r.ok).length, conceptual.length)} | ${stat(conceptual.map((c) => c.r.ms))}`);
  for (const c of conceptual) console.log(`  ${c.r.ok ? "OK  " : "FAIL"} ${(c.r.title ?? "-").padEnd(50)} ${(c.r.ms / 1000).toFixed(1)}s ${c.r.anchor ?? ""} ${c.r.reason ?? ""}`);
  Object.assign(out, { coding, mcq, conceptual: conceptual.map((c) => ({ ...c.r, question: c.q })) });

  if (flag("pool")) {
    console.log("\n────────── pool ──────────");
    const userId = newId("u_");
    db.insert(schema.users).values({ id: userId, email: `${userId}@example.com`, name: "Try User", passwordHash: "x", onboarded: true }).run();
    db.insert(schema.profiles)
      .values({
        userId,
        targetRole: ctx.targetRole,
        experienceLevel: ctx.experienceLevel,
        preferredLanguage: "python",
        resume: ctx.profile,
        focusAreas: ctx.focusTags.slice(0, 4),
      })
      .run();
    const kinds = (arg("pool-kinds")?.split(",") ?? ["conceptual", "mcq", "coding"]) as ("coding" | "mcq" | "conceptual")[];
    const summary = await warmPoolNow(userId, { kinds, difficulty });
    console.log(JSON.stringify(summary, null, 1));
    const interviewId = "iv_try";
    for (const kind of kinds) {
      const row = takeFromPool({ userId, kind, difficulty, preferTags: ctx.focusTags, interviewId });
      console.log(`take ${kind}: ${row ? `${row.title} (d${row.difficulty}, ${row.category ?? ""}) status=${row.status}` : "none"}`);
    }
    const rows = db.select().from(schema.generatedItems).where(eq(schema.generatedItems.userId, userId)).all();
    console.log(`pool rows: ${rows.map((r) => `${r.kind}:${r.status}:d${r.difficulty}`).join(" ")}`);
    out.pool = summary;
  }
  if (flag("reserve")) {
    console.log("\n────────── reserve ──────────");
    const userId = newId("u_");
    db.insert(schema.users).values({ id: userId, email: `${userId}@example.com`, name: "Try User", passwordHash: "x", onboarded: true }).run();
    db.insert(schema.profiles)
      .values({ userId, targetRole: ctx.targetRole, experienceLevel: ctx.experienceLevel, resume: ctx.profile, focusAreas: ctx.focusTags.slice(0, 4) })
      .run();
    const mkInterview = () => {
      const id = newId("iv_");
      db.insert(schema.interviews).values({ id, userId, mode: "oa", targetRole: ctx.targetRole, durationMin: 60, plan: ["mcq", "conceptual", "coding"] }).run();
      return id;
    };
    const X = mkInterview();
    const Y = mkInterview();
    const t0 = Date.now();
    const at = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
    const pre = pregenerateForInterview({
      userId,
      interviewId: X,
      slots: [
        { kind: "mcq", difficulty, category: "dbms" },
        { kind: "conceptual", difficulty },
        { kind: "coding", difficulty },
      ],
      onReady: (row, slot) => console.log(`  ${at()} onReady ${slot.kind}: ${row.title} (status ${row.status}, reserved for X: ${row.usedInInterviewId === X})`),
    });
    const base = { userId, difficulty, preferTags: ctx.focusTags };
    const yEarly = takeFromPool({ ...base, kind: "mcq", category: "dbms", interviewId: Y });
    const mcqX = await awaitPoolItem({ ...base, kind: "mcq", category: "dbms", interviewId: X, timeoutMs: 60_000 });
    console.log(`  ${at()} Y take mcq before anything landed: ${yEarly ? yEarly.title : "none"} | X awaitPoolItem mcq: ${mcqX ? `${mcqX.title} (${mcqX.status}, ${mcqX.usedInInterviewId === X ? "X" : "?"})` : "none"}`);
    const quick = await generateItem({ ctx: { ...ctx, userId }, kind: "conceptual", interviewId: X, timeoutMs: 500 });
    console.log(`  ${at()} generateItem conceptual with 500 ms budget: ${quick ? quick.title : "null (late result goes to the pool, reserved for X)"}`);
    const now = await generateItem({ ctx: { ...ctx, userId }, kind: "mcq", category: "networks", interviewId: X, timeoutMs: 30_000 });
    console.log(`  ${at()} generateItem mcq/networks with 30 s budget: ${now ? `${now.title} (${now.status})` : "null"}`);
    const rows = await pre;
    console.log(`  ${at()} pregenerate resolved with ${rows.length} rows`);
    await new Promise((r) => setTimeout(r, 8000));
    const yTry = takeFromPool({ ...base, kind: "conceptual", interviewId: Y });
    console.log(`  Y take conceptual while X active: ${yTry ? `${yTry.title} (reserved-for-X leak!)` : "none (correct: X's reservations are protected)"}`);
    db.update(schema.interviews).set({ status: "completed" }).where(eq(schema.interviews.id, X)).run();
    const yAfter = takeFromPool({ ...base, kind: "conceptual", interviewId: Y });
    console.log(`  Y take conceptual after X completed: ${yAfter ? yAfter.title : "none"}`);
    const coding = takeFromPool({ ...base, kind: "coding", interviewId: Y });
    console.log(`  Y take coding after X completed: ${coding ? coding.title : "none"}`);
    const all = db.select().from(schema.generatedItems).where(eq(schema.generatedItems.userId, userId)).all();
    console.log(`  rows: ${all.map((r) => `${r.kind}:${r.status}:${r.usedInInterviewId === X ? "X" : r.usedInInterviewId === Y ? "Y" : "-"}`).join(" ")}`);
  }
  const file = arg("out");
  if (file) fs.writeFileSync(file, JSON.stringify(out, null, 1));
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
