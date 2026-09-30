/**
 * Role presets and practice topics — client-safe data shared by the setup UI, the engine, the question
 * generators, the interviewer prompt and the STT keyterm list. The free-text `targetRole` stays for display
 * and prompts; `RoleId` is what code branches on.
 */
import type { Tag } from "./tags";
import type { ItemKind, Language, McqCategory, RoleId } from "./types";

export interface RolePreset {
  id: RoleId;
  label: string;
  /** one line for the role picker */
  blurb: string;
  /** phrases matched against a free-text role (lowercase) */
  keywords: string[];
  /** expected topics, most important first (focus areas / selection similarity) */
  core: Tag[];
  /** relevant but secondary topics */
  related: Tag[];
  /** relative weights of question types in technical / practice sessions */
  itemMix: Record<ItemKind, number>;
  /** generator catalog topic ids (src/server/generator/catalog.ts CODING_TOPICS) → weight; missing = 1 */
  codingTopics: Partial<Record<string, number>>;
  /** MCQ categories for CS sections / practice, → weight */
  mcqCategories: Partial<Record<McqCategory, number>>;
  /** practice topics offered first for this role */
  practiceTopics: PracticeTopicId[];
  /** seeds for conceptual questions when there's no resume anchor */
  exampleConcepts: string[];
  /** STT vocabulary (Deepgram keyterms): proper nouns capitalized, common nouns lowercase */
  keyterms: string[];
  defaultLanguage: Language;
  /** how Mira frames herself and what she weighs */
  persona: { interviewer: string; emphasis: string };
}

