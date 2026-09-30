import "server-only";
import type { Tag } from "@/lib/tags";
import type { Difficulty, McqCategory } from "@/lib/types";

/** Algorithmic cores for generated coding problems (the story comes from the candidate's resume). */
export interface CodingTopic {
  id: string;
  /** what the LLM is asked to build the problem around */
  brief: string;
  difficulties: Difficulty[];
  /** canonical DSA tags this topic exercises (also used to bias by focus tags) */
  tags: Tag[];
  /**
   * Implementation-style ("build the algorithm from its definition"): there is no asymptotically slower
   * brute force, so verification cross-checks the reference against an independent naive implementation
   * and skips the "a naive solution must time out on the largest test" rule.
   */
  implementation?: boolean;
  /** real-valued answers, compared token-wise with FLOAT_CHECKER (default: exact) */
  float?: boolean;
  /** role-specific: only picked when the role preset weights it or a practice topic asks for it */
  specialized?: boolean;
}

/** Tolerance for real-valued answers printed with 6 decimals (rounding at the last digit stays inside). */
export const FLOAT_CHECKER = { kind: "float", absTol: 1e-5, relTol: 1e-6 } as const;

export const CODING_TOPICS: CodingTopic[] = [
  {
    id: "hash-counting",
    brief: "Hash map counting / frequency bookkeeping (a single pass with a dictionary, maybe a second pass)",
    difficulties: [1, 2],
    tags: ["hashing", "arrays"],
  },
  {
    id: "string-scan",
    brief: "Linear string processing (parsing tokens, run lengths, character classes, grouping)",
    difficulties: [1, 2],
    tags: ["strings"],
  },
  {
    id: "simulation",
    brief: "Careful simulation of a simple process with a queue or counters (exact rules, O(n) or O(n log n))",
    difficulties: [1, 2],
    tags: ["queue", "arrays"],
  },
  {
    id: "prefix-sums",
    brief: "Prefix sums / difference arrays answering many range queries or range updates",
    difficulties: [2, 3],
    tags: ["prefix-sum", "arrays"],
  },
  {
    id: "two-pointers",
    brief: "Two pointers over a sorted array or two sorted sequences (pairs, merging, partitioning)",
    difficulties: [2, 3],
    tags: ["two-pointers", "sorting", "arrays"],
  },
  {
    id: "hash-complement",
    brief: "Hashing with prefix state (count subarrays / pairs satisfying a condition via a hash map of prefix values)",
    difficulties: [2, 3, 4],
    tags: ["hashing", "prefix-sum"],
  },
  {
    id: "sliding-window",
    brief: "Variable-size sliding window maintaining an invariant (counts, distinct values, or a sum bound)",
    difficulties: [2, 3, 4],
    tags: ["sliding-window", "two-pointers", "hashing"],
  },
  {
    id: "stack-matching",
    brief: "Stack-based matching / undo processing (nested structure, cancellations, collapsing adjacent items)",
    difficulties: [1, 2, 3],
    tags: ["stack", "strings"],
  },
  {
    id: "monotonic-stack",
    brief: "Monotonic stack (next greater/smaller element style spans, or areas/contributions of each element)",
    difficulties: [3, 4],
    tags: ["stack", "arrays"],
  },
  {
    id: "sorting-greedy",
    brief: "Sort then greedy (exchange argument: order jobs/requests to optimize a total or count)",
    difficulties: [2, 3],
    tags: ["sorting", "greedy"],
  },
  {
    id: "intervals",
    brief: "Intervals: sort by endpoints then sweep (merging, max overlap, minimum removals or resources)",
    difficulties: [2, 3, 4],
    tags: ["intervals", "sorting", "greedy"],
  },
  {
    id: "binary-search",
    brief: "Binary search on a sorted array (lower/upper bounds answering many queries)",
    difficulties: [2, 3],
    tags: ["binary-search", "sorting"],
  },
  {
    id: "binary-search-answer",
    brief: "Binary search on the answer with a greedy feasibility check (minimize the maximum / maximize the minimum)",
    difficulties: [3, 4, 5],
    tags: ["binary-search", "greedy"],
  },
  {
    id: "heap-topk",
    brief: "Heap / priority queue: top-k, k-way merge, or repeatedly taking the best available item",
    difficulties: [2, 3, 4],
    tags: ["heap", "greedy"],
  },
  {
    id: "heap-scheduling",
    brief: "Event-driven scheduling with a heap (tasks with release times/deadlines/durations on limited workers)",
    difficulties: [3, 4, 5],
    tags: ["heap", "scheduling", "greedy"],
  },
  {
    id: "grid-bfs",
    brief: "BFS on a grid (shortest steps, multi-source spread, or flood fill with blocked cells)",
    difficulties: [3, 4],
    tags: ["graphs", "queue"],
  },
  {
    id: "graph-traversal",
    brief: "Graph BFS/DFS on an explicit edge list (components, reachability, cycle detection, bipartiteness)",
    difficulties: [3, 4],
    tags: ["graphs"],
  },
  {
    id: "topological-sort",
    brief: "Topological ordering of a DAG (dependency ordering, earliest completion times, detecting cycles)",
    difficulties: [3, 4, 5],
    tags: ["graphs", "sorting"],
  },
  {
    id: "shortest-path",
    brief: "Weighted shortest paths with Dijkstra (possibly with a twist such as a state dimension or constraint)",
    difficulties: [4, 5],
    tags: ["graphs", "heap"],
  },
  {
    id: "union-find",
    brief: "Disjoint set union (merging groups online, counting components, Kruskal-style minimum cost)",
    difficulties: [3, 4, 5],
    tags: ["graphs", "data-structures"],
  },
  {
    id: "tree-dp",
    brief: "Rooted tree given as a parent array: subtree aggregates / tree DP computed iteratively",
    difficulties: [3, 4, 5],
    tags: ["trees", "dp"],
  },
  {
    id: "dp-1d",
    brief: "1D dynamic programming over a sequence (choose/skip, partitioning, minimum cost to reach the end)",
    difficulties: [3, 4],
    tags: ["dp", "arrays"],
  },
  {
    id: "dp-2d",
    brief: "2D dynamic programming (two sequences, grid paths with rules, or knapsack-style capacity)",
    difficulties: [4, 5],
    tags: ["dp"],
  },
  {
    id: "bitmask",
    brief: "Bit manipulation (XOR properties, subset masks, or counting bits across numbers)",
    difficulties: [2, 3, 4],
    tags: ["bit-manipulation", "math"],
  },
  {
    id: "math-counting",
    brief: "Number theory / combinatorial counting with modular arithmetic (answer modulo 10^9+7)",
    difficulties: [3, 4, 5],
    tags: ["math"],
  },
  // ── machine learning from scratch (pure standard-library Python: no numpy in the reference, none needed by candidates)
  {
    id: "ml-metrics",
    brief:
      "Evaluation metrics computed from scratch over integer labels/scores/boxes, with exact output: a confusion matrix, " +
      "precision / recall / F1 printed as reduced fractions p/q (define 0/0 explicitly), ROC AUC by rank counting over " +
      "positive–negative pairs (ties count one half, printed as a reduced fraction), or IoU / greedy non-maximum suppression " +
      "on integer boxes with exact tie-breaks (compare areas by cross-multiplication, never with floats)",
    difficulties: [1, 2, 3],
    tags: ["ml", "statistics", "math", "sorting"],
    implementation: true,
    specialized: true,
  },
  {
    id: "ml-clustering",
    brief:
      "Clustering / nearest neighbours implemented from scratch on integer points with fully deterministic rules: k-means " +
      "with a stated initialisation (e.g. the first k points), a stated number of iterations or until no label changes, " +
      "nearest centroid by squared Euclidean distance compared EXACTLY (centroids are sum/count — cross-multiply or use " +
      "fractions.Fraction), ties to the smaller cluster index, empty clusters keep their centroid; or k-nearest-neighbour " +
      "classification with distance ties broken by the smaller point index and vote ties by the smallest label. Output labels.",
    difficulties: [2, 3, 4],
    tags: ["ml", "math", "sorting", "arrays"],
    implementation: true,
    specialized: true,
  },
  {
    id: "text-processing",
    brief:
      "Text processing for NLP from scratch on lowercase word tokens: tokenisation rules, n-gram counting, a vocabulary with " +
      "a frequency cut-off, TF-IDF style ranking of documents with integer or reduced-fraction scores (define the formula " +
      "exactly; no logarithms unless the output stays exact), or byte-pair-encoding merge steps (most frequent adjacent pair, " +
      "ties by lexicographically smallest pair). Exact string / integer output.",
    difficulties: [1, 2, 3, 4],
    tags: ["strings", "hashing", "nlp", "ml"],
    implementation: true,
    specialized: true,
  },
  {
    id: "ml-numeric",
    brief:
      "Numerical ML building blocks with REAL-valued output, implemented from scratch with the math module: numerically stable " +
      "softmax / log-sum-exp, a fixed number of batch gradient-descent steps for linear or logistic regression (state the " +
      "initial weights, learning rate and exact update rule), scaled dot-product attention for small matrices, or Welford's " +
      "running mean / variance over a stream. Well-conditioned inputs (small integers or decimals with ≤ 3 digits after the point).",
    difficulties: [2, 3, 4],
    tags: ["ml", "math", "statistics", "arrays"],
    implementation: true,
    float: true,
    specialized: true,
  },
];

