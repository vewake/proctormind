/**
 * Deepgram Flux keyterm prompting: a boosted vocabulary for the live STT so technical terms, resume
 * names and role jargon are transcribed correctly ("useEffect", "Kubernetes", "idempotency key").
 *
 * Pure (no DB / server-only imports): the route loads the data and calls `buildKeyterms`.
 * Priority: (a) the current question → (b) the candidate's resume → (c) role vocabulary (the role preset's
 * keyterms, src/lib/roles.ts) → (d) base CS.
 * Casing matters to Deepgram: proper nouns capitalized, common nouns lowercase. Budget ≈ 450 tokens
 * (Deepgram's cap is 500), deduped case-insensitively.
 */
import { ROLE_PRESETS, rolePreset } from "@/lib/roles";
import type { ResumeProfile, RoleId } from "@/lib/types";

export const KEYTERM_TOKEN_BUDGET = 450;
const MAX_TERMS = 100;

const BASE_CS = [
  "big O", "O of n", "O of n log n", "O of n squared", "O of one", "log n", "hash map", "hash set", "binary search",
  "BFS", "DFS", "dynamic programming", "memoization", "two pointers", "sliding window", "heap", "priority queue",
  "trie", "linked list", "topological sort", "Dijkstra", "amortized", "recursion", "edge case", "time complexity",
  "space complexity",
];

/** extra technical phrases recognised inside question statements */
const STATEMENT_VOCAB = [
  ...BASE_CS, ...ROLE_PRESETS.flatMap((p) => p.keyterms),
  "idempotency key", "geohash", "adjacency list", "adjacency matrix", "prefix sum", "bitmask", "union find", "disjoint set",
  "segment tree", "Fenwick tree", "LRU cache", "LRU", "cache eviction", "consistent hashing", "Bloom filter", "binary tree",
  "binary search tree", "min heap", "max heap", "monotonic stack", "stack", "queue", "deque", "matrix", "graph",
  "cycle detection", "shortest path", "minimum spanning tree", "backtracking", "greedy", "interval", "merge intervals",
  "k-th largest", "median", "anagram", "palindrome", "substring", "subsequence", "permutation", "combination",
  "token bucket", "leaky bucket", "throughput", "latency", "percentile", "p99", "timestamp", "UTC", "JSON", "API",
  "webhook", "deadlock", "mutex", "semaphore", "race condition", "thread pool", "transaction", "index", "B-tree",
  "normalization", "foreign key", "primary key", "join", "GROUP BY", "ORDER BY", "HAVING",
  "confusion matrix", "true positive", "false positive", "false negative", "true negative", "F1", "AUC", "ROC curve",
  "IoU", "intersection over union", "non-maximum suppression", "centroid", "k-means", "k-nearest neighbours", "kNN",
  "Euclidean distance", "cosine similarity", "tokenize", "n-gram", "bigram", "TF-IDF", "byte pair encoding", "BPE",
  "vocabulary", "log-sum-exp", "sigmoid", "logistic regression", "linear regression", "learning rate", "loss",
  "mean squared error", "Welford", "variance", "standard deviation", "scaled dot-product attention",
  "matrix multiplication", "dot product",
];

export interface KeytermInput {
  item: { title: string; topics: string[]; text: string } | null;
  resume: ResumeProfile | null;
  /** role preset of the interview (interviews.role_id, else matched from its free-text role); null = generic */
  roleId: RoleId | null;
  focusAreas: string[];
}

