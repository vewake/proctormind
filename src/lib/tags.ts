/**
 * Canonical tag vocabulary shared by the resume parser, the question bank and the selection engine.
 * Resume skills are normalized INTO these tags; bank items are tagged WITH these tags;
 * personalization is similarity over these tags. Add new tags here (never ad-hoc strings elsewhere).
 */

export const TAGS = [
  // languages
  "python", "javascript", "typescript", "java", "cpp", "c", "go", "rust", "kotlin", "swift", "csharp", "php", "ruby", "sql",
  // areas
  "backend", "frontend", "fullstack", "mobile", "data", "ml", "devops", "cloud", "security", "systems", "embedded", "games",
  // backend / infra concepts
  "rest-api", "graphql", "microservices", "databases", "nosql", "caching", "messaging", "concurrency",
  "distributed-systems", "system-design", "networking", "operating-systems", "oop", "testing", "ci-cd",
  "containers", "auth", "payments", "search", "streaming", "etl", "logging", "rate-limiting", "scheduling",
  // frameworks / tools
  "react", "nextjs", "vue", "angular", "nodejs", "express", "django", "flask", "fastapi", "spring",
  "postgres", "mysql", "mongodb", "redis", "kafka", "aws", "gcp", "azure", "docker", "kubernetes", "linux", "git",
  "pandas", "numpy", "pytorch", "tensorflow", "scikit-learn", "nlp", "computer-vision", "html-css", "web-performance",
  "android", "ios", "flutter", "react-native",
  // CS / DSA
  "data-structures", "algorithms", "arrays", "strings", "hashing", "two-pointers", "sliding-window", "stack", "queue",
  "linked-list", "trees", "graphs", "heap", "binary-search", "sorting", "greedy", "dp", "recursion", "bit-manipulation",
  "intervals", "prefix-sum", "math", "probability", "statistics",
  // aptitude
  "quantitative", "logical", "verbal",
] as const;

export type Tag = (typeof TAGS)[number];

const TAG_SET = new Set<string>(TAGS);
export function isTag(s: string): s is Tag {
  return TAG_SET.has(s);
}

/**
 * Alias table: lowercase skill/keyword → canonical tags. Keys are matched against normalized
 * skill names (lowercased, punctuation-trimmed). Extend freely.
 */
