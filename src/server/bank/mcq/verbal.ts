import type { McqQuestion } from "@/lib/types";
import { staticMcq } from "./_kit";

const V = { category: "verbal" as const, tags: ["verbal" as const] };

export const verbalMcqs: McqQuestion[] = [
  staticMcq({
    ...V,
    id: "mcq-verbal-subject-verb",
    title: "Subject–verb agreement",
    difficulty: 2,
    topics: ["grammar"],
    prompt: "Choose the word that correctly fills the blank:\n\nNeither the manager nor the engineers ____ aware of the outage until the alert fired.",
    correct: "were",
    distractors: ["was", "is", "has been"],
    explanation:
      "With “neither … nor”, the verb agrees with the nearer subject. “Engineers” is plural, so the plural past form “were” is correct.",
  }),
  staticMcq({
    ...V,
    id: "mcq-verbal-sentence-correction",
    title: "Sentence correction",
    difficulty: 2,
    topics: ["grammar"],
    prompt: "Choose the grammatically correct sentence.",
    correct: "Each of the developers has submitted a pull request.",
    distractors: [
      "Each of the developers have submitted a pull request.",
      "Each of the developers were submitting a pull request.",
      "Each of the developer has submitted a pull request.",
    ],
    explanation: "“Each” is the singular subject, so it takes “has”; “of the developers” needs the plural noun.",
  }),
  staticMcq({
    ...V,
    id: "mcq-verbal-vocab-context",
    title: "Vocabulary in context",
    difficulty: 3,
    topics: ["vocabulary"],
    prompt:
      "Choose the word that best fits the blank:\n\nThe architect's design proved remarkably ____: it anticipated failure modes years before they appeared in production.",
    correct: "prescient",
    distractors: ["pedantic", "perfunctory", "precarious"],
    explanation:
      "“Prescient” means having foresight, which matches “anticipated failure modes years before”. Pedantic = overly concerned with minor details; perfunctory = done with minimal effort; precarious = unstable.",
  }),
  staticMcq({
    ...V,
    id: "mcq-verbal-antonym",
    title: "Antonym in context",
    difficulty: 2,
    topics: ["vocabulary"],
    prompt: "The fix turned out to be *ephemeral*: within a week the bug was back.\n\nWhich word is most nearly OPPOSITE in meaning to “ephemeral”?",
    correct: "enduring",
    distractors: ["fleeting", "transient", "brief"],
    explanation: "Ephemeral means lasting a very short time. Fleeting, transient and brief are synonyms; “enduring” is the opposite.",
  }),
  staticMcq({
    ...V,
    id: "mcq-verbal-para-jumble",
    title: "Sentence ordering",
    difficulty: 2,
    topics: ["para-jumbles"],
    prompt: `Arrange the sentences into a coherent paragraph:

P. Finally, the team documented the root cause so it would not happen again.
Q. Last Tuesday, users began reporting failed payments.
R. The on-call engineer traced the errors to an expired TLS certificate.
S. After the certificate was renewed, payments recovered within minutes.`,
    correct: "QRSP",
    distractors: ["RQSP", "QSRP", "QRPS"],
    explanation:
      "Q introduces the incident, R diagnoses it, S describes the fix and recovery, and P (“Finally”) closes with the follow-up.",
  }),
  staticMcq({
    ...V,
    id: "mcq-verbal-comprehension-caching",
    title: "Reading comprehension",
    difficulty: 3,
    topics: ["reading-comprehension"],
    prompt: `Read the passage and answer the question.

“Caching trades freshness for speed. A cached response can be served in microseconds, but it may no longer match the source of truth. Teams therefore choose expiry times based on how costly stale data would be: a product description can safely be cached for hours, while an account balance usually should not be cached at all.”

Which statement is best supported by the passage?`,
    correct: "How long data is cached should depend on the cost of showing outdated data.",
    distractors: [
      "Caching should be avoided because cached data is always stale.",
      "Account balances change less often than product descriptions.",
      "Serving from a cache guarantees the data matches the source of truth.",
    ],
    explanation:
      "The passage says teams choose expiry times “based on how costly stale data would be”. The other options contradict it or claim things it never says.",
  }),
  staticMcq({
    ...V,
    id: "mcq-verbal-error-spotting",
    title: "Spot the error",
    difficulty: 2,
    topics: ["grammar", "error-spotting"],
    prompt: "Which part of the sentence contains an error?\n\n(A) Despite of the delay, / (B) the team shipped / (C) the feature / (D) on schedule.",
    correct: "(A) Despite of the delay,",
    distractors: ["(B) the team shipped", "(C) the feature", "(D) on schedule."],
    explanation: "“Despite” is not followed by “of”. It should be “Despite the delay” (or “In spite of the delay”).",
  }),
  staticMcq({
    ...V,
    id: "mcq-verbal-idiom",
    title: "Idiom meaning",
    difficulty: 1,
    topics: ["idioms", "vocabulary"],
    prompt: "“The new hire picked up the codebase quickly and hit the ground running.” What does “hit the ground running” mean here?",
    correct: "Started working effectively right away",
    distractors: ["Made a careless early mistake", "Left the project abruptly", "Needed a long time to adjust"],
    explanation: "To “hit the ground running” is to start something and immediately work at full effectiveness.",
  }),
];