const TOPICS_BY_ID = new Map(CODING_TOPICS.map((t) => [t.id, t]));

export function codingTopic(id: string | null | undefined): CodingTopic | null {
  return id ? (TOPICS_BY_ID.get(id) ?? null) : null;
}

export const DIFFICULTY_BRIEF: Record<Difficulty, string> = {
  1: "easy — a warm-up: one straightforward idea (a single pass with a hash map or counters), solvable in 10–15 minutes",
  2: "easy-medium — needs one standard technique applied cleanly (sorting, two pointers, prefix sums, a stack), 15–20 minutes",
  3: "medium — a typical OA medium: brute force is obvious but too slow; needs one key insight or the right data structure, 25–35 minutes",
  4: "medium-hard — combines two ideas or needs a careful DP/graph formulation with tricky edge cases, 35–45 minutes",
  5: "hard — a non-obvious insight plus an advanced technique; strong candidates need 45+ minutes",
};

/** Domain scenario ideas per canonical tag, used to flavor problem stories. */
export const DOMAIN_SCENARIOS: Partial<Record<Tag, string[]>> = {
  backend: [
    "API request logs and per-client rate limiting windows",
    "a job queue with retries and backoff",
    "request latency tracking across services",
    "session expiry and token refresh bookkeeping",
  ],
  "rest-api": ["API gateway routing and request quotas", "pagination cursors over sorted records"],
  microservices: ["a service dependency graph and deployment order", "tracing spans across services"],
  "distributed-systems": ["replica lag and quorum acknowledgements", "partition assignment across brokers"],
  databases: ["index range scans over sorted keys", "transaction conflicts on row locks", "query batching"],
  sql: ["join ordering and row counts", "grouping and aggregating order records"],
  postgres: ["row-level lock waits between transactions", "vacuum and dead-tuple cleanup windows"],
  mongodb: ["document versioning and change streams"],
  nosql: ["key-value partitions and hot keys"],
  caching: ["cache eviction under a capacity limit", "TTL expiry of cached entries", "cache hit-rate windows"],
  redis: ["token-bucket rate limiting with Redis counters", "leaderboards backed by sorted sets"],
  messaging: ["consumer offsets and message redelivery", "ordering guarantees per partition"],
  kafka: ["consumer group lag across partitions", "deduplicating events by idempotency key"],
  streaming: ["windowed aggregates over an event stream", "late events and watermarks"],
  logging: ["log aggregation by request id", "error-burst detection in logs"],
  "rate-limiting": ["sliding-window rate limiting per user", "burst budgets for API keys"],
  scheduling: ["cron-like job scheduling on limited workers", "batch windows for nightly jobs"],
  payments: ["transaction reconciliation between ledgers", "fraud velocity checks on card payments"],
  auth: ["permission inheritance in a role tree", "login attempt lockout windows"],
  security: ["suspicious login detection windows", "firewall rule interval overlaps"],
  search: ["autocomplete ranking by prefix", "merging posting lists of an inverted index"],
  ml: [
    "sliding-window accuracy over a model's predictions",
    "detecting label drift between batches",
    "scheduling training jobs on GPUs",
    "deduplicating near-identical training samples",
    "evaluating a spam classifier before launch",
    "clustering user embeddings for a recommendation feed",
    "a feature store serving training batches",
  ],
  nlp: [
    "token frequency analysis over reviews",
    "tokenization and vocabulary pruning",
    "ranking support articles for a search query",
    "building a subword vocabulary for a chatbot",
  ],
  "computer-vision": [
    "bounding boxes and overlapping detections on a frame grid",
    "pixel regions in a segmentation mask",
    "post-processing an object detector's boxes",
  ],
  statistics: ["A/B test result dashboards", "anomaly thresholds on metric streams", "survey response aggregation"],
  probability: ["simulating queue arrivals", "estimating click-through rates"],
  data: ["ETL deduplication of records", "time-series anomaly windows", "joining event streams by key"],
  etl: ["pipeline stage dependencies", "backfilling missing daily partitions"],
  frontend: [
    "a component tree and re-render propagation",
    "debouncing and batching UI events",
    "undo/redo history in an editor",
    "layout of overlapping boxes on a timeline",
  ],
  react: ["component tree prop propagation", "virtualized list windows"],
  "web-performance": ["resource loading waterfalls", "frame budgets and dropped frames"],
  mobile: ["offline sync queue with conflicts", "battery usage windows", "notification batching"],
  devops: ["deployment rollouts across regions", "alert deduplication", "autoscaling decisions from metrics"],
  cloud: ["VM placement on hosts with capacity", "cost optimization of reserved instances"],
  kubernetes: ["pod scheduling onto nodes", "rolling update waves"],
  containers: ["image layer caching", "container restart backoff"],
  "ci-cd": ["build pipeline stage dependencies", "flaky test detection across runs"],
  networking: ["packet reordering buffers", "routing hops between data centers"],
  games: ["leaderboards and matchmaking brackets", "grid movement on a game map"],
  embedded: ["sensor reading windows", "fixed-size ring buffers"],
  systems: ["memory block allocation", "page replacement"],
};