export const ROLE_PRESETS: RolePreset[] = [
  {
    id: "swe",
    label: "Software Engineer",
    blurb: "Data structures, algorithms and CS fundamentals",
    keywords: ["software engineer", "software developer", "software development engineer", "sde", "swe", "developer", "programmer", "engineer", "intern", "graduate", "new grad", "coder"],
    core: ["data-structures", "algorithms", "oop", "databases", "system-design", "concurrency", "operating-systems", "testing", "networking", "sql"],
    related: ["arrays", "strings", "hashing", "trees", "graphs", "dp", "rest-api", "caching", "git", "linux", "recursion", "binary-search"],
    itemMix: { coding: 50, mcq: 25, conceptual: 25 },
    codingTopics: {},
    mcqCategories: { dsa: 3, os: 2, networks: 2, dbms: 2, oop: 2 },
    practiceTopics: ["arrays-hashing", "two-pointers-window", "stacks-queues", "trees", "graphs", "dp", "binary-search", "heaps", "os", "dbms"],
    exampleConcepts: ["object-oriented design trade-offs", "concurrency and race conditions", "designing a clean API", "testing strategy", "hash map internals"],
    keyterms: ["hash map", "binary search", "dynamic programming", "recursion", "big O", "linked list", "mutex", "deadlock"],
    defaultLanguage: "python",
    persona: { interviewer: "a senior software engineer", emphasis: "problem solving, clean code and clear reasoning about complexity" },
  },
  {
    id: "frontend",
    label: "Frontend Engineer",
    blurb: "JavaScript, React, browsers and UI performance",
    keywords: ["frontend", "front-end", "front end", "ui engineer", "ui developer", "web developer", "react developer", "angular developer", "vue developer", "javascript developer"],
    core: ["javascript", "typescript", "react", "html-css", "web-performance", "testing", "rest-api", "data-structures", "nextjs", "auth"],
    related: ["frontend", "vue", "angular", "graphql", "algorithms", "strings", "arrays", "caching", "networking", "git"],
    itemMix: { coding: 35, mcq: 30, conceptual: 35 },
    codingTopics: { "string-scan": 2, "stack-matching": 2, intervals: 2, simulation: 2, "tree-dp": 1.5, "hash-counting": 1.5, "dp-2d": 0.5, "shortest-path": 0.5, "math-counting": 0.3 },
    mcqCategories: { web: 4, dsa: 1, networks: 1 },
    practiceTopics: ["web", "arrays-hashing", "stacks-queues", "trees", "intervals-greedy", "networks"],
    exampleConcepts: ["how the browser renders a page", "React state and re-renders", "accessibility basics", "web performance budgets", "XSS, CSRF and CORS"],
    keyterms: ["useEffect", "useState", "useMemo", "useCallback", "React", "Next.js", "hydration", "virtual DOM", "reconciliation", "Flexbox", "CSS Grid", "TypeScript", "JavaScript", "event loop", "debounce", "Webpack", "Vite", "Redux", "server components", "CORS", "XSS"],
    defaultLanguage: "javascript",
    persona: { interviewer: "a senior frontend engineer", emphasis: "JavaScript fluency, UI state, browser behaviour and user-facing performance" },
  },
  {
    id: "backend",
    label: "Backend Engineer",
    blurb: "APIs, databases, caching and distributed systems",
    keywords: ["backend", "back-end", "back end", "server-side", "server side", "api developer", "api engineer", "platform engineer"],
    core: ["rest-api", "databases", "sql", "system-design", "caching", "concurrency", "auth", "data-structures", "distributed-systems", "testing", "messaging", "rate-limiting"],
    related: ["microservices", "algorithms", "postgres", "mysql", "redis", "kafka", "nosql", "containers", "docker", "nodejs", "express", "django", "flask", "fastapi", "spring", "go", "java", "python", "graphql", "logging", "networking", "operating-systems", "hashing", "linux"],
    itemMix: { coding: 45, mcq: 25, conceptual: 30 },
    codingTopics: { "hash-counting": 1.5, "sliding-window": 2, "heap-scheduling": 2, "heap-topk": 1.5, "topological-sort": 1.5, intervals: 1.5, "union-find": 1 },
    mcqCategories: { dbms: 3, networks: 2, os: 2, system_design: 2, dsa: 1 },
    practiceTopics: ["arrays-hashing", "two-pointers-window", "heaps", "graphs", "dbms", "system-design", "networks", "os"],
    exampleConcepts: ["idempotent APIs", "cache invalidation", "database indexing and transactions", "consistency vs availability", "queues and retries"],
    keyterms: ["idempotency", "idempotency key", "Kafka", "PostgreSQL", "Redis", "gRPC", "REST", "sharding", "replication", "rate limiter", "load balancer", "microservices", "message queue", "cache invalidation", "connection pool", "eventual consistency", "Node.js", "Express", "Django", "Spring Boot"],
    defaultLanguage: "python",
    persona: { interviewer: "a senior backend engineer", emphasis: "correctness under load, data modelling, APIs and trade-offs in distributed systems" },
  },
  {
    id: "fullstack",
    label: "Full-stack Engineer",
    blurb: "Frontend and backend, end to end",
    keywords: ["full stack", "full-stack", "fullstack", "mern", "mean stack", "product engineer"],
    core: ["javascript", "typescript", "rest-api", "databases", "sql", "react", "system-design", "auth", "data-structures", "caching", "testing", "html-css"],
    related: ["nodejs", "express", "nextjs", "postgres", "mongodb", "redis", "graphql", "docker", "web-performance", "algorithms", "concurrency", "git"],
    itemMix: { coding: 40, mcq: 30, conceptual: 30 },
    codingTopics: { "string-scan": 1.5, "hash-counting": 1.5, intervals: 1.5, "sliding-window": 1.5, "stack-matching": 1.5 },
    mcqCategories: { web: 3, dbms: 2, networks: 2, dsa: 1 },
    practiceTopics: ["web", "arrays-hashing", "two-pointers-window", "dbms", "system-design", "networks"],
    exampleConcepts: ["authentication flows", "server vs client rendering", "API contracts between frontend and backend", "schema design", "caching layers"],
    keyterms: ["React", "Next.js", "Node.js", "Express", "PostgreSQL", "MongoDB", "Redis", "REST", "GraphQL", "JWT", "OAuth", "server components", "hydration", "TypeScript", "ORM"],
    defaultLanguage: "javascript",
    persona: { interviewer: "a senior full-stack engineer", emphasis: "shipping features end to end: UI, APIs, data and the seams between them" },
  },
  {
    id: "ml",
    label: "ML Engineer",
    blurb: "ML fundamentals, models from scratch, evaluation",
    keywords: ["machine learning", "ml", "ai", "deep learning", "nlp", "computer vision", "applied scientist", "research engineer", "research scientist", "llm", "mlops"],
    core: ["ml", "python", "pytorch", "math", "statistics", "data-structures", "algorithms", "system-design", "nlp", "numpy", "probability"],
    related: ["tensorflow", "scikit-learn", "pandas", "computer-vision", "data", "docker", "cloud", "rest-api", "fastapi", "concurrency"],
    itemMix: { coding: 35, mcq: 25, conceptual: 40 },
    codingTopics: { "ml-metrics": 3, "ml-clustering": 2.5, "ml-numeric": 3, "text-processing": 2, "heap-topk": 1.5, "prefix-sums": 1, "hash-counting": 1, "shortest-path": 0.3, "tree-dp": 0.3, "math-counting": 0.3 },
    mcqCategories: { ml: 4, statistics: 2, dsa: 1 },
    practiceTopics: ["ml-fundamentals", "ml-coding", "deep-learning", "ml-evaluation", "statistics", "arrays-hashing", "heaps"],
    exampleConcepts: ["bias–variance trade-off", "regularization", "how transformers use attention", "evaluation, leakage and validation splits", "calibration and class imbalance", "gradient descent and learning rates", "embeddings"],
    keyterms: ["PyTorch", "TensorFlow", "scikit-learn", "NumPy", "pandas", "overfitting", "underfitting", "regularization", "gradient descent", "backpropagation", "precision", "recall", "F1 score", "ROC AUC", "cross-validation", "transformer", "attention", "embeddings", "softmax", "cross-entropy", "k-means", "LLM", "fine-tuning", "batch norm", "dropout"],
    defaultLanguage: "python",
    persona: { interviewer: "a senior machine-learning engineer", emphasis: "ML intuition, sound evaluation, and implementing core algorithms from scratch" },
  },
  {
    id: "data-scientist",
    label: "Data Scientist",
    blurb: "Statistics, experiments, SQL and modelling",
    keywords: ["data scientist", "data science", "data analyst", "analyst", "analytics", "business intelligence", "quantitative analyst", "statistician"],
    core: ["statistics", "probability", "python", "sql", "ml", "pandas", "data", "scikit-learn", "math", "numpy"],
    related: ["databases", "data-structures", "algorithms", "pytorch", "tensorflow", "nlp", "computer-vision", "etl"],
    itemMix: { coding: 25, mcq: 35, conceptual: 40 },
    codingTopics: { "ml-metrics": 3, "hash-counting": 2, "prefix-sums": 1.5, "ml-numeric": 2, "sorting-greedy": 1, "shortest-path": 0.3, "tree-dp": 0.3, "dp-2d": 0.5 },
    mcqCategories: { statistics: 4, ml: 2, quantitative: 1, dbms: 1 },
    practiceTopics: ["statistics", "ml-evaluation", "ml-fundamentals", "sql", "ml-coding", "quantitative"],
    exampleConcepts: ["designing an A/B test", "p-values and confidence intervals", "correlation vs causation", "choosing an evaluation metric", "handling missing data"],
    keyterms: ["p-value", "confidence interval", "A/B test", "hypothesis test", "t-test", "chi-squared", "regression", "logistic regression", "pandas", "SQL", "variance", "standard deviation", "Bayes", "bootstrap", "precision", "recall"],
    defaultLanguage: "python",
    persona: { interviewer: "a senior data scientist", emphasis: "statistical reasoning, experiment design and turning data into decisions" },
  },
  {
    id: "data-engineer",
    label: "Data Engineer",
    blurb: "SQL, pipelines, streaming and data modelling",
    keywords: ["data engineer", "data engineering", "etl", "analytics engineer", "big data", "data platform", "data infrastructure"],
    core: ["sql", "databases", "etl", "python", "distributed-systems", "streaming", "data", "system-design", "scheduling", "kafka"],
    related: ["postgres", "nosql", "cloud", "aws", "gcp", "data-structures", "algorithms", "messaging", "concurrency", "linux", "pandas"],
    itemMix: { coding: 40, mcq: 30, conceptual: 30 },
    codingTopics: { "heap-topk": 2, "hash-counting": 2, "sliding-window": 2, "topological-sort": 2, intervals: 1.5, "heap-scheduling": 1.5 },
    mcqCategories: { dbms: 4, system_design: 2, networks: 1, os: 1 },
    practiceTopics: ["sql", "dbms", "arrays-hashing", "heaps", "graphs", "system-design"],
    exampleConcepts: ["partitioning and file formats", "idempotent pipelines and backfills", "late-arriving data", "batch vs streaming", "data modelling for analytics"],
    keyterms: ["pandas", "Spark", "Airflow", "ETL", "Kafka", "data warehouse", "Snowflake", "BigQuery", "dbt", "partitioning", "Parquet", "PostgreSQL", "window function", "SQL", "CDC", "backfill"],
    defaultLanguage: "python",
    persona: { interviewer: "a senior data engineer", emphasis: "reliable pipelines, SQL fluency and data at scale" },
  },
  {
    id: "devops",
    label: "DevOps / SRE",
    blurb: "Linux, containers, CI/CD and reliability",
    keywords: ["devops", "sre", "site reliability", "reliability", "infrastructure", "infra", "cloud engineer", "platform", "systems engineer", "release engineer", "build engineer"],
    core: ["linux", "containers", "kubernetes", "ci-cd", "networking", "cloud", "operating-systems", "logging", "distributed-systems", "docker", "system-design", "security"],
    related: ["aws", "gcp", "azure", "devops", "go", "python", "concurrency", "databases", "messaging", "git"],
    itemMix: { coding: 25, mcq: 40, conceptual: 35 },
    codingTopics: { "string-scan": 2, simulation: 2, "topological-sort": 2, "heap-scheduling": 1.5, "sliding-window": 1.5, "dp-2d": 0.3, "math-counting": 0.3 },
    mcqCategories: { devops: 4, os: 2, networks: 2 },
    practiceTopics: ["devops", "os", "networks", "system-design", "arrays-hashing", "graphs"],
    exampleConcepts: ["what happens during a Kubernetes rolling update", "designing CI/CD pipelines", "observability: logs, metrics and traces", "incident response", "capacity planning"],
    keyterms: ["Kubernetes", "Docker", "Terraform", "Helm", "Prometheus", "Grafana", "CI/CD", "kubectl", "Ansible", "AWS", "load balancer", "autoscaling", "observability", "Linux", "SLO", "systemd"],
    defaultLanguage: "python",
    persona: { interviewer: "a senior site-reliability engineer", emphasis: "operating systems, networking, automation and keeping services healthy" },
  },
  {
    id: "mobile",
    label: "Mobile Engineer",
    blurb: "App architecture, lifecycles and offline sync",
    keywords: ["mobile", "android", "ios", "flutter", "react native", "app developer", "swift developer", "kotlin developer"],
    core: ["mobile", "oop", "data-structures", "rest-api", "concurrency", "testing", "android", "ios", "kotlin", "swift"],
    related: ["flutter", "react-native", "java", "javascript", "typescript", "algorithms", "databases", "caching", "auth", "networking"],
    itemMix: { coding: 35, mcq: 30, conceptual: 35 },
    codingTopics: { simulation: 2, "hash-counting": 1.5, "stack-matching": 1.5, intervals: 1.5, "heap-topk": 1 },
    mcqCategories: { oop: 3, os: 2, networks: 2, dsa: 1 },
    practiceTopics: ["arrays-hashing", "stacks-queues", "oop", "os", "networks"],
    exampleConcepts: ["app lifecycle and state restoration", "keeping the main thread free", "offline-first sync", "battery and network efficiency", "app architecture patterns"],
    keyterms: ["SwiftUI", "Jetpack Compose", "Kotlin", "Flutter", "Swift", "React Native", "Android", "iOS", "coroutines", "Xcode", "main thread", "lifecycle"],
    defaultLanguage: "java",
    persona: { interviewer: "a senior mobile engineer", emphasis: "app architecture, responsiveness and robust offline behaviour" },
  },
  {
    id: "security",
    label: "Security Engineer",
    blurb: "AppSec, auth, networks and threat modelling",
    keywords: ["security", "appsec", "cybersecurity", "penetration", "infosec"],
    core: ["security", "auth", "networking", "operating-systems", "linux", "system-design", "cloud"],
    related: ["python", "c", "cpp", "go", "databases", "containers", "distributed-systems"],
    itemMix: { coding: 30, mcq: 35, conceptual: 35 },
    codingTopics: { "string-scan": 2, "hash-counting": 2, "sliding-window": 1.5, bitmask: 1.5, "graph-traversal": 1 },
    mcqCategories: { networks: 3, os: 2, web: 2 },
    practiceTopics: ["networks", "os", "web", "arrays-hashing", "system-design"],
    exampleConcepts: ["threat modelling a login flow", "storing passwords safely", "TLS handshakes", "common web vulnerabilities", "least privilege"],
    keyterms: ["OAuth", "JWT", "XSS", "CSRF", "SQL injection", "TLS", "hashing", "salt", "bcrypt", "zero trust", "OWASP", "RBAC"],
    defaultLanguage: "python",
    persona: { interviewer: "a senior security engineer", emphasis: "attacker mindset, secure defaults and sound fundamentals" },
  },
];