export function buildKeyterms(input: KeytermInput): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  let tokens = 0;
  const add = (raw: string) => {
    const term = raw.replace(/\s+/g, " ").trim().replace(/^[^\w]+|[^\w+#.)]+$/g, "");
    if (term.length < 2 || term.length > 50) return;
    const key = term.toLowerCase();
    if (seen.has(key) || STOP_TERMS.has(key)) return;
    const cost = estimateTokens(term);
    if (tokens + cost > KEYTERM_TOKEN_BUDGET || out.length >= MAX_TERMS) return;
    seen.add(key);
    out.push(term);
    tokens += cost;
  };

  // (a) the current question
  if (input.item) {
    const { title, topics, text } = input.item;
    const lowerText = `${title}\n${text}`.toLowerCase();
    for (const v of STATEMENT_VOCAB) if (containsPhrase(lowerText, v.toLowerCase())) add(v);
    for (const t of topics) add(tagToPhrase(t));
    for (const id of identifiers(text).slice(0, 12)) add(id);
    for (const p of titlePhrases(title)) add(p);
  }

  // (b) the candidate's resume: skills, projects, companies (+ project tech)
  const r = input.resume;
  if (r) {
    for (const s of [...r.skills].sort((a, b) => b.confidence - a.confidence).slice(0, 16)) add(s.name);
    for (const p of r.projects.slice(0, 5)) {
      add(p.name);
      for (const t of p.tech.slice(0, 4)) add(t);
    }
    for (const e of r.experience.slice(0, 4)) add(e.company);
  }
  for (const f of input.focusAreas.slice(0, 6)) add(tagToPhrase(f));

  // (c) role vocabulary
  if (input.roleId) for (const v of rolePreset(input.roleId).keyterms) add(v);

  // (d) base CS
  for (const v of BASE_CS) add(v);
  return out;
}

/** Deepgram counts model tokens; ~4 chars/token plus one per word boundary is a safe over-estimate. */
function estimateTokens(term: string): number {
  return Math.ceil(term.length / 4) + term.split(" ").length;
}

const STOP_TERMS = new Set(["data", "code", "array", "arrays", "string", "strings", "list", "input", "output", "number", "numbers", "problem", "the", "and", "other", "misc"]);

function containsPhrase(haystack: string, phrase: string): boolean {
  const i = haystack.indexOf(phrase);
  if (i < 0) return false;
  const before = i === 0 ? " " : haystack[i - 1];
  const after = haystack[i + phrase.length] ?? " ";
  return !/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after);
}

/** "sliding-window" → "sliding window", "dp" → "dynamic programming" */
function tagToPhrase(tag: string): string {
  const special: Record<string, string> = {
    dp: "dynamic programming", bfs: "BFS", dfs: "DFS", "ci-cd": "CI/CD", sql: "SQL", nosql: "NoSQL", "rest-api": "REST API",
    graphql: "GraphQL", nextjs: "Next.js", nodejs: "Node.js", postgres: "PostgreSQL", mysql: "MySQL", mongodb: "MongoDB",
    redis: "Redis", kafka: "Kafka", kubernetes: "Kubernetes", docker: "Docker", aws: "AWS", gcp: "GCP", ml: "machine learning",
    nlp: "NLP", "html-css": "CSS", javascript: "JavaScript", typescript: "TypeScript", react: "React", pytorch: "PyTorch",
    tensorflow: "TensorFlow", "scikit-learn": "scikit-learn", etl: "ETL", oop: "OOP",
  };
  return special[tag] ?? tag.replace(/-/g, " ");
}

/** code-like identifiers a candidate may read out: `backticked`, camelCase, snake_case */
function identifiers(text: string): string[] {
  const ids = new Set<string>();
  for (const m of text.matchAll(/`([A-Za-z_][\w.]{2,40})`/g)) ids.add(m[1]);
  for (const m of text.matchAll(/\b([a-z]+[A-Z][A-Za-z0-9]+|[a-z]+_[a-z0-9_]+)\b/g)) ids.add(m[1]);
  return [...ids].filter((s) => !/^(e\.g|i\.e)$/.test(s));
}

/** capitalized multi-word names in the title ("RideShare Matcher") */
function titlePhrases(title: string): string[] {
  const out: string[] = [];
  const words = title.split(/\s+/);
  if (words.length <= 4 && /[A-Z]/.test(title)) out.push(title);
  for (const m of title.matchAll(/\b([A-Z][a-z]+[A-Z][A-Za-z]+)\b/g)) out.push(m[1]);
  return out;
}