export const GENERIC_SCENARIOS = [
  "an e-commerce order pipeline",
  "a ride-sharing dispatch system",
  "a file-sync service",
  "a food-delivery platform",
  "a ticket booking system",
  "a social feed ranking service",
];

export const MCQ_CATEGORY_BRIEF: Record<McqCategory, string> = {
  quantitative:
    "quantitative aptitude as in campus OAs (percentages, ratios, profit and loss, time-speed-distance, time and work, averages, mixtures, simple/compound interest, permutations and combinations, probability). Exact numeric answer.",
  logical:
    "logical reasoning as in campus OAs (number/letter series, coding-decoding, blood relations, direction sense, seating arrangement, ordering/ranking puzzles, syllogisms). Exactly one answer follows.",
  verbal:
    "verbal ability (sentence correction, vocabulary in context, fill in the blank, para-jumble logic, short reading comprehension). Exactly one answer is correct by standard English usage.",
  dbms: "DBMS / SQL (normalization, keys, joins, indexing, transactions, isolation levels, locking, query semantics)",
  os: "operating systems (processes vs threads, scheduling, synchronization, deadlocks, memory management, paging, file systems)",
  networks: "computer networks (TCP/UDP, HTTP, DNS, TLS, IP addressing and subnetting, congestion control, sockets, load balancing)",
  oop: "object-oriented programming (encapsulation, inheritance, polymorphism, interfaces, SOLID, design patterns, language semantics)",
  dsa: "data structures and algorithms (complexity analysis, hashing, trees, heaps, graphs, sorting, dynamic programming — reading a short code snippet is fine)",
  web: "web development (HTTP semantics, browsers, JavaScript semantics, event loop, CSS, React rendering, caching, security such as CORS/XSS/CSRF)",
  ml:
    "machine learning as asked in ML engineer screens: bias/variance and regularization (L1 vs L2, dropout, early stopping), gradient descent and learning rates, loss functions (cross-entropy, MSE, hinge), trees and ensembles (bagging vs boosting), evaluation (precision/recall/F1, ROC vs PR AUC, calibration, cross-validation, leakage, class imbalance), neural networks (backpropagation, vanishing gradients, batch norm), attention/transformers and embeddings. Either a short computation from given numbers (e.g. precision from a confusion matrix) or a scenario judgement with exactly one defensible answer — never an opinion question.",
  statistics:
    "statistics and probability for data work: distributions (binomial, Poisson, normal), expectation and variance, conditional probability and Bayes' theorem, hypothesis tests and p-values (what they do and do not mean), confidence intervals, statistical power and sample size intuition, A/B testing pitfalls (peeking, multiple comparisons, novelty effects), correlation vs causation. Exact numeric answer where computed (fractions or at most 3 decimals).",
  system_design:
    "system design fundamentals: caching strategies (cache-aside, write-through, eviction, invalidation), load balancing, sharding and replication, consistency models (strong vs eventual, quorums), queues and back-pressure, idempotency and retries, rate limiting algorithms, CDNs, and back-of-the-envelope capacity estimates with round numbers. A concrete scenario where exactly one option is the right design choice.",
  devops:
    "DevOps / SRE: Linux processes, signals and permissions, containers vs VMs, Docker image layers, Kubernetes objects (Deployment, Service, probes, rolling updates, resource limits), CI/CD pipelines, infrastructure as code, observability (logs, metrics, traces), SLIs/SLOs and error budgets, incident response. A concrete operational scenario with exactly one correct answer (state the tool/version when behaviour depends on it).",
};