const PRESETS_BY_ID = new Map(ROLE_PRESETS.map((p) => [p.id, p]));
export const ROLE_IDS = ROLE_PRESETS.map((p) => p.id);
export const DEFAULT_ROLE_ID: RoleId = "swe";

export function isRoleId(s: unknown): s is RoleId {
  return typeof s === "string" && PRESETS_BY_ID.has(s as RoleId);
}

export function rolePreset(id: RoleId | string | null | undefined): RolePreset {
  return PRESETS_BY_ID.get(id as RoleId) ?? PRESETS_BY_ID.get(DEFAULT_ROLE_ID)!;
}

/**
 * Best preset for a free-text role ("Senior ML Engineer", "react dev"). Whole-word keyword matches; longer
 * (more specific) phrases win; specialised roles beat the generic "engineer/developer" catch-all.
 */
export function matchRolePreset(freeText: string | null | undefined): RoleId {
  const role = ` ${(freeText ?? "").toLowerCase().replace(/[^a-z0-9+#./-]+/g, " ").trim()} `;
  if (role.trim() === "") return DEFAULT_ROLE_ID;
  let best: { id: RoleId; score: number } | null = null;
  for (const p of ROLE_PRESETS) {
    for (const kw of p.keywords) {
      const re = new RegExp(`(?:^|[^a-z0-9])${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^a-z0-9])`);
      if (!re.test(role)) continue;
      const score = kw.length + (p.id === DEFAULT_ROLE_ID ? 0 : 100);
      if (!best || score > best.score) best = { id: p.id, score };
    }
  }
  return best?.id ?? DEFAULT_ROLE_ID;
}

