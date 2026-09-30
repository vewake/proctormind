import type { McqQuestion } from "@/lib/types";
import { gcd, lcm, pick, randInt } from "../rng";
import { buildMcq, factorial, fmtInt, fmtNum, fraction, generatedMcq, nCr, numericDistractors, plural, rupees, staticMcq } from "./_kit";

const Q = { category: "quantitative" as const };

function pctChange(x: number): string {
  if (x === 0) return "No net change";
  return `${fmtNum(Math.abs(x))}% ${x > 0 ? "increase" : "decrease"}`;
}

function profitLoss(x: number): string {
  if (x === 0) return "No profit, no loss";
  return `${fmtNum(Math.abs(x))}% ${x > 0 ? "profit" : "loss"}`;
}

// pairs (a, b), a < b, where ab/(a+b) is an integer (work together) / ab/(b-a) is an integer (fill with leak)
const WORK_PAIRS: [number, number][] = [];
const LEAK_PAIRS: [number, number][] = [];
for (let a = 3; a <= 40; a++)
  for (let b = a + 1; b <= 60; b++) {
    if ((a * b) % (a + b) === 0) WORK_PAIRS.push([a, b]);
    if ((a * b) % (b - a) === 0 && (a * b) / (b - a) <= 60) LEAK_PAIRS.push([a, b]);
  }

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const WORDS: { w: string; count: number; note: string }[] = [
  { w: "BANANA", count: 60, note: "6!/(3!·2!) — A three times, N twice" },
  { w: "LEVEL", count: 30, note: "5!/(2!·2!) — L twice, E twice" },
  { w: "APPLE", count: 60, note: "5!/2! — P twice" },
  { w: "SUCCESS", count: 420, note: "7!/(3!·2!) — S three times, C twice" },
  { w: "LETTER", count: 180, note: "6!/(2!·2!) — E twice, T twice" },
  { w: "BALLOON", count: 1260, note: "7!/(2!·2!) — L twice, O twice" },
  { w: "ENGINEER", count: 3360, note: "8!/(3!·2!) — E three times, N twice" },
  { w: "STATISTICS", count: 50400, note: "10!/(3!·3!·2!) — S and T three times each, I twice" },
  { w: "COMMITTEE", count: 45360, note: "9!/(2!·2!·2!) — M, T and E twice each" },
  { w: "DEADLINE", count: 10080, note: "8!/(2!·2!) — D twice, E twice" },
];

