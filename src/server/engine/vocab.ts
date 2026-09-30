import "server-only";
import { TAG_ALIASES, isTag, skillToTags, type Tag } from "@/lib/tags";
import type { McqCategory } from "@/lib/types";

/** Engine-side helpers around the canonical tag vocabulary in `@/lib/tags`. */

/** Map a free-text topic/focus/skill string to canonical tags. */
export function termToTags(term: string): Tag[] {
  const t = term.trim().toLowerCase();
  if (!t) return [];
  // Aliases first: they carry implied tags ("pytorch" → pytorch, ml, python).
  const fromSkill = skillToTags(t);
  if (fromSkill.length) return fromSkill;
  const extra = EXTRA_KEYWORDS[t];
  if (extra) return [...extra];
  return isTag(t) ? [t] : [];
}

/** Keywords that show up in resume prose / topics but are not skill aliases. */
const EXTRA_KEYWORDS: Record<string, Tag[]> = {
  cache: ["caching"],
  caching: ["caching"],
  "rate limiter": ["rate-limiting"],
  "rate limiting": ["rate-limiting"],
  "load balancer": ["system-design", "networking"],
  "load balancing": ["system-design", "networking"],
  queue: ["queue"],
  "message queue": ["messaging"],
  "pub/sub": ["messaging"],
  payment: ["payments"],
  payments: ["payments"],
  checkout: ["payments"],
  authentication: ["auth", "security"],
  authorization: ["auth", "security"],
  login: ["auth"],
  websocket: ["networking", "streaming"],
  "real-time": ["streaming"],
  realtime: ["streaming"],
  chat: ["streaming", "networking"],
  "e-commerce": ["backend", "payments"],
  ecommerce: ["backend", "payments"],
  inventory: ["databases"],
  dashboard: ["frontend", "data"],
  analytics: ["data", "statistics"],
  pipeline: ["etl", "data"],
  "data pipeline": ["etl", "data"],
  scraper: ["python", "networking"],
  recommendation: ["ml"],
  "recommender system": ["ml"],
  classifier: ["ml"],
  "neural network": ["ml"],
  transformer: ["nlp", "ml"],
  "api": ["rest-api", "backend"],
  apis: ["rest-api", "backend"],
  "rest apis": ["rest-api", "backend"],
  database: ["databases"],
  databases: ["databases"],
  indexing: ["databases"],
  sharding: ["distributed-systems", "databases"],
  replication: ["distributed-systems", "databases"],
  scheduler: ["scheduling"],
  cron: ["scheduling"],
  logging: ["logging"],
  monitoring: ["logging", "devops"],
  "unit testing": ["testing"],
  "unit tests": ["testing"],
  testing: ["testing"],
  deployment: ["devops", "ci-cd"],
  "search engine": ["search"],
  "full stack": ["fullstack"],
  "full-stack": ["fullstack"],
  multithreaded: ["concurrency"],
  threads: ["concurrency"],
  "two pointers": ["two-pointers"],
  "sliding window": ["sliding-window"],
  "dynamic programming": ["dp"],
  "binary search": ["binary-search"],
  "linked list": ["linked-list"],
  "linked lists": ["linked-list"],
  "prefix sums": ["prefix-sum"],
  "bit manipulation": ["bit-manipulation"],
  hashmap: ["hashing"],
  "hash map": ["hashing"],
  "hash table": ["hashing"],
  tree: ["trees"],
  graph: ["graphs"],
  "priority queue": ["heap"],
  heaps: ["heap"],
  stacks: ["stack"],
  queues: ["queue"],
  string: ["strings"],
  array: ["arrays"],
  interval: ["intervals"],
  "operating system": ["operating-systems"],
  os: ["operating-systems"],
  networks: ["networking"],
  "computer networking": ["networking"],
};

/** Words too ambiguous to trust when scanning free prose ("go", "rest", "spring", …). */
const PROSE_STOP = new Set([
  "c", "go", "js", "ts", "rest", "node", "spring", "express", "oracle", "swift", "rails", "java", "ruby",
  "flask", "api", "apis", "chat", "tree", "graph", "string", "array", "queue", "interval", "cache", "os",
  "networks", "login", "threads", "testing", "database", "databases", "payment", "checkout", "cron",
  "dashboard", "pipeline", "inventory", "logging", "monitoring", "deployment", "stacks", "queues", "heaps",
]);

const PROSE_KEYS: { key: string; re: RegExp; tags: Tag[] }[] = (() => {
  const entries = new Map<string, Tag[]>();
  for (const [k, v] of Object.entries(TAG_ALIASES)) entries.set(k, v);
  for (const [k, v] of Object.entries(EXTRA_KEYWORDS)) if (!entries.has(k)) entries.set(k, v);
  const out: { key: string; re: RegExp; tags: Tag[] }[] = [];
  for (const [key, tags] of entries) {
    if (key.length < 3 || PROSE_STOP.has(key)) continue;
    const esc = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out.push({ key, re: new RegExp(`(^|[^a-z0-9])${esc}($|[^a-z0-9])`, "i"), tags });
  }
  return out;
})();

/** Scan free text (project descriptions, highlights) for known technologies/concepts. */
export function scanProse(text: string): { tags: Tag[]; term: string }[] {
  if (!text) return [];
  const lower = text.toLowerCase();
  const hits: { tags: Tag[]; term: string }[] = [];
  for (const k of PROSE_KEYS) if (k.re.test(lower)) hits.push({ tags: k.tags, term: k.key });
  return hits;
}