// ───────────────────────────── practice topics ─────────────────────────────

export type PracticeTopicGroup = "Algorithms" | "CS fundamentals" | "Machine learning" | "Web & systems" | "Aptitude";

export interface PracticeTopic {
  id: PracticeTopicId;
  label: string;
  group: PracticeTopicGroup;
  /** which question types this topic can produce */
  kinds: ItemKind[];
  /** canonical tags (selection similarity / pool matching) */
  tags: Tag[];
  /** coding: generator catalog topic ids */
  codingTopics?: string[];
  /** mcq: categories */
  mcqCategories?: McqCategory[];
  /** conceptual: what to ask about */
  concepts?: string[];
}

export type PracticeTopicId =
  | "arrays-hashing"
  | "two-pointers-window"
  | "stacks-queues"
  | "binary-search"
  | "heaps"
  | "trees"
  | "graphs"
  | "dp"
  | "intervals-greedy"
  | "math-bits"
  | "os"
  | "dbms"
  | "sql"
  | "networks"
  | "oop"
  | "system-design"
  | "web"
  | "devops"
  | "ml-fundamentals"
  | "ml-coding"
  | "ml-evaluation"
  | "deep-learning"
  | "statistics"
  | "quantitative"
  | "logical"
  | "verbal";

export const PRACTICE_TOPICS: PracticeTopic[] = [
  { id: "arrays-hashing", label: "Arrays & hashing", group: "Algorithms", kinds: ["coding", "mcq"], tags: ["arrays", "hashing"], codingTopics: ["hash-counting", "hash-complement", "prefix-sums", "string-scan"], mcqCategories: ["dsa"] },
  { id: "two-pointers-window", label: "Two pointers & sliding window", group: "Algorithms", kinds: ["coding"], tags: ["two-pointers", "sliding-window"], codingTopics: ["two-pointers", "sliding-window"] },
  { id: "stacks-queues", label: "Stacks & queues", group: "Algorithms", kinds: ["coding", "mcq"], tags: ["stack", "queue"], codingTopics: ["stack-matching", "monotonic-stack", "simulation"], mcqCategories: ["dsa"] },
  { id: "binary-search", label: "Binary search", group: "Algorithms", kinds: ["coding"], tags: ["binary-search"], codingTopics: ["binary-search", "binary-search-answer"] },
  { id: "heaps", label: "Heaps & scheduling", group: "Algorithms", kinds: ["coding", "mcq"], tags: ["heap"], codingTopics: ["heap-topk", "heap-scheduling"], mcqCategories: ["dsa"] },
  { id: "trees", label: "Trees", group: "Algorithms", kinds: ["coding", "mcq"], tags: ["trees"], codingTopics: ["tree-dp"], mcqCategories: ["dsa"] },
  { id: "graphs", label: "Graphs", group: "Algorithms", kinds: ["coding", "mcq"], tags: ["graphs"], codingTopics: ["grid-bfs", "graph-traversal", "topological-sort", "shortest-path", "union-find"], mcqCategories: ["dsa"] },
  { id: "dp", label: "Dynamic programming", group: "Algorithms", kinds: ["coding", "mcq"], tags: ["dp"], codingTopics: ["dp-1d", "dp-2d", "tree-dp"], mcqCategories: ["dsa"] },
  { id: "intervals-greedy", label: "Intervals & greedy", group: "Algorithms", kinds: ["coding"], tags: ["intervals", "greedy", "sorting"], codingTopics: ["intervals", "sorting-greedy"] },
  { id: "math-bits", label: "Math & bits", group: "Algorithms", kinds: ["coding"], tags: ["math", "bit-manipulation"], codingTopics: ["bitmask", "math-counting"] },
  { id: "os", label: "Operating systems", group: "CS fundamentals", kinds: ["mcq", "conceptual"], tags: ["operating-systems", "concurrency"], mcqCategories: ["os"], concepts: ["processes vs threads", "deadlocks", "virtual memory and paging", "scheduling", "synchronization primitives"] },
  { id: "dbms", label: "Databases", group: "CS fundamentals", kinds: ["mcq", "conceptual"], tags: ["databases", "sql"], mcqCategories: ["dbms"], concepts: ["indexes", "transactions and isolation levels", "normalization", "SQL vs NoSQL", "query planning"] },
  { id: "sql", label: "SQL", group: "CS fundamentals", kinds: ["mcq", "conceptual"], tags: ["sql", "databases"], mcqCategories: ["dbms"], concepts: ["joins", "GROUP BY and HAVING", "window functions", "query optimisation"] },
  { id: "networks", label: "Networking", group: "CS fundamentals", kinds: ["mcq", "conceptual"], tags: ["networking"], mcqCategories: ["networks"], concepts: ["TCP vs UDP", "what happens when you type a URL", "DNS", "TLS", "HTTP caching"] },
  { id: "oop", label: "OOP & design", group: "CS fundamentals", kinds: ["mcq", "conceptual"], tags: ["oop"], mcqCategories: ["oop"], concepts: ["SOLID principles", "composition vs inheritance", "common design patterns", "interfaces and polymorphism"] },
  { id: "system-design", label: "System design", group: "Web & systems", kinds: ["mcq", "conceptual"], tags: ["system-design", "distributed-systems", "caching"], mcqCategories: ["system_design"], concepts: ["designing a URL shortener", "caching strategies", "rate limiting", "sharding and replication", "message queues"] },
  { id: "web", label: "Web & JavaScript", group: "Web & systems", kinds: ["mcq", "conceptual"], tags: ["frontend", "javascript", "react"], mcqCategories: ["web"], concepts: ["the event loop", "React rendering", "browser caching", "CORS and CSRF", "web performance"] },
  { id: "devops", label: "DevOps & cloud", group: "Web & systems", kinds: ["mcq", "conceptual"], tags: ["devops", "containers", "kubernetes", "ci-cd", "cloud"], mcqCategories: ["devops"], concepts: ["containers vs VMs", "Kubernetes deployments", "CI/CD pipelines", "observability", "infrastructure as code"] },
  { id: "ml-fundamentals", label: "ML fundamentals", group: "Machine learning", kinds: ["mcq", "conceptual"], tags: ["ml", "statistics"], mcqCategories: ["ml"], concepts: ["bias–variance trade-off", "regularization", "gradient descent", "decision trees and ensembles", "feature engineering"] },
  { id: "ml-coding", label: "ML from scratch", group: "Machine learning", kinds: ["coding"], tags: ["ml", "math"], codingTopics: ["ml-metrics", "ml-clustering", "ml-numeric", "text-processing"] },
  { id: "ml-evaluation", label: "Evaluation & metrics", group: "Machine learning", kinds: ["mcq", "conceptual", "coding"], tags: ["ml", "statistics"], mcqCategories: ["ml"], codingTopics: ["ml-metrics"], concepts: ["precision vs recall", "ROC AUC", "data leakage", "cross-validation", "class imbalance"] },
  { id: "deep-learning", label: "Deep learning & LLMs", group: "Machine learning", kinds: ["mcq", "conceptual"], tags: ["ml", "nlp", "pytorch"], mcqCategories: ["ml"], concepts: ["backpropagation", "attention and transformers", "embeddings", "fine-tuning vs prompting", "normalization and dropout"] },
  { id: "statistics", label: "Statistics & probability", group: "Machine learning", kinds: ["mcq", "conceptual"], tags: ["statistics", "probability"], mcqCategories: ["statistics"], concepts: ["hypothesis testing", "confidence intervals", "A/B testing", "Bayes' theorem", "distributions"] },
  { id: "quantitative", label: "Quantitative aptitude", group: "Aptitude", kinds: ["mcq"], tags: ["quantitative", "math"], mcqCategories: ["quantitative"] },
  { id: "logical", label: "Logical reasoning", group: "Aptitude", kinds: ["mcq"], tags: ["logical"], mcqCategories: ["logical"] },
  { id: "verbal", label: "Verbal ability", group: "Aptitude", kinds: ["mcq"], tags: ["verbal"], mcqCategories: ["verbal"] },
];

const TOPICS_BY_ID = new Map(PRACTICE_TOPICS.map((t) => [t.id, t]));

export function practiceTopic(id: string): PracticeTopic | null {
  return TOPICS_BY_ID.get(id as PracticeTopicId) ?? null;
}

export function isPracticeTopicId(s: unknown): s is PracticeTopicId {
  return typeof s === "string" && TOPICS_BY_ID.has(s as PracticeTopicId);
}

/** Topics usable for a question type given the selection (empty selection = the role's defaults). */
export function topicsFor(kind: ItemKind, selected: string[], roleId: RoleId): PracticeTopic[] {
  const ids = selected.length ? selected : rolePreset(roleId).practiceTopics;
  return ids.map((id) => practiceTopic(id)).filter((t): t is PracticeTopic => t != null && t.kinds.includes(kind));
}