export const TAG_ALIASES: Record<string, Tag[]> = {
  python: ["python", "backend"],
  "python3": ["python"],
  javascript: ["javascript"],
  js: ["javascript"],
  "es6": ["javascript"],
  typescript: ["typescript", "javascript"],
  ts: ["typescript"],
  java: ["java", "oop"],
  "c++": ["cpp"],
  cpp: ["cpp"],
  c: ["c", "systems"],
  go: ["go", "backend"],
  golang: ["go", "backend"],
  rust: ["rust", "systems"],
  kotlin: ["kotlin", "android", "mobile"],
  swift: ["swift", "ios", "mobile"],
  "c#": ["csharp"],
  csharp: ["csharp"],
  ".net": ["csharp", "backend"],
  php: ["php", "backend"],
  ruby: ["ruby", "backend"],
  rails: ["ruby", "backend", "rest-api"],
  "ruby on rails": ["ruby", "backend", "rest-api"],
  sql: ["sql", "databases"],
  "node": ["nodejs", "javascript", "backend"],
  "node.js": ["nodejs", "javascript", "backend"],
  nodejs: ["nodejs", "javascript", "backend"],
  express: ["express", "nodejs", "backend", "rest-api"],
  "express.js": ["express", "nodejs", "backend", "rest-api"],
  nestjs: ["nodejs", "typescript", "backend", "rest-api"],
  react: ["react", "frontend", "javascript"],
  "react.js": ["react", "frontend", "javascript"],
  reactjs: ["react", "frontend", "javascript"],
  redux: ["react", "frontend"],
  "next.js": ["nextjs", "react", "frontend", "fullstack"],
  nextjs: ["nextjs", "react", "frontend", "fullstack"],
  vue: ["vue", "frontend", "javascript"],
  "vue.js": ["vue", "frontend", "javascript"],
  angular: ["angular", "frontend", "typescript"],
  svelte: ["frontend", "javascript"],
  html: ["html-css", "frontend"],
  css: ["html-css", "frontend"],
  tailwind: ["html-css", "frontend"],
  "tailwind css": ["html-css", "frontend"],
  django: ["django", "python", "backend", "rest-api"],
  flask: ["flask", "python", "backend", "rest-api"],
  fastapi: ["fastapi", "python", "backend", "rest-api"],
  spring: ["spring", "java", "backend", "rest-api"],
  "spring boot": ["spring", "java", "backend", "rest-api", "microservices"],
  "rest": ["rest-api", "backend"],
  "rest api": ["rest-api", "backend"],
  "restful apis": ["rest-api", "backend"],
  graphql: ["graphql", "backend", "rest-api"],
  grpc: ["microservices", "backend", "networking"],
  microservices: ["microservices", "distributed-systems", "backend"],
  postgresql: ["postgres", "sql", "databases"],
  postgres: ["postgres", "sql", "databases"],
  mysql: ["mysql", "sql", "databases"],
  sqlite: ["sql", "databases"],
  "sql server": ["sql", "databases"],
  oracle: ["sql", "databases"],
  mongodb: ["mongodb", "nosql", "databases"],
  mongo: ["mongodb", "nosql", "databases"],
  dynamodb: ["nosql", "databases", "aws"],
  cassandra: ["nosql", "databases", "distributed-systems"],
  firebase: ["nosql", "databases", "cloud"],
  redis: ["redis", "caching", "databases"],
  memcached: ["caching"],
  kafka: ["kafka", "messaging", "streaming", "distributed-systems"],
  rabbitmq: ["messaging", "distributed-systems"],
  elasticsearch: ["search", "databases"],
  aws: ["aws", "cloud", "devops"],
  "amazon web services": ["aws", "cloud"],
  gcp: ["gcp", "cloud"],
  "google cloud": ["gcp", "cloud"],
  azure: ["azure", "cloud"],
  docker: ["docker", "containers", "devops"],
  kubernetes: ["kubernetes", "containers", "devops", "distributed-systems"],
  k8s: ["kubernetes", "containers", "devops"],
  terraform: ["devops", "cloud"],
  jenkins: ["ci-cd", "devops"],
  "github actions": ["ci-cd", "devops"],
  "ci/cd": ["ci-cd", "devops"],
  linux: ["linux", "operating-systems"],
  bash: ["linux"],
  git: ["git"],
  jest: ["testing", "javascript"],
  pytest: ["testing", "python"],
  junit: ["testing", "java"],
  pandas: ["pandas", "python", "data"],
  numpy: ["numpy", "python", "data"],
  "scikit-learn": ["scikit-learn", "ml", "python"],
  sklearn: ["scikit-learn", "ml", "python"],
  pytorch: ["pytorch", "ml", "python"],
  tensorflow: ["tensorflow", "ml", "python"],
  keras: ["tensorflow", "ml", "python"],
  "machine learning": ["ml"],
  "deep learning": ["ml"],
  nlp: ["nlp", "ml"],
  "natural language processing": ["nlp", "ml"],
  "computer vision": ["computer-vision", "ml"],
  opencv: ["computer-vision", "ml"],
  llm: ["nlp", "ml"],
  "data analysis": ["data", "statistics"],
  spark: ["data", "etl", "distributed-systems"],
  airflow: ["etl", "data", "scheduling"],
  tableau: ["data"],
  "power bi": ["data"],
  statistics: ["statistics", "math"],
  android: ["android", "mobile"],
  ios: ["ios", "mobile"],
  flutter: ["flutter", "mobile"],
  "react native": ["react-native", "mobile", "react"],
  oauth: ["auth", "security"],
  jwt: ["auth", "security"],
  stripe: ["payments", "backend"],
  websockets: ["networking", "streaming"],
  "socket.io": ["networking", "streaming", "nodejs"],
  "system design": ["system-design", "distributed-systems"],
  "data structures": ["data-structures", "algorithms"],
  algorithms: ["algorithms", "data-structures"],
  dsa: ["data-structures", "algorithms"],
  "competitive programming": ["algorithms", "data-structures", "math"],
  oop: ["oop"],
  "object oriented programming": ["oop"],
  dbms: ["databases", "sql"],
  "operating systems": ["operating-systems"],
  "computer networks": ["networking"],
  multithreading: ["concurrency"],
  concurrency: ["concurrency"],
};

/** Normalize a free-text skill ("Node.js", "PostgreSQL 14") to canonical tags. */
export function skillToTags(skill: string): Tag[] {
  const key = skill
    .toLowerCase()
    .replace(/\s+\d+(\.\d+)*$/, "") // strip trailing versions: "postgresql 14"
    .replace(/[()]/g, "")
    .trim();
  if (TAG_ALIASES[key]) return TAG_ALIASES[key];
  const kebab = key.replace(/[\s_/]+/g, "-");
  if (isTag(kebab)) return [kebab];
  return [];
}

/** Union of tags for many skills, de-duplicated. */
export function skillsToTags(skills: string[]): Tag[] {
  const out = new Set<Tag>();
  for (const s of skills) for (const t of skillToTags(s)) out.add(t);
  return [...out];
}
