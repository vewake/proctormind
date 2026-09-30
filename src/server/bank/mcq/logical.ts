import type { McqQuestion } from "@/lib/types";
import { pick, randInt, type Rng } from "../rng";
import { buildMcq, generatedMcq, numericDistractors, ordinal, staticMcq } from "./_kit";

const L = { category: "logical" as const };
const ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

interface Series {
  terms: number[];
  next: number;
  rule: string;
  near: number[];
}

function numberSeries(rng: Rng): Series {
  const kind = randInt(rng, 0, 5);
  const idx = [0, 1, 2, 3, 4];
  if (kind === 0) {
    const a = randInt(rng, 2, 30);
    const d = randInt(rng, 3, 15);
    return { terms: idx.map((i) => a + i * d), next: a + 5 * d, rule: `add ${d} each time`, near: [a + 5 * d + 1, a + 6 * d, a + 4 * d + d - 2] };
  }
  if (kind === 1) {
    const a = randInt(rng, 1, 5);
    const r = randInt(rng, 2, 3);
    return { terms: idx.map((i) => a * r ** i), next: a * r ** 5, rule: `multiply by ${r} each time`, near: [a * r ** 4 * (r + 1), a * r ** 5 + a, a * r ** 4 + a * r ** 3] };
  }
  if (kind === 2) {
    const a = randInt(rng, 1, 20);
    const d = randInt(rng, 1, 6);
    const e = randInt(rng, 1, 4);
    const t = (i: number) => a + i * d + (e * i * (i - 1)) / 2;
    return {
      terms: idx.map(t),
      next: t(5),
      rule: `the differences are ${idx.slice(1).map((i) => t(i) - t(i - 1)).join(", ")} — they grow by ${e}, so the next difference is ${t(5) - t(4)}`,
      near: [t(5) + e, t(5) - e, t(4) + (t(4) - t(3))],
    };
  }
  if (kind === 3) {
    const a = randInt(rng, 1, 6);
    const c = randInt(rng, 1, 3);
    const terms = [a];
    for (let i = 1; i <= 5; i++) terms.push(terms[i - 1] * 2 + c);
    const next = terms.pop() as number;
    return { terms, next, rule: `each term is double the previous plus ${c}`, near: [next - c, next + 1, terms[4] * 2 + c + 2] };
  }
  if (kind === 4) {
    const s = randInt(rng, 1, 9);
    const c = pick(rng, [0, 1, -1, 2]);
    const t = (i: number) => (i + s) ** 2 + c;
    const off = c === 0 ? "" : c > 0 ? ` plus ${c}` : ` minus ${-c}`;
    return {
      terms: idx.map(t),
      next: t(5),
      rule: `the terms are consecutive squares ${s}², ${s + 1}², …${off}`,
      near: [t(5) + 1, t(5) - 2, t(4) + 2 * (s + 4)],
    };
  }
  // two interleaved arithmetic series
  const a = randInt(rng, 1, 20);
  const b = randInt(rng, 30, 60);
  const d1 = randInt(rng, 2, 7);
  const d2 = -randInt(rng, 1, 5);
  const terms = [a, b, a + d1, b + d2, a + 2 * d1, b + 2 * d2];
  return {
    terms,
    next: a + 3 * d1,
    rule: `two series alternate: ${a}, ${a + d1}, ${a + 2 * d1}, … (+${d1}) and ${b}, ${b + d2}, ${b + 2 * d2}, … (${d2}); the next term belongs to the first`,
    near: [b + 3 * d2, a + 3 * d1 + 1, a + 2 * d1 + d2],
  };
}

function shiftWord(w: string, k: number): string {
  return [...w].map((ch) => ALPHA[(((ALPHA.indexOf(ch) + k) % 26) + 26) % 26]).join("");
}

const CODE_WORDS = ["DATA", "CLOUD", "CACHE", "QUEUE", "STACK", "GRAPH", "TOKEN", "ROUTE", "SHARD", "INDEX", "MODEL", "PIXEL", "LOGIC", "PROXY", "BUILD", "MERGE"];
const COMPASS = ["North", "East", "South", "West"];
const TRIPLES: [number, number, number][] = [
  [3, 4, 5],
  [6, 8, 10],
  [5, 12, 13],
  [8, 6, 10],
  [9, 12, 15],
  [12, 5, 13],
  [8, 15, 17],
];

