import "server-only";
import { parseCsv, type NotebookCell, type NotebookTask } from "@/lib/formats";
import type { Difficulty } from "@/lib/types";
import { gaussian, hashSeed, pick, randInt, seededRng, type Rng } from "./rng";

/*
 * Curated notebook tasks — the offline set. Every dataset is produced by a seeded generator (stable across
 * restarts), and every numeric answer is computed twice: here in TypeScript from the CSV text (what grading
 * uses, so no sandbox is needed at run time) and by the cell's Python reference program, which the scratchpad
 * verify script runs in the sandbox and compares. Nothing numeric is typed by hand.
 */

interface Table {
  columns: string[];
  rows: string[][];
}

function toCsv(columns: string[], rows: (string | number)[][]): string {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `${[columns, ...rows].map((r) => r.map(esc).join(",")).join("\n")}\n`;
}

function table(csv: string): Table {
  return parseCsv(csv);
}

function col(t: Table, name: string): string[] {
  const i = t.columns.indexOf(name);
  if (i < 0) throw new Error(`no column ${name}`);
  return t.rows.map((r) => r[i]);
}

function nums(t: Table, name: string): number[] {
  return col(t, name).map(Number);
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const fmt = (x: number, d: number) => x.toFixed(d);

function median(xs: number[]): number {
  const s = xs.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function pearson(x: number[], y: number[]): number {
  const mx = mean(x);
  const my = mean(y);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < x.length; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxy / Math.sqrt(sxx * syy);
}

/** Tolerance for an answer the prompt asks to round to `d` decimals. */
function tol(d: number): { abs: number; rel: number } {
  return { abs: 0.5 * 10 ** -d + 1e-9, rel: 1e-9 };
}

function compute(
  id: string,
  prompt: string,
  answer: number,
  decimals: number,
  referencePython: string,
  explanation: string,
  unit?: string,
): NotebookCell {
  return { id, kind: "compute", prompt, answer, decimals, tolerance: tol(decimals), referencePython, explanation, ...(unit ? { unit } : {}) };
}

const READ_CSV = `import csv, sys
rows = list(csv.DictReader(sys.stdin))`;

// ───────────────────────────── 1. churn ─────────────────────────────

function churnCsv(rng: Rng): string {
  const reasons = ["price", "switched provider", "missing features", "moved away", "support experience"];
  const rows: (string | number)[][] = [];
  for (let i = 1; i <= 120; i++) {
    const plan = pick(rng, ["basic", "pro", "team"] as const);
    const fee = { basic: 19, pro: 49, team: 99 }[plan];
    const tenure = randInt(rng, 1, 60);
    const tickets = Math.floor(rng() * rng() * 8);
    const lastLogin = Math.floor(rng() * rng() * 60);
    const logit = -1.4 + 0.35 * tickets + 0.06 * lastLogin - 0.045 * tenure + (plan === "basic" ? 0.5 : 0);
    const churned = rng() < 1 / (1 + Math.exp(-logit)) ? 1 : 0;
    rows.push([`C${String(1000 + i)}`, tenure, fee, plan, tickets, lastLogin, churned ? pick(rng, reasons) : "", churned]);
  }
  return toCsv(
    ["customer_id", "tenure_months", "monthly_fee", "plan", "support_tickets", "last_login_days", "cancellation_reason", "churned"],
    rows,
  );
}

function churnTask(): NotebookTask {
  const csv = churnCsv(seededRng(hashSeed("nb-churn")));
  const t = table(csv);
  const churned = nums(t, "churned");
  const tenure = nums(t, "tenure_months");
  const login = nums(t, "last_login_days");
  const rate = 100 * mean(churned);
  const tenureGap = mean(tenure.filter((_, i) => churned[i] === 1)) - mean(tenure.filter((_, i) => churned[i] === 0));
  const flagged = login.map((d, i) => (d > 20 ? i : -1)).filter((i) => i >= 0);
  const precision = flagged.filter((i) => churned[i] === 1).length / flagged.length;
  return {
    id: "nb-churn-signals",
    title: "Churn Signals",
    difficulty: 2,
    topics: ["classification", "leakage", "metrics"],
    intro:
      "You've joined the retention team of a subscription product. Before anyone trains a churn model, you're asked to look at last quarter's customers and sanity-check which signals are real.",
    dataset: {
      name: "churn.csv",
      csv,
      description:
        "One row per customer at the end of the quarter. `churned` is 1 if they cancelled; `cancellation_reason` is filled in by the cancellation form.",
    },
    cells: [
      compute(
        "rate",
        "What share of customers churned? Give a **percentage rounded to 1 decimal** (e.g. `23.4`).",
        rate,
        1,
        `${READ_CSV}\nprint(100 * sum(int(r["churned"]) for r in rows) / len(rows))`,
        `${fmt(rate, 1)}% of the ${t.rows.length} customers churned — the base rate every model has to beat.`,
        "%",
      ),
      compute(
        "tenure-gap",
        "What is the **average tenure of churned customers minus the average tenure of retained customers**, in months? Round to 2 decimals (a negative number means churned customers are newer).",
        tenureGap,
        2,
        `${READ_CSV}\nc = [int(r["tenure_months"]) for r in rows if r["churned"] == "1"]\nk = [int(r["tenure_months"]) for r in rows if r["churned"] == "0"]\nprint(sum(c) / len(c) - sum(k) / len(k))`,
        `Churned customers average ${fmt(tenureGap, 2)} months relative to retained ones: newer customers leave more often.`,
        "months",
      ),
      {
        id: "leak",
        kind: "choice",
        prompt: "You'll predict `churned` at the **start** of each month to decide whom to call. Which column must **not** be a feature?",
        options: ["tenure_months", "support_tickets", "cancellation_reason", "plan"],
        answerIndex: 2,
        explanation:
          "`cancellation_reason` is only filled in once a customer has already cancelled, so it is the label in disguise. A model using it looks perfect offline and is useless when you need a prediction.",
      },
      compute(
        "rule-precision",
        "A simple rule flags a customer as at risk when `last_login_days > 20`. What is its **precision** — the share of flagged customers who actually churned? Round to 3 decimals.",
        precision,
        3,
        `${READ_CSV}\nf = [r for r in rows if int(r["last_login_days"]) > 20]\nprint(sum(int(r["churned"]) for r in f) / len(f))`,
        `${flagged.length} customers are flagged and ${fmt(precision, 3)} of them churned — compare that with the base rate of ${fmt(rate / 100, 3)}.`,
      ),
      {
        id: "metric",
        kind: "choice",
        prompt:
          "The retention team can call only **15 customers a week**. Which measure best tells you whether a churn model helps them?",
        options: ["Accuracy on all customers", "Precision among the 15 highest-risk customers", "Mean squared error of the scores", "R² of the scores"],
        answerIndex: 1,
        explanation:
          "The team acts on a fixed-size shortlist, so what matters is how many of those 15 really were about to leave (precision at k). Accuracy is dominated by the many customers who stay.",
      },
      {
        id: "why-leak",
        kind: "short",
        prompt: "In two or three sentences: why would a model trained with `cancellation_reason` look great in testing but fail in production?",
        rubric: [
          { point: "It is only known after the customer cancels (information from the future)", keywords: ["after", "future", "already cancel", "only filled", "only known", "post"] },
          { point: "The model learns it as a shortcut, so offline scores are inflated", keywords: ["shortcut", "inflat", "perfect", "too good", "cheat", "memor", "100"] },
          { point: "At prediction time the column is empty for everyone, so predictions collapse", keywords: ["prediction time", "production", "empty", "missing", "not available", "unavailable", "blank"] },
        ],
        sampleAnswer:
          "The reason is filled in only after someone cancels, so it encodes the label itself. The model learns 'reason present = churn' and scores almost perfectly offline, but when we predict at the start of the month the field is empty for everyone, so the model has nothing useful to go on.",
        explanation: "This is target leakage: a feature that is only available after the outcome happens.",
      },
    ],
  };
}

// ───────────────────────────── 2. house prices ─────────────────────────────

function homesCsv(rng: Rng): string {
  const rows: (string | number)[][] = [];
  for (let i = 1; i <= 150; i++) {
    const sqft = randInt(rng, 550, 3200);
    const bedrooms = Math.min(6, Math.max(1, Math.round(sqft / 650 + gaussian(rng) * 0.6)));
    const age = randInt(rng, 0, 70);
    const distance = Math.round((0.5 + rng() * 24) * 10) / 10;
    const garage = rng() < 0.55 ? 1 : 0;
    let price = 60 + 0.19 * sqft - 1.1 * age - 3.2 * distance + 18 * garage + gaussian(rng) * 25;
    if (i % 31 === 0) price *= 2.2 + rng();
    rows.push([i, sqft, bedrooms, age, distance, garage, Math.max(45, Math.round(price * 10) / 10)]);
  }
  return toCsv(["home_id", "sqft", "bedrooms", "age_years", "distance_km", "has_garage", "price_k"], rows);
}

function homesTask(): NotebookTask {
  const csv = homesCsv(seededRng(hashSeed("nb-homes")));
  const t = table(csv);
  const price = nums(t, "price_k");
  const sqft = nums(t, "sqft");
  const med = median(price);
  const r = pearson(sqft, price);
  const mp = mean(price);
  const rmse = Math.sqrt(mean(price.map((p) => (p - mp) ** 2)));
  const ms = mean(sqft);
  const slope =
    sqft.reduce((a, x, i) => a + (x - ms) * (price[i] - mp), 0) / sqft.reduce((a, x) => a + (x - ms) ** 2, 0);
  return {
    id: "nb-house-prices",
    title: "Pricing Homes",
    difficulty: 3,
    topics: ["regression", "metrics", "exploration"],
    intro:
      "A property platform wants a first price estimate for new listings. Explore recent sales, build the simplest baselines, and choose how to measure error.",
    dataset: {
      name: "homes.csv",
      csv,
      description: "One row per sold home. `price_k` is the sale price in thousands; `distance_km` is the distance to the city centre.",
    },
    cells: [
      compute(
        "median",
        "What is the **median** sale price (`price_k`)? Round to 1 decimal.",
        med,
        1,
        `${READ_CSV}\nimport statistics\nprint(statistics.median(float(r["price_k"]) for r in rows))`,
        `The median is ${fmt(med, 1)}k, below the mean of ${fmt(mp, 1)}k — a few very expensive homes pull the mean up.`,
        "k",
      ),
      compute(
        "corr",
        "What is the **Pearson correlation** between `sqft` and `price_k`? Round to 3 decimals.",
        r,
        3,
        `${READ_CSV}\nx = [float(r["sqft"]) for r in rows]\ny = [float(r["price_k"]) for r in rows]\nmx, my = sum(x) / len(x), sum(y) / len(y)\nsxy = sum((a - mx) * (b - my) for a, b in zip(x, y))\nsxx = sum((a - mx) ** 2 for a in x)\nsyy = sum((b - my) ** 2 for b in y)\nprint(sxy / (sxx * syy) ** 0.5)`,
        `r = ${fmt(r, 3)}: size is a strong, but far from complete, explanation of price.`,
      ),
      compute(
        "baseline-rmse",
        "A baseline always predicts the **mean** price. What is its **RMSE** on this data, in thousands? Round to 1 decimal.",
        rmse,
        1,
        `${READ_CSV}\ny = [float(r["price_k"]) for r in rows]\nm = sum(y) / len(y)\nprint((sum((v - m) ** 2 for v in y) / len(y)) ** 0.5)`,
        `Predicting the mean misses by ${fmt(rmse, 1)}k on a typical (root-mean-square) home. Any real model has to beat this.`,
        "k",
      ),
      compute(
        "slope",
        "Fit a least-squares line `price_k = a + b · sqft`. What is **b** (thousands per extra square foot)? Round to 4 decimals.",
        slope,
        4,
        `${READ_CSV}\nx = [float(r["sqft"]) for r in rows]\ny = [float(r["price_k"]) for r in rows]\nmx, my = sum(x) / len(x), sum(y) / len(y)\nprint(sum((a - mx) * (b - my) for a, b in zip(x, y)) / sum((a - mx) ** 2 for a in x))`,
        `b ≈ ${fmt(slope, 4)}, i.e. about ${fmt(slope * 1000, 0)} per extra square foot on top of everything size correlates with.`,
      ),
      {
        id: "metric",
        kind: "choice",
        prompt:
          "A handful of luxury homes are priced far above the rest. You want an error measure that reflects the **typical** miss in thousands and isn't dominated by those few. Which one?",
        options: ["Mean absolute error (MAE)", "Root mean squared error (RMSE)", "R²", "Accuracy within ±5%"],
        answerIndex: 0,
        explanation: "Squaring makes RMSE dominated by the largest misses — exactly the outliers. MAE weights every home's error linearly and reads directly in thousands.",
      },
      {
        id: "model",
        kind: "choice",
        prompt: "What's the most sensible **first** model for 150 rows of tabular data like this?",
        options: ["A linear regression, then gradient-boosted trees", "A deep neural network with embeddings", "k-means clustering on all columns", "Logistic regression on price"],
        answerIndex: 0,
        explanation:
          "With little data and a handful of numeric features, a linear model is a strong, interpretable baseline; gradient-boosted trees are the usual next step. Clustering and logistic regression don't predict a continuous price.",
      },
      {
        id: "log",
        kind: "short",
        prompt: "Why might you model `log(price)` instead of `price`?",
        rubric: [
          { point: "Prices are right-skewed with a long tail of expensive homes", keywords: ["skew", "tail", "outlier", "expensive", "distribution"] },
          { point: "Errors become relative (percentages) rather than absolute", keywords: ["percent", "relative", "multiplicative", "ratio", "proportional", "%"] },
          { point: "It stabilises the variance (bigger homes vary more in price)", keywords: ["variance", "heterosced", "spread", "stabil", "vary more"] },
        ],
        sampleAnswer:
          "Prices are right-skewed, so a few expensive homes dominate a squared-error fit. On the log scale errors are relative — being 10% off counts the same for a cheap and an expensive home — and the spread of prices is more even across sizes.",
        explanation: "Log transforms turn multiplicative effects into additive ones and tame long right tails.",
      },
    ],
  };
}

// ───────────────────────────── 3. fraud threshold ─────────────────────────────

function fraudCsv(rng: Rng): string {
  const rows: (string | number)[][] = [];
  for (let i = 1; i <= 200; i++) {
    const fraud = rng() < 0.09 ? 1 : 0;
    const amount = fraud ? 20 + rng() * 900 : 5 + rng() ** 2 * 400;
    let score = fraud ? 0.3 + 0.68 * rng() ** 0.7 : 0.45 * rng() ** 2.2;
    if (!fraud && rng() < 0.06) score = 0.4 + 0.5 * rng();
    score = Math.min(0.999, Math.max(0.001, Math.round(score * 1000) / 1000));
    rows.push([`T${String(50_000 + i)}`, amount.toFixed(2), score.toFixed(3), fraud]);
  }
  return toCsv(["transaction_id", "amount", "score", "is_fraud"], rows);
}

function atThreshold(scores: number[], labels: number[], th: number) {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  scores.forEach((s, i) => {
    if (s >= th && labels[i] === 1) tp++;
    else if (s >= th) fp++;
    else if (labels[i] === 1) fn++;
  });
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  return { tp, fp, fn, precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0 };
}

function fraudTask(): NotebookTask {
  const csv = fraudCsv(seededRng(hashSeed("nb-fraud")));
  const t = table(csv);
  const score = nums(t, "score");
  const label = nums(t, "is_fraud");
  const half = atThreshold(score, label, 0.5);
  let best = 0.1;
  for (let i = 1; i <= 9; i++) if (atThreshold(score, label, i / 10).recall >= 0.8) best = i / 10;
  const frauds = label.filter((x) => x === 1).length;
  const PY = `${READ_CSV}\ns = [float(r["score"]) for r in rows]\ny = [int(r["is_fraud"]) for r in rows]\ndef counts(th):\n    tp = sum(1 for a, b in zip(s, y) if a >= th and b == 1)\n    fp = sum(1 for a, b in zip(s, y) if a >= th and b == 0)\n    fn = sum(1 for a, b in zip(s, y) if a < th and b == 1)\n    return tp, fp, fn`;
  return {
    id: "nb-fraud-threshold",
    title: "Fraud Alert Threshold",
    difficulty: 3,
    topics: ["classification", "precision and recall", "thresholds"],
    intro:
      "A payments team has a fraud model that scores every transaction between 0 and 1. Analysts review flagged transactions. Your job: measure the current threshold and suggest a better one.",
    dataset: {
      name: "scored_transactions.csv",
      csv,
      description: "One row per transaction from last week: the model's `score` and whether it turned out to be fraud (`is_fraud`).",
    },
    cells: [
      compute(
        "precision",
        "Transactions are flagged when `score ≥ 0.5`. What is the **precision** of that rule? Round to 3 decimals.",
        half.precision,
        3,
        `${PY}\ntp, fp, fn = counts(0.5)\nprint(tp / (tp + fp))`,
        `${half.tp} true frauds among ${half.tp + half.fp} flags: precision ${fmt(half.precision, 3)}.`,
      ),
      compute(
        "recall",
        "And its **recall** (share of all frauds that get flagged)? Round to 3 decimals.",
        half.recall,
        3,
        `${PY}\ntp, fp, fn = counts(0.5)\nprint(tp / (tp + fn))`,
        `${half.tp} of the ${frauds} frauds are caught: recall ${fmt(half.recall, 3)}.`,
      ),
      compute(
        "f1",
        "What is the **F1 score** at 0.5? Round to 3 decimals.",
        half.f1,
        3,
        `${PY}\ntp, fp, fn = counts(0.5)\np, r = tp / (tp + fp), tp / (tp + fn)\nprint(2 * p * r / (p + r))`,
        `F1 = 2PR / (P + R) = ${fmt(half.f1, 3)}.`,
      ),
      compute(
        "threshold",
        "Among the thresholds `0.1, 0.2, …, 0.9`, which is the **highest** one that still catches at least **80% of frauds** (recall ≥ 0.8)?",
        best,
        1,
        `${PY}\nbest = None\nfor i in range(1, 10):\n    tp, fp, fn = counts(i / 10)\n    if tp / (tp + fn) >= 0.8:\n        best = i / 10\nprint(best)`,
        `At ${fmt(best, 1)} recall is still ≥ 0.8; one step higher it drops below. Higher thresholds mean fewer alerts for the analysts.`,
      ),
      {
        id: "curve",
        kind: "choice",
        prompt: "Fraud is under 10% of transactions. Which view summarises the model's ranking quality most honestly here?",
        options: ["ROC curve and its AUC", "Precision–recall curve (average precision)", "Accuracy at each threshold", "A calibration plot"],
        answerIndex: 1,
        explanation:
          "With few positives, ROC AUC can look high while precision is poor, because the false-positive rate hides many false alarms behind a large number of negatives. The precision–recall curve shows the trade-off analysts actually feel.",
      },
      {
        id: "cost",
        kind: "short",
        prompt: "A missed fraud costs about $200; reviewing a false alarm costs about $5 of analyst time. How would you choose the threshold?",
        rubric: [
          { point: "Compute the expected cost at each threshold and pick the minimum", keywords: ["cost", "expected", "minim", "$", "dollar", "total"] },
          { point: "Misses are far more expensive, so lean towards a lower threshold / higher recall", keywords: ["lower", "recall", "miss", "false negative", "more expensive", "40"] },
          { point: "Check it on held-out data and keep monitoring as fraud patterns shift", keywords: ["validat", "held-out", "holdout", "test set", "monitor", "drift", "new data"] },
        ],
        sampleAnswer:
          "For each candidate threshold I'd count misses and false alarms on held-out data and compute 200·FN + 5·FP, then pick the cheapest. Because a miss costs 40 times more than a false alarm, that will usually be a fairly low threshold with high recall. I'd re-check it regularly since fraud patterns drift.",
        explanation: "Thresholds are a business decision: turn errors into costs and minimise the total.",
      },
    ],
  };
}

// ───────────────────────────── 4. A/B test ─────────────────────────────

function abCsv(rng: Rng): string {
  const rows: (string | number)[][] = [];
  for (let i = 1; i <= 200; i++) {
    const variant = rng() < 0.5 ? "A" : "B";
    const device = rng() < 0.6 ? "mobile" : "desktop";
    const p = (device === "mobile" ? 0.07 : 0.15) + (variant === "B" ? 0.06 : 0);
    rows.push([`U${String(9000 + i)}`, variant, device, rng() < p ? 1 : 0]);
  }
  return toCsv(["user_id", "variant", "device", "converted"], rows);
}

function abTask(): NotebookTask {
  const csv = abCsv(seededRng(hashSeed("nb-abtest")));
  const t = table(csv);
  const variant = col(t, "variant");
  const device = col(t, "device");
  const conv = nums(t, "converted");
  const idx = (pred: (i: number) => boolean) => conv.map((_, i) => i).filter(pred);
  const a = idx((i) => variant[i] === "A");
  const b = idx((i) => variant[i] === "B");
  const rate = (ix: number[]) => ix.reduce((s, i) => s + conv[i], 0) / ix.length;
  const pa = rate(a);
  const pb = rate(b);
  const lift = 100 * (pb - pa);
  const pool = (a.reduce((s, i) => s + conv[i], 0) + b.reduce((s, i) => s + conv[i], 0)) / (a.length + b.length);
  const z = (pb - pa) / Math.sqrt(pool * (1 - pool) * (1 / a.length + 1 / b.length));
  const mobileB = 100 * rate(idx((i) => variant[i] === "B" && device[i] === "mobile"));
  const significant = Math.abs(z) >= 1.96;
  const PY = `${READ_CSV}\ndef rate(sel):\n    sel = list(sel)\n    return sum(int(r["converted"]) for r in sel) / len(sel)\nA = [r for r in rows if r["variant"] == "A"]\nB = [r for r in rows if r["variant"] == "B"]`;
  return {
    id: "nb-checkout-ab-test",
    title: "Checkout A/B Test",
    difficulty: 2,
    topics: ["experiments", "statistics"],
    intro:
      "The growth team tested a one-page checkout (**B**) against the current flow (**A**). Users were assigned at random. Decide what the data actually supports.",
    dataset: {
      name: "ab_test.csv",
      csv,
      description: "One row per user in the test: their variant, device, and whether they completed a purchase (`converted`).",
    },
    cells: [
      compute(
        "lift",
        "What is the conversion rate of B **minus** that of A, in **percentage points**? Round to 2 decimals.",
        lift,
        2,
        `${PY}\nprint(100 * (rate(B) - rate(A)))`,
        `A converts at ${fmt(100 * pa, 2)}% (n = ${a.length}), B at ${fmt(100 * pb, 2)}% (n = ${b.length}): a difference of ${fmt(lift, 2)} points.`,
        "pp",
      ),
      compute(
        "z",
        "Compute the two-proportion **z statistic** for B vs A using the pooled rate: `z = (pB − pA) / √(p(1−p)(1/nA + 1/nB))`. Round to 3 decimals.",
        z,
        3,
        `${PY}\npa, pb = rate(A), rate(B)\np = (sum(int(r["converted"]) for r in A) + sum(int(r["converted"]) for r in B)) / (len(A) + len(B))\nprint((pb - pa) / (p * (1 - p) * (1 / len(A) + 1 / len(B))) ** 0.5)`,
        `Pooled rate ${fmt(100 * pool, 2)}%, z = ${fmt(z, 3)}.`,
      ),
      {
        id: "significant",
        kind: "choice",
        prompt: "Using your z, is the difference significant at the **5% level** (two-sided)?",
        options: ["Yes — |z| is at least 1.96", "No — |z| is below 1.96", "It can't be judged without more variants", "Only if the test ran for two full weeks"],
        answerIndex: significant ? 0 : 1,
        explanation: significant
          ? `|z| = ${fmt(Math.abs(z), 2)} ≥ 1.96, so p < 0.05. Still check the effect size is worth shipping.`
          : `|z| = ${fmt(Math.abs(z), 2)} < 1.96, so p > 0.05: with ${a.length + b.length} users this difference could be noise. It needs more traffic before anyone ships it.`,
      },
      compute(
        "mobile-b",
        "What is B's conversion rate on **mobile** only? Give a percentage rounded to 1 decimal.",
        mobileB,
        1,
        `${PY}\nprint(100 * rate(r for r in B if r["device"] == "mobile"))`,
        `B converts at ${fmt(mobileB, 1)}% on mobile — segment rates are noisier because each segment is smaller.`,
        "%",
      ),
      {
        id: "peeking",
        kind: "choice",
        prompt: "The PM checked the dashboard every day and planned to stop the test the first day B looked significant. What's wrong with that?",
        options: [
          "Repeatedly peeking inflates the false-positive rate",
          "Nothing — stopping early saves traffic",
          "It makes the sample too large",
          "It only lowers power for variant A",
        ],
        answerIndex: 0,
        explanation:
          "Each look is another chance for noise to cross the line, so the real false-positive rate ends up far above 5%. Fix the sample size up front or use a sequential test designed for peeking.",
      },
      {
        id: "segments",
        kind: "short",
        prompt: "Mobile users convert much less than desktop users. Why does it matter whether each variant got a similar device mix, and how would you check?",
        rubric: [
          { point: "An uneven device mix would confound the comparison (Simpson's paradox)", keywords: ["confound", "simpson", "mix", "imbalance", "bias", "skew"] },
          { point: "Compare the device split per variant / look at results per segment", keywords: ["split", "per device", "segment", "stratif", "share", "each device", "breakdown"] },
          { point: "Random assignment should balance it — check it did (sample ratio / balance check)", keywords: ["random", "sample ratio", "srm", "balance", "assignment"] },
        ],
        sampleAnswer:
          "If B happened to get more desktop users, it would convert better even with no real effect — the device mix would confound the result (Simpson's paradox). I'd compare the share of mobile users in A and B and look at the lift within each device; randomisation should balance them, but it's worth checking it did.",
        explanation: "Always check that randomisation actually balanced the variants on things that strongly drive the outcome.",
      },
    ],
  };
}

// ───────────────────────────── registry ─────────────────────────────

const BUILDERS: Record<string, () => NotebookTask> = {
  "nb-churn-signals": churnTask,
  "nb-checkout-ab-test": abTask,
  "nb-house-prices": homesTask,
  "nb-fraud-threshold": fraudTask,
};

export const NOTEBOOK_BANK_META: { id: string; title: string; difficulty: Difficulty; topics: string[]; cellCount: number }[] = [
  { id: "nb-churn-signals", title: "Churn Signals", difficulty: 2, topics: ["classification", "leakage", "metrics"], cellCount: 6 },
  { id: "nb-checkout-ab-test", title: "Checkout A/B Test", difficulty: 2, topics: ["experiments", "statistics"], cellCount: 6 },
  { id: "nb-house-prices", title: "Pricing Homes", difficulty: 3, topics: ["regression", "metrics", "exploration"], cellCount: 7 },
  { id: "nb-fraud-threshold", title: "Fraud Alert Threshold", difficulty: 3, topics: ["classification", "precision and recall", "thresholds"], cellCount: 6 },
];

const cache = new Map<string, NotebookTask>();

export function curatedNotebookTask(id: string): NotebookTask | null {
  const hit = cache.get(id);
  if (hit) return hit;
  const build = BUILDERS[id];
  if (!build) return null;
  const task = { ...build(), source: "curated" as const };
  cache.set(id, task);
  return task;
}