/** Canonical tags that make each MCQ category relevant to a candidate. */
export const MCQ_CATEGORY_TAGS: Record<McqCategory, Tag[]> = {
  quantitative: ["quantitative", "math", "probability", "statistics"],
  logical: ["logical"],
  verbal: ["verbal"],
  dbms: ["databases", "sql", "postgres", "mysql", "mongodb", "nosql", "redis", "backend"],
  os: ["operating-systems", "linux", "concurrency", "systems", "embedded", "c", "cpp", "rust", "go"],
  networks: ["networking", "distributed-systems", "rest-api", "microservices", "cloud", "devops", "security"],
  oop: ["oop", "java", "cpp", "csharp", "kotlin", "spring", "android"],
  dsa: ["data-structures", "algorithms", "python", "cpp", "java"],
  web: ["frontend", "react", "nextjs", "vue", "angular", "html-css", "javascript", "typescript", "nodejs", "web-performance"],
  ml: ["ml", "pytorch", "tensorflow", "scikit-learn", "nlp", "computer-vision", "numpy", "pandas"],
  statistics: ["statistics", "probability", "math", "data"],
  system_design: ["system-design", "distributed-systems", "caching", "microservices", "backend"],
  devops: ["devops", "containers", "docker", "kubernetes", "ci-cd", "cloud", "linux", "aws", "gcp", "azure"],
};

/** Tags every MCQ of a category gets, so pool matching works even when the LLM tags sparsely. */
export const MCQ_CATEGORY_BASE_TAGS: Record<McqCategory, Tag[]> = {
  quantitative: ["quantitative", "math"],
  logical: ["logical"],
  verbal: ["verbal"],
  dbms: ["databases", "sql"],
  os: ["operating-systems"],
  networks: ["networking"],
  oop: ["oop"],
  dsa: ["data-structures", "algorithms"],
  web: ["frontend"],
  ml: ["ml"],
  statistics: ["statistics", "probability"],
  system_design: ["system-design"],
  devops: ["devops"],
};

export const CS_MCQ_CATEGORIES: McqCategory[] = ["dsa", "dbms", "os", "networks", "oop", "web"];