/** Target role text → tags ("Senior Backend Engineer" → backend, …). */
export function roleToTags(role: string): Tag[] {
  const r = role.toLowerCase();
  const out = new Set<Tag>();
  const rules: [RegExp, Tag[]][] = [
    [/front[\s-]?end|ui engineer|web developer/, ["frontend", "html-css", "javascript"]],
    [/back[\s-]?end|server|api/, ["backend", "rest-api", "databases"]],
    [/full[\s-]?stack/, ["fullstack", "backend", "frontend"]],
    [/data scien|analyst|analytics/, ["data", "statistics", "ml"]],
    [/data engineer/, ["data", "etl", "sql"]],
    [/machine learning|\bml\b|\bai\b|deep learning/, ["ml", "python"]],
    [/devops|\bsre\b|reliability|platform|infrastructure/, ["devops", "cloud", "linux"]],
    [/mobile|android|ios/, ["mobile"]],
    [/security/, ["security"]],
    [/embedded|firmware/, ["embedded", "systems", "c"]],
    [/game/, ["games"]],
    [/systems? engineer|distributed/, ["distributed-systems", "systems"]],
  ];
  for (const [re, tags] of rules) if (re.test(r)) for (const t of tags) out.add(t);
  return [...out];
}

/** Tags implied by an MCQ category (used for both item vectors and CS-category planning). */
export const CATEGORY_TAGS: Record<McqCategory, Tag[]> = {
  quantitative: ["quantitative", "math"],
  logical: ["logical"],
  verbal: ["verbal"],
  dbms: ["databases", "sql"],
  os: ["operating-systems", "concurrency"],
  networks: ["networking"],
  oop: ["oop"],
  dsa: ["data-structures", "algorithms"],
  web: ["frontend", "html-css"],
  ml: ["ml"],
  statistics: ["statistics", "probability"],
  system_design: ["system-design", "distributed-systems"],
  devops: ["devops", "containers", "ci-cd"],
};

/** Resume affinity tag sets used to pick which CS MCQ categories to ask. */
export const CS_CATEGORY_AFFINITY: Partial<Record<McqCategory, Tag[]>> = {
  dbms: ["sql", "databases", "postgres", "mysql", "mongodb", "nosql"],
  web: ["frontend", "react", "html-css", "nextjs", "vue", "angular", "web-performance", "javascript", "typescript", "fullstack"],
  os: ["operating-systems", "linux", "concurrency", "systems", "c", "cpp", "embedded", "rust"],
  networks: ["networking", "distributed-systems", "microservices", "cloud", "rest-api", "aws", "gcp", "azure", "devops", "kubernetes"],
  oop: ["java", "oop", "csharp", "kotlin", "spring"],
  dsa: ["data-structures", "algorithms"],
  ml: ["ml", "pytorch", "tensorflow", "scikit-learn", "nlp", "computer-vision", "numpy"],
  statistics: ["statistics", "probability", "data", "pandas"],
  system_design: ["system-design", "distributed-systems", "caching", "microservices", "messaging"],
  devops: ["devops", "containers", "kubernetes", "ci-cd", "docker", "cloud", "linux"],
};

/** Base preference when the resume says nothing (os/networks first, per product spec). */
export const CS_CATEGORY_BASE: Partial<Record<McqCategory, number>> = {
  os: 0.3,
  networks: 0.25,
  dbms: 0.2,
  oop: 0.1,
  web: 0.05,
  dsa: 0,
};

export const APTITUDE_CATEGORIES: McqCategory[] = ["quantitative", "logical", "verbal"];
export const CS_CATEGORIES: McqCategory[] = ["dbms", "os", "networks", "oop", "dsa", "web", "ml", "statistics", "system_design", "devops"];

const TAG_LABELS: Partial<Record<Tag, string>> = {
  sql: "SQL",
  "rest-api": "REST APIs",
  graphql: "GraphQL",
  nosql: "NoSQL databases",
  caching: "caching",
  "distributed-systems": "distributed systems",
  "system-design": "system design",
  "operating-systems": "operating systems",
  oop: "object-oriented design",
  "ci-cd": "CI/CD",
  nodejs: "Node.js",
  nextjs: "Next.js",
  fastapi: "FastAPI",
  postgres: "PostgreSQL",
  mysql: "MySQL",
  mongodb: "MongoDB",
  redis: "Redis",
  kafka: "Kafka",
  aws: "AWS",
  gcp: "GCP",
  "html-css": "HTML/CSS",
  "web-performance": "web performance",
  "scikit-learn": "scikit-learn",
  pytorch: "PyTorch",
  tensorflow: "TensorFlow",
  nlp: "NLP",
  "computer-vision": "computer vision",
  ml: "machine learning",
  "react-native": "React Native",
  ios: "iOS",
  cpp: "C++",
  csharp: "C#",
  javascript: "JavaScript",
  typescript: "TypeScript",
  dp: "dynamic programming",
  "data-structures": "data structures",
  "rate-limiting": "rate limiting",
  etl: "ETL pipelines",
  devops: "DevOps",
  php: "PHP",
};

/** Human label for a tag ("rest-api" → "REST APIs"). */
export function tagLabel(tag: string): string {
  const known = TAG_LABELS[tag as Tag];
  if (known) return known;
  const words = tag.replace(/-/g, " ");
  // Capitalize proper-noun-ish single tokens (react → React, docker → Docker)
  const proper = new Set(["react", "vue", "angular", "express", "django", "flask", "spring", "docker", "kubernetes", "linux", "git", "python", "java", "go", "rust", "kotlin", "swift", "ruby", "android", "flutter", "pandas", "numpy", "azure"]);
  return proper.has(tag) ? words.charAt(0).toUpperCase() + words.slice(1) : words;
}