export const logicalMcqs: McqQuestion[] = [
  generatedMcq({
    ...L,
    id: "mcq-logic-number-series",
    title: "Number series",
    difficulty: 2,
    topics: ["number-series"],
    tags: ["logical", "math"],
    generate: (rng) => {
      const s = numberSeries(rng);
      return buildMcq(
        rng,
        `What number comes next in the series?\n\n${s.terms.join(", ")}, ?`,
        String(s.next),
        numericDistractors(s.next, s.near, 2).map(String),
        `Rule: ${s.rule}. So the next term is ${s.next}.`,
      );
    },
  }),
  generatedMcq({
    ...L,
    id: "mcq-logic-letter-series",
    title: "Letter series",
    difficulty: 2,
    topics: ["letter-series"],
    tags: ["logical"],
    generate: (rng) => {
      if (rng() < 0.5) {
        const k = randInt(rng, 2, 4);
        const s = randInt(rng, 0, 24 - 5 * k);
        const terms = [0, 1, 2, 3, 4].map((i) => ALPHA[s + i * k]);
        const next = ALPHA[s + 5 * k];
        return buildMcq(
          rng,
          `Which letter comes next?\n\n${terms.join(", ")}, ?`,
          next,
          [s + 5 * k + 1, s + 5 * k - 1, s + 4 * k + 1, s + 5 * k + 2, s + 5 * k - 2, s + 6 * k, s + 4 * k].map((i) => ALPHA[Math.max(0, Math.min(25, i))]),
          `Each letter moves ${k} places forward in the alphabet: ${terms.join(" → ")} → ${next}.`,
        );
      }
      // mirrored pairs: AZ, BY, CX … with a step
      const k = randInt(rng, 1, 2);
      const s = randInt(rng, 0, 4);
      const pair = (i: number) => ALPHA[s + i * k] + ALPHA[25 - s - i * k];
      const terms = [0, 1, 2, 3].map(pair);
      const next = pair(4);
      const f = ALPHA[s + 4 * k];
      const b = ALPHA[25 - s - 4 * k];
      return buildMcq(
        rng,
        `Which pair comes next?\n\n${terms.join(", ")}, ?`,
        next,
        [f + ALPHA[25 - s - 4 * k + 1], ALPHA[s + 4 * k + 1] + b, b + f, ALPHA[s + 5 * k] + ALPHA[25 - s - 5 * k]],
        `The first letters move forward by ${k} (${terms.map((p) => p[0]).join(", ")}, ${f}) and the second letters are their mirror images from the end of the alphabet (A↔Z, B↔Y, …), so the pair is ${next}.`,
      );
    },
  }),
  generatedMcq({
    ...L,
    id: "mcq-logic-coding-decoding",
    title: "Letter-shift code",
    difficulty: 2,
    topics: ["coding-decoding"],
    tags: ["logical", "strings"],
    generate: (rng) => {
      const k = pick(rng, [1, 2, 3, -1, -2]);
      const w1 = pick(rng, CODE_WORDS);
      let w2 = pick(rng, CODE_WORDS);
      while (w2 === w1) w2 = pick(rng, CODE_WORDS);
      const ans = shiftWord(w2, k);
      return buildMcq(
        rng,
        `In a certain code, ${w1} is written as ${shiftWord(w1, k)}. How is ${w2} written in that code?`,
        ans,
        [shiftWord(w2, k + 1), shiftWord(w2, -k), [...ans].reverse().join(""), shiftWord(w2, k - 1), shiftWord(w2, 2 * k)],
        `Each letter is shifted ${Math.abs(k)} place${Math.abs(k) > 1 ? "s" : ""} ${k > 0 ? "forward" : "backward"} in the alphabet (${w1[0]} → ${shiftWord(w1[0], k)}). Applying the same shift to ${w2} gives ${ans}.`,
      );
    },
  }),
  generatedMcq({
    ...L,
    id: "mcq-logic-direction-sense",
    title: "Direction sense",
    difficulty: 2,
    topics: ["direction-sense"],
    tags: ["logical", "math"],
    generate: (rng) => {
      const [dy, dx, hyp] = pick(rng, TRIPLES);
      const scale = pick(rng, [1, 2, 5, 10]);
      const c = randInt(rng, 1, 6) * scale;
      const a = dy * scale + c;
      const b = dx * scale;
      const d0 = randInt(rng, 0, 3);
      const right = rng() < 0.5;
      const turn = right ? 1 : 3;
      const d1 = (d0 + turn) % 4;
      const d2 = (d1 + turn) % 4;
      const name = pick(rng, ["Neha", "Arun", "Kabir", "Isha", "Farah"]);
      const turnWord = right ? "right" : "left";
      const answer = hyp * scale;
      return buildMcq(
        rng,
        `${name} starts from a point and walks ${a} m ${COMPASS[d0]}, then turns ${turnWord} and walks ${b} m, then turns ${turnWord} again and walks ${c} m. How far is ${name} now from the starting point?`,
        `${answer} m`,
        numericDistractors(answer, [a + b + c, a - c + b, Math.abs(b - (a - c)), a, answer + scale], scale).map((v) => `${v} m`),
        `After the two ${turnWord} turns the third leg (${COMPASS[d2]}) partly cancels the first (${COMPASS[d0]}): net ${a} − ${c} = ${a - c} m ${COMPASS[d0]} and ${b} m ${COMPASS[d1]}. Distance = √(${a - c}² + ${b}²) = ${answer} m.`,
      );
    },
  }),
  generatedMcq({
    ...L,
    id: "mcq-logic-row-ranking",
    title: "Position in a row",
    difficulty: 1,
    topics: ["ranking-and-order"],
    tags: ["logical", "math"],
    generate: (rng) => {
      const left = randInt(rng, 4, 25);
      const rightPos = randInt(rng, 4, 25);
      const total = left + rightPos - 1;
      if (rng() < 0.5) {
        return buildMcq(
          rng,
          `In a queue for a hackathon, Karan is ${ordinal(left)} from the front and ${ordinal(rightPos)} from the back. How many people are in the queue?`,
          String(total),
          numericDistractors(total, [left + rightPos, left + rightPos + 1, total - 1]).map(String),
          `Karan is counted in both positions, so total = ${left} + ${rightPos} − 1 = ${total}.`,
        );
      }
      return buildMcq(
        rng,
        `There are ${total} people in a row. Meera is ${ordinal(left)} from the left. What is her position from the right?`,
        ordinal(rightPos),
        numericDistractors(rightPos, [total - left, total - left + 2, rightPos + 1]).map(ordinal),
        `Position from the right = total − position from the left + 1 = ${total} − ${left} + 1 = ${rightPos}.`,
      );
    },
  }),
  staticMcq({
    ...L,
    id: "mcq-logic-syllogism-servers",
    title: "Syllogism: servers",
    difficulty: 2,
    topics: ["syllogisms"],
    tags: ["logical"],
    prompt: `Statements:
1. All servers are machines.
2. Some machines are virtual.

Conclusions:
I. Some servers are virtual.
II. Some virtual things are machines.

Which conclusion(s) follow?`,
    correct: "Only II follows",
    distractors: ["Only I follows", "Both I and II follow", "Neither I nor II follows"],
    explanation:
      "II is the converse of statement 2 (\"some machines are virtual\" ⇒ \"some virtual things are machines\"), so it follows. The virtual machines need not be servers, so I does not follow.",
  }),
  staticMcq({
    ...L,
    id: "mcq-logic-syllogism-bugs",
    title: "Syllogism: bugs and features",
    difficulty: 3,
    topics: ["syllogisms"],
    tags: ["logical"],
    prompt: `Statements:
1. No bug is a feature.
2. All features are tested.

Conclusions:
I. No bug is tested.
II. Some tested things are not bugs.

Which conclusion(s) follow?`,
    correct: "Only II follows",
    distractors: ["Only I follows", "Both I and II follow", "Neither I nor II follows"],
    explanation:
      "All features are tested, and no feature is a bug, so the tested features are tested things that are not bugs — II follows. Nothing prevents some bugs from also being tested, so I does not follow.",
  }),
  staticMcq({
    ...L,
    id: "mcq-logic-blood-relation-photo",
    title: "Blood relation: grandfather's only son",
    difficulty: 2,
    topics: ["blood-relations"],
    tags: ["logical"],
    prompt:
      "Pointing to a woman in a photograph, Arjun says, \"She is the daughter of the only son of my grandfather.\" How is the woman related to Arjun?",
    correct: "Sister",
    distractors: ["Cousin", "Niece", "Daughter"],
    explanation:
      "The only son of Arjun's (paternal) grandfather is Arjun's father. The daughter of Arjun's father is Arjun's sister.",
  }),
  staticMcq({
    ...L,
    id: "mcq-logic-blood-relation-family",
    title: "Blood relation: family chain",
    difficulty: 2,
    topics: ["blood-relations"],
    tags: ["logical"],
    prompt: "A is the brother of B. B is the daughter of C. D is the father of A. How is C related to D?",
    correct: "Wife",
    distractors: ["Sister", "Mother", "Daughter"],
    explanation:
      "A and B are siblings, so they share parents. D is their father, and C is a parent of B who is not D — so C is their mother, i.e. D's wife.",
  }),
  staticMcq({
    ...L,
    id: "mcq-logic-seating-row",
    title: "Seating arrangement",
    difficulty: 3,
    topics: ["seating-arrangement"],
    tags: ["logical"],
    prompt: `Five colleagues P, Q, R, S and T sit in a row facing north.
- R sits in the middle.
- P sits at the extreme left.
- T sits immediately to the right of R.
- Q does not sit next to P.

Who sits second from the left?`,
    correct: "S",
    distractors: ["Q", "T", "R"],
    explanation:
      "Seats 1–5 from the left: P = 1, R = 3, T = 4. Q cannot be in seat 2 (next to P), so Q = 5 and S takes seat 2.",
  }),
  staticMcq({
    ...L,
    id: "mcq-logic-odd-one-out",
    title: "Odd one out",
    difficulty: 1,
    topics: ["classification"],
    tags: ["logical", "networking"],
    prompt: "Which one does not belong with the others?",
    correct: "HTML",
    distractors: ["HTTP", "SMTP", "FTP"],
    explanation: "HTTP, SMTP and FTP are application-layer network protocols; HTML is a markup language for documents.",
  }),
];