export const quantitativeMcqs: McqQuestion[] = [
  generatedMcq({
    ...Q,
    id: "mcq-quant-successive-percent",
    title: "Successive percentage change",
    difficulty: 2,
    topics: ["percentages"],
    tags: ["quantitative", "math"],
    generate: (rng) => {
      const a = pick(rng, [10, 20, 30, 40, 50]);
      const b = pick(rng, [10, 20, 30, 40, 50]);
      const net = a - b - (a * b) / 100;
      const item = pick(rng, ["a laptop", "a smartphone", "a monthly cloud bill", "a train ticket", "a gym membership"]);
      return buildMcq(
        rng,
        `The price of ${item} is increased by ${a}% and the new price is then reduced by ${b}%. What is the net change in the price?`,
        pctChange(net),
        [pctChange(a - b), pctChange(a - b + (a * b) / 100), pctChange(-net), pctChange(net + 5), pctChange(net - 5)],
        `Successive changes multiply: (1 + ${a}/100) × (1 − ${b}/100) = ${fmtNum((100 + a) * (100 - b) / 10000, 4)}. Equivalently, net = a − b − ab/100 = ${a} − ${b} − ${(a * b) / 100} = ${net}%, i.e. ${pctChange(net).toLowerCase()}.`,
      );
    },
  }),
  generatedMcq({
    ...Q,
    id: "mcq-quant-markup-discount",
    title: "Markup then discount",
    difficulty: 2,
    topics: ["profit-and-loss", "percentages"],
    tags: ["quantitative", "math"],
    generate: (rng) => {
      const m = pick(rng, [20, 25, 30, 40, 50, 60]);
      const d = pick(rng, [10, 15, 20, 25, 30]);
      const cost = randInt(rng, 4, 40) * 100;
      const pct = ((100 + m) * (100 - d)) / 100 - 100;
      const sp = (cost * (100 + m) * (100 - d)) / 10000;
      return buildMcq(
        rng,
        `A shopkeeper buys a product for ${rupees(cost)}, marks it ${m}% above the cost price and then offers a ${d}% discount on the marked price. What is the profit or loss percentage?`,
        profitLoss(pct),
        [profitLoss(m - d), profitLoss(pct + 2.5), profitLoss(-pct), profitLoss(m - d - 5), profitLoss(pct - 2)],
        `Marked price = ${fmtNum(cost * (1 + m / 100))}; selling price = marked × ${(100 - d) / 100} = ${fmtNum(sp)}. (1 + ${m}/100)(1 − ${d}/100) = ${fmtNum(((100 + m) * (100 - d)) / 10000, 4)}, so the result is ${profitLoss(pct).toLowerCase()} — not simply ${m} − ${d}.`,
      );
    },
  }),
  generatedMcq({
    ...Q,
    id: "mcq-quant-simple-interest",
    title: "Simple interest",
    difficulty: 1,
    topics: ["simple-interest"],
    tags: ["quantitative", "math"],
    generate: (rng) => {
      const p = randInt(rng, 4, 40) * 500;
      const r = pick(rng, [4, 5, 6, 8, 10, 12]);
      const t = pick(rng, [2, 3, 4, 5]);
      const si = (p * r * t) / 100;
      return buildMcq(
        rng,
        `What is the simple interest on ${rupees(p)} at ${r}% per annum for ${t} years?`,
        rupees(si),
        numericDistractors(si, [p + si, (p * r * (t + 1)) / 100, (p * r) / 100, (p * (r + 1) * t) / 100]).map(rupees),
        `SI = P × R × T / 100 = ${fmtInt(p)} × ${r} × ${t} / 100 = ${rupees(si)}.`,
      );
    },
  }),
  generatedMcq({
    ...Q,
    id: "mcq-quant-compound-interest",
    title: "Compound interest",
    difficulty: 3,
    topics: ["compound-interest"],
    tags: ["quantitative", "math"],
    generate: (rng) => {
      const [r, t] = pick(rng, [
        [10, 2],
        [20, 2],
        [10, 3],
        [20, 3],
        [5, 2],
      ] as [number, number][]);
      const p = randInt(rng, 1, 20) * 2000;
      const amount = (p * (100 + r) ** t) / 100 ** t;
      const ci = amount - p;
      const si = (p * r * t) / 100;
      return buildMcq(
        rng,
        `Find the compound interest on ${rupees(p)} at ${r}% per annum for ${t} years, compounded annually.`,
        rupees(ci),
        numericDistractors(ci, [si, amount, ci + (p * r) / 100, ci - (p * r * r) / 10000]).map(rupees),
        `Amount = P(1 + R/100)^T = ${fmtInt(p)} × ${(100 + r) / 100}^${t} = ${fmtNum(amount)}. CI = amount − P = ${rupees(ci)} (simple interest would be only ${rupees(si)}).`,
      );
    },
  }),
  generatedMcq({
    ...Q,
    id: "mcq-quant-ci-si-difference",
    title: "CI minus SI",
    difficulty: 3,
    topics: ["compound-interest", "simple-interest"],
    tags: ["quantitative", "math"],
    generate: (rng) => {
      const r = pick(rng, [4, 5, 8, 10, 12, 15, 20]);
      const unit = 10000 / gcd(r * r, 10000);
      const p = unit * randInt(rng, 1, Math.max(1, Math.floor(40000 / unit)));
      const diff = (p * r * r) / 10000;
      return buildMcq(
        rng,
        `The difference between the compound interest (compounded annually) and the simple interest on a sum of ${rupees(p)} for 2 years at ${r}% per annum is:`,
        rupees(diff),
        numericDistractors(diff, [diff * 2, (p * r) / 100, diff / 2, diff + (p * r) / 1000]).filter(Number.isInteger).map(rupees),
        `For 2 years, CI − SI = P × (R/100)² = ${fmtInt(p)} × (${r}/100)² = ${rupees(diff)}: the extra is the interest earned in year 2 on year 1's interest.`,
      );
    },
  }),
  generatedMcq({
    ...Q,
    id: "mcq-quant-time-work",
    title: "Working together",
    difficulty: 2,
    topics: ["time-and-work"],
    tags: ["quantitative", "math"],
    generate: (rng) => {
      const [a, b] = pick(rng, WORK_PAIRS);
      const together = (a * b) / (a + b);
      const who = pick(rng, [
        ["Asha", "Ben"],
        ["A developer", "a tester"],
        ["Ravi", "Meera"],
        ["Pipe-cleaning crew A", "crew B"],
      ]);
      return buildMcq(
        rng,
        `${who[0]} can finish a task in ${a} days and ${who[1]} can finish it in ${b} days. Working together at the same rates, in how many days will they finish it?`,
        plural(together, "day"),
        numericDistractors(together, [(a + b) / 2, b - a, Math.round((a + b) / 4), together + 2, together - 1]).filter(Number.isInteger).map((v) => plural(v, "day")),
        `Rates add: 1/${a} + 1/${b} = ${a + b}/${a * b} of the task per day, so together they need ${a * b}/${a + b} = ${together} days.`,
      );
    },
  }),
  generatedMcq({
    ...Q,
    id: "mcq-quant-pipe-leak",
    title: "Tank with a leak",
    difficulty: 3,
    topics: ["pipes-and-cisterns", "time-and-work"],
    tags: ["quantitative", "math"],
    generate: (rng) => {
      const [a, b] = pick(rng, LEAK_PAIRS);
      const net = (a * b) / (b - a);
      return buildMcq(
        rng,
        `A pipe can fill a tank in ${a} hours. Because of a leak at the bottom, the tank takes longer to fill. The leak alone would empty a full tank in ${b} hours. How long does it take to fill the tank with the leak?`,
        plural(net, "hour"),
        numericDistractors(net, [b - a, (a * b) / (a + b), a + b, net + a]).filter(Number.isInteger).map((v) => plural(v, "hour")),
        `Net rate = 1/${a} − 1/${b} = ${b - a}/${a * b} per hour, so the time is ${a * b}/${b - a} = ${net} hours.`,
      );
    },
  }),
  generatedMcq({
    ...Q,
    id: "mcq-quant-train-platform",
    title: "Train crossing a platform",
    difficulty: 2,
    topics: ["speed-distance-time", "trains"],
    tags: ["quantitative", "math"],
    generate: (rng) => {
      const ms = pick(rng, [10, 15, 20, 25, 30]);
      const kmh = (ms * 18) / 5;
      const tsec = randInt(rng, 12, 40);
      const total = ms * tsec;
      const len = Math.round(randInt(rng, Math.floor(total * 0.3), Math.floor(total * 0.7)) / 10) * 10;
      const plat = total - len;
      return buildMcq(
        rng,
        `A train ${len} m long runs at ${kmh} km/h. How many seconds does it take to completely cross a platform ${plat} m long?`,
        `${tsec} seconds`,
        numericDistractors(tsec, [Math.round(len / ms), Math.round(plat / ms), Math.round(total / kmh), tsec + 4]).map((v) => `${v} seconds`),
        `The train must cover its own length plus the platform: ${len} + ${plat} = ${total} m. Speed = ${kmh} × 5/18 = ${ms} m/s, so time = ${total}/${ms} = ${tsec} s.`,
      );
    },
  }),
  generatedMcq({
    ...Q,
    id: "mcq-quant-trains-opposite",
    title: "Two trains crossing",
    difficulty: 3,
    topics: ["speed-distance-time", "trains", "relative-speed"],
    tags: ["quantitative", "math"],
    generate: (rng) => {
      const rel = pick(rng, [15, 20, 25, 30, 35, 40]); // m/s
      const relKmh = (rel * 18) / 5;
      const v1 = randInt(rng, Math.ceil(relKmh * 0.3), Math.floor(relKmh * 0.6));
      const v2 = relKmh - v1;
      const t = randInt(rng, 6, 18);
      const total = rel * t;
      const l1 = Math.round((total * randInt(rng, 35, 65)) / 1000) * 10;
      const l2 = total - l1;
      const sameDir = Math.abs(v1 - v2) * (5 / 18);
      return buildMcq(
        rng,
        `Two trains of lengths ${l1} m and ${l2} m run on parallel tracks in opposite directions at ${v1} km/h and ${v2} km/h. How long do they take to cross each other completely?`,
        `${t} seconds`,
        numericDistractors(t, [sameDir > 0 ? Math.round(total / sameDir) : 0, 2 * t, Math.round(l1 / rel), t + 3]).map((v) => `${v} seconds`),
        `In opposite directions speeds add: ${v1} + ${v2} = ${relKmh} km/h = ${rel} m/s. Distance = sum of lengths = ${total} m, so time = ${total}/${rel} = ${t} s.`,
      );
    },
  }),
  generatedMcq({
    ...Q,
    id: "mcq-quant-alligation",
    title: "Mixture ratio (alligation)",
    difficulty: 3,
    topics: ["ratios-and-mixtures", "alligation"],
    tags: ["quantitative", "math"],
    generate: (rng) => {
      const c1 = randInt(rng, 4, 12) * 5;
      const c2 = c1 + randInt(rng, 3, 10) * 5;
      const cm = randInt(rng, c1 + 1, c2 - 1);
      const g = gcd(c2 - cm, cm - c1);
      const p = (c2 - cm) / g;
      const q = (cm - c1) / g;
      const ratio = (a: number, b: number) => {
        const h = gcd(a, b);
        return `${a / h} : ${b / h}`;
      };
      return buildMcq(
        rng,
        `In what ratio must rice costing Rs. ${c1}/kg be mixed with rice costing Rs. ${c2}/kg so that the mixture costs Rs. ${cm}/kg?`,
        ratio(p, q),
        [ratio(q, p), ratio(cm - c1 + 1, c2 - cm), ratio(c1, c2), ratio(p + q, q), ratio(p, p + q)],
        `Alligation: (cheaper : dearer) = (${c2} − ${cm}) : (${cm} − ${c1}) = ${c2 - cm} : ${cm - c1}${g > 1 ? ` = ${p} : ${q}` : ""}.`,
      );
    },
  }),
  generatedMcq({
    ...Q,
    id: "mcq-quant-average-new-member",
    title: "Average with a new member",
    difficulty: 2,
    topics: ["averages"],
    tags: ["quantitative", "math", "statistics"],
    generate: (rng) => {
      let n = 0;
      let avg = 0;
      let d = 0;
      let x = 0;
      do {
        n = randInt(rng, 9, 39);
        avg = randInt(rng, 10, 16);
        d = pick(rng, [0.5, 1, 1.5, 2]);
        x = avg + (n + 1) * d;
      } while (!Number.isInteger(x) || x < 26 || x > 60);
      const yrs = (v: number) => `${fmtNum(v)} year${v === 1 ? "" : "s"}`;
      return buildMcq(
        rng,
        `The average age of ${n} students in a class is ${avg} years. When the teacher's age is included, the average increases by ${yrs(d)}. What is the teacher's age?`,
        `${x} years`,
        numericDistractors(x, [avg + d, avg + n * d, x + 1, avg + (n + 1) * d * 2].filter(Number.isInteger)).map((v) => `${v} years`),
        `Total before = ${n} × ${avg} = ${n * avg}. Total after = ${n + 1} × ${fmtNum(avg + d)} = ${fmtNum((n + 1) * (avg + d))}. Teacher = ${fmtNum((n + 1) * (avg + d))} − ${n * avg} = ${x} (shortcut: ${avg} + ${n + 1} × ${fmtNum(d)}).`,
      );
    },
  }),
  generatedMcq({
    ...Q,
    id: "mcq-quant-ages-ratio",
    title: "Ages in a ratio",
    difficulty: 3,
    topics: ["ages", "ratios-and-mixtures"],
    tags: ["quantitative", "math"],
    generate: (rng) => {
      let p = 0;
      let q = 0;
      do {
        p = randInt(rng, 2, 6);
        q = randInt(rng, p + 1, 9);
      } while (gcd(p, q) !== 1);
      const k = randInt(rng, 2, Math.floor(70 / q));
      const x = randInt(rng, 2, 12);
      const a = p * k;
      const b = q * k;
      const g = gcd(a + x, b + x);
      return buildMcq(
        rng,
        `The present ages of Priya and her uncle are in the ratio ${p} : ${q}. After ${x} years, the ratio will be ${(a + x) / g} : ${(b + x) / g}. What is Priya's present age?`,
        `${a} years`,
        numericDistractors(a, [b, a + x, a - x, (a + x) / g], 1).map((v) => `${v} years`),
        `Let the ages be ${p}k and ${q}k. Then (${p}k + ${x}) / (${q}k + ${x}) = ${(a + x) / g}/${(b + x) / g}, which gives k = ${k}. Priya is ${p} × ${k} = ${a}.`,
      );
    },
  }),
  generatedMcq({
    ...Q,
    id: "mcq-quant-probability-draw",
    title: "Drawing two balls",
    difficulty: 3,
    topics: ["probability"],
    tags: ["quantitative", "probability", "math"],
    generate: (rng) => {
      const r = randInt(rng, 2, 8);
      const b = randInt(rng, 2, 8);
      const n = r + b;
      const kind = randInt(rng, 0, 2);
      const total = nCr(n, 2);
      const fav = kind === 0 ? nCr(r, 2) : kind === 1 ? nCr(b, 2) : r * b;
      const what = kind === 0 ? "both are red" : kind === 1 ? "both are blue" : "one is red and one is blue";
      const withRepl = kind === 0 ? fraction(r * r, n * n) : kind === 1 ? fraction(b * b, n * n) : fraction(2 * r * b, n * n);
      return buildMcq(
        rng,
        `A bag contains ${r} red and ${b} blue balls. Two balls are drawn at random without replacement. What is the probability that ${what}?`,
        fraction(fav, total),
        [withRepl, fraction(fav, n * n), fraction(fav + 1, total), fraction(fav, 2 * total), fraction(Math.max(1, fav - 1), total)],
        `There are C(${n}, 2) = ${total} equally likely pairs; favourable pairs = ${kind === 0 ? `C(${r}, 2)` : kind === 1 ? `C(${b}, 2)` : `${r} × ${b}`} = ${fav}. Probability = ${fav}/${total} = ${fraction(fav, total)}.`,
      );
    },
  }),
  generatedMcq({
    ...Q,
    id: "mcq-quant-at-least-one",
    title: "Probability of at least one",
    difficulty: 4,
    topics: ["probability"],
    tags: ["quantitative", "probability", "math", "statistics"],
    generate: (rng) => {
      const k = pick(rng, [3, 4, 5, 6, 10]);
      const n = randInt(rng, 2, 4);
      const what = pick(rng, ["a nightly batch job fails", "a flaky integration test fails", "a delivery arrives late"]);
      const all = k ** n;
      const none = (k - 1) ** n;
      return buildMcq(
        rng,
        `On any given day, ${what} with probability 1/${k}, independently of other days. What is the probability that it happens on at least one of the next ${n} days?`,
        fraction(all - none, all),
        [fraction(n, k), fraction(none, all), fraction(1, all), fraction(n * (k - 1) ** (n - 1), all)],
        `Use the complement: P(never) = (${k - 1}/${k})^${n} = ${none}/${all}, so P(at least once) = 1 − ${none}/${all} = ${fraction(all - none, all)}. Adding ${n} × 1/${k} over-counts days where it happens more than once.`,
      );
    },
  }),
  generatedMcq({
    ...Q,
    id: "mcq-quant-committee",
    title: "Selecting a committee",
    difficulty: 3,
    topics: ["permutations-and-combinations"],
    tags: ["quantitative", "math"],
    generate: (rng) => {
      const men = randInt(rng, 4, 8);
      const women = randInt(rng, 3, 6);
      const k = randInt(rng, 3, 5);
      const j = randInt(rng, 1, Math.min(women, k - 1));
      const ans = nCr(women, j) * nCr(men, k - j);
      return buildMcq(
        rng,
        `A project team of ${k} engineers is to be chosen from ${men} men and ${women} women. In how many ways can it be chosen if it must contain exactly ${j} ${j > 1 ? "women" : "woman"}?`,
        fmtInt(ans),
        [nCr(men + women, k), nCr(women, j) + nCr(men, k - j), nCr(women, j) * nCr(men, k - j) * factorial(j), nCr(women, j + 1) * nCr(men, k - j - 1), ans + nCr(men, k)]
          .filter((v) => v > 0)
          .map(fmtInt),
        `Choose the women and the men independently and multiply: C(${women}, ${j}) × C(${men}, ${k - j}) = ${nCr(women, j)} × ${nCr(men, k - j)} = ${fmtInt(ans)}.`,
      );
    },
  }),
  generatedMcq({
    ...Q,
    id: "mcq-quant-word-arrangements",
    title: "Arrangements with repeated letters",
    difficulty: 2,
    topics: ["permutations-and-combinations"],
    tags: ["quantitative", "math"],
    generate: (rng) => {
      const w = pick(rng, WORDS);
      const n = w.w.length;
      return buildMcq(
        rng,
        `How many distinct arrangements can be made of all the letters of the word ${w.w}?`,
        fmtInt(w.count),
        [factorial(n), w.count * 2, w.count / 2, factorial(n - 1), w.count * 3].filter(Number.isInteger).map(fmtInt),
        `With repeated letters, divide n! by the factorial of each repeat count: ${w.note} = ${fmtInt(w.count)}.`,
      );
    },
  }),
  generatedMcq({
    ...Q,
    id: "mcq-quant-lcm-bells",
    title: "Bells tolling together",
    difficulty: 2,
    topics: ["number-system", "lcm-hcf"],
    tags: ["quantitative", "math"],
    generate: (rng) => {
      const pool = [4, 6, 8, 9, 10, 12, 14, 15, 16, 18, 20, 24, 25, 30];
      let a = 0;
      let b = 0;
      let c = 0;
      do {
        a = pick(rng, pool);
        b = pick(rng, pool);
        c = pick(rng, pool);
      } while (new Set([a, b, c]).size < 3 || lcm(lcm(a, b), c) > 1800);
      const l = lcm(lcm(a, b), c);
      return buildMcq(
        rng,
        `Three alarms beep every ${a}, ${b} and ${c} seconds respectively. They beep together at 9:00:00. After how many seconds will they next beep together?`,
        `${l} seconds`,
        numericDistractors(l, [a * b * c, a + b + c, l * 2, lcm(a, b), gcd(gcd(a, b), c) * 60]).map((v) => `${v} seconds`),
        `They coincide at common multiples of ${a}, ${b} and ${c}; the first is LCM(${a}, ${b}, ${c}) = ${l} seconds.`,
      );
    },
  }),
  generatedMcq({
    ...Q,
    id: "mcq-quant-unit-digit",
    title: "Unit digit of a power",
    difficulty: 3,
    topics: ["number-system", "cyclicity"],
    tags: ["quantitative", "math"],
    generate: (rng) => {
      let base = 0;
      do base = randInt(rng, 12, 99);
      while ([0, 1, 5, 6].includes(base % 10));
      const exp = randInt(rng, 21, 999);
      let d = 1;
      for (let i = 0; i < exp; i++) d = (d * base) % 10;
      const last = base % 10;
      const cycle: number[] = [];
      for (let x = last; !cycle.includes(x); x = (x * last) % 10) cycle.push(x);
      const others = [...cycle.filter((x) => x !== d), last, (d + 2) % 10, (d + 5) % 10, 1, 9, 7, 3];
      return buildMcq(
        rng,
        `What is the unit (last) digit of ${base}^${exp}?`,
        String(d),
        others.map(String),
        `Only the last digit ${last} matters. Its powers cycle through ${cycle.join(", ")} (length ${cycle.length}). ${exp} mod ${cycle.length} = ${exp % cycle.length}${exp % cycle.length === 0 ? " (a remainder of 0 means the last digit of the cycle)" : ""}, so the unit digit is ${d}.`,
      );
    },
  }),
  generatedMcq({
    ...Q,
    id: "mcq-quant-clock-angle",
    title: "Angle between clock hands",
    difficulty: 3,
    topics: ["clocks"],
    tags: ["quantitative", "math"],
    generate: (rng) => {
      const h = randInt(rng, 1, 12);
      const m = randInt(rng, 1, 29) * 2;
      const raw = Math.abs(30 * (h % 12) - 5.5 * m);
      const angle = Math.min(raw, 360 - raw);
      const naive = Math.abs(30 * (h % 12) - 6 * m);
      const deg = (v: number) => `${fmtNum(v, 1)}°`;
      return buildMcq(
        rng,
        `What is the smaller angle between the hour hand and the minute hand of a clock at ${h}:${String(m).padStart(2, "0")}?`,
        deg(angle),
        [deg(Math.min(naive, 360 - naive)), deg(360 - angle), deg(Math.abs(angle - 15)), deg(angle + 30), deg(Math.abs(angle - 30))],
        `Minute hand: 6° per minute → ${6 * m}°. Hour hand: 30° per hour + 0.5° per minute → ${fmtNum(30 * (h % 12) + 0.5 * m, 1)}°. Difference = |30h − 5.5m| = ${fmtNum(raw, 1)}°; the smaller angle is ${deg(angle)}.`,
      );
    },
  }),
  generatedMcq({
    ...Q,
    id: "mcq-quant-calendar",
    title: "Day of the week",
    difficulty: 3,
    topics: ["calendars"],
    tags: ["quantitative", "math", "logical"],
    generate: (rng) => {
      const leap = rng() < 0.5;
      const len = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
      const m1 = randInt(rng, 0, 5);
      const m2 = randInt(rng, m1 + 1, 11);
      const d1 = randInt(rng, 1, len[m1]);
      const d2 = randInt(rng, 1, len[m2]);
      const dayOfYear = (m: number, d: number) => len.slice(0, m).reduce((s, x) => s + x, 0) + d;
      const diff = dayOfYear(m2, d2) - dayOfYear(m1, d1);
      const start = randInt(rng, 0, 6);
      const target = (start + diff) % 7;
      return buildMcq(
        rng,
        `In a ${leap ? "leap" : "non-leap"} year, ${d1} ${MONTHS[m1]} falls on a ${DAYS[start]}. On which day of the week does ${d2} ${MONTHS[m2]} of the same year fall?`,
        DAYS[target],
        [DAYS[(target + 1) % 7], DAYS[(target + 6) % 7], DAYS[(target + 2) % 7], DAYS[(target + 5) % 7]],
        `From ${d1} ${MONTHS[m1]} to ${d2} ${MONTHS[m2]} is ${diff} days${m1 <= 1 && m2 >= 2 ? ` (February has ${len[1]} days)` : ""}. ${diff} mod 7 = ${diff % 7} odd days, so count ${diff % 7} forward from ${DAYS[start]}: ${DAYS[target]}.`,
      );
    },
  }),
  staticMcq({
    ...Q,
    id: "mcq-quant-false-weight",
    title: "Dishonest weights",
    difficulty: 2,
    topics: ["profit-and-loss"],
    tags: ["quantitative", "math"],
    prompt:
      "A shopkeeper claims to sell at cost price but uses a false weight of 900 g for every 1 kg. What is his actual profit percentage?",
    correct: "11.11%",
    distractors: ["10%", "9.09%", "12.5%"],
    explanation:
      "He charges for 1000 g but gives 900 g, so he gains 100 g on every 900 g of goods: 100/900 × 100 = 11.11%. (10% would be the gain measured on the selling side, which is the common mistake.)",
  }),
  staticMcq({
    ...Q,
    id: "mcq-quant-boat-stream",
    title: "Boats and streams",
    difficulty: 2,
    topics: ["speed-distance-time", "boats-and-streams"],
    tags: ["quantitative", "math"],
    prompt:
      "A boat covers 24 km upstream in 6 hours and 20 km downstream in 4 hours. What is the speed of the boat in still water?",
    correct: "4.5 km/h",
    distractors: ["4 km/h", "5 km/h", "0.5 km/h"],
    explanation:
      "Upstream speed = 24/6 = 4 km/h and downstream speed = 20/4 = 5 km/h. Boat speed = (5 + 4)/2 = 4.5 km/h (the stream is (5 − 4)/2 = 0.5 km/h).",
  }),
  staticMcq({
    ...Q,
    id: "mcq-quant-remainder-square",
    title: "Remainders of squares",
    difficulty: 2,
    topics: ["number-system", "remainders"],
    tags: ["quantitative", "math"],
    prompt: "A number leaves a remainder of 4 when divided by 6. What remainder does its square leave when divided by 6?",
    correct: "4",
    distractors: ["2", "0", "16"],
    explanation: "Write the number as 6k + 4. Its square is 36k² + 48k + 16; everything but 16 is divisible by 6, and 16 mod 6 = 4.",
  }),
];
