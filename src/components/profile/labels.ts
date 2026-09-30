import type { SkillCategory } from "@/lib/types";

/** Human labels for canonical tags (client-safe). */
const TAG_LABELS: Record<string, string> = {
  python: "Python", javascript: "JavaScript", typescript: "TypeScript", java: "Java", cpp: "C++", c: "C", go: "Go",
  rust: "Rust", kotlin: "Kotlin", swift: "Swift", csharp: "C#", php: "PHP", ruby: "Ruby", sql: "SQL",
  backend: "Backend", frontend: "Frontend", fullstack: "Full-stack", mobile: "Mobile", data: "Data",
  ml: "Machine learning", devops: "DevOps", cloud: "Cloud", security: "Security", systems: "Systems",
  embedded: "Embedded", games: "Games", "rest-api": "REST APIs", graphql: "GraphQL", microservices: "Microservices",
  databases: "Databases", nosql: "NoSQL", caching: "Caching", messaging: "Messaging", concurrency: "Concurrency",
  "distributed-systems": "Distributed systems", "system-design": "System design", networking: "Networking",
  "operating-systems": "Operating systems", oop: "Object-oriented design", testing: "Testing", "ci-cd": "CI/CD",
  containers: "Containers", auth: "Authentication", payments: "Payments", search: "Search", streaming: "Streaming",
  etl: "ETL", logging: "Observability", "rate-limiting": "Rate limiting", scheduling: "Scheduling", react: "React",
  nextjs: "Next.js", vue: "Vue", angular: "Angular", nodejs: "Node.js", express: "Express", django: "Django",
  flask: "Flask", fastapi: "FastAPI", spring: "Spring", postgres: "PostgreSQL", mysql: "MySQL", mongodb: "MongoDB",
  redis: "Redis", kafka: "Kafka", aws: "AWS", gcp: "Google Cloud", azure: "Azure", docker: "Docker",
  kubernetes: "Kubernetes", linux: "Linux", git: "Git", pandas: "pandas", numpy: "NumPy", pytorch: "PyTorch",
  tensorflow: "TensorFlow", "scikit-learn": "scikit-learn", nlp: "NLP", "computer-vision": "Computer vision",
  "html-css": "HTML & CSS", "web-performance": "Web performance", android: "Android", ios: "iOS", flutter: "Flutter",
  "react-native": "React Native", "data-structures": "Data structures", algorithms: "Algorithms", arrays: "Arrays",
  strings: "Strings", hashing: "Hashing", "two-pointers": "Two pointers", "sliding-window": "Sliding window",
  stack: "Stacks", queue: "Queues", "linked-list": "Linked lists", trees: "Trees", graphs: "Graphs", heap: "Heaps",
  "binary-search": "Binary search", sorting: "Sorting", greedy: "Greedy algorithms", dp: "Dynamic programming",
  recursion: "Recursion", "bit-manipulation": "Bit manipulation", intervals: "Intervals", "prefix-sum": "Prefix sums",
  math: "Math", probability: "Probability", statistics: "Statistics", quantitative: "Quantitative aptitude",
  logical: "Logical reasoning", verbal: "Verbal ability",
};

export function tagLabel(tag: string): string {
  return TAG_LABELS[tag] ?? tag.replace(/-/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

export const CATEGORY_ORDER: SkillCategory[] = ["language", "framework", "database", "cloud", "tool", "concept", "other"];

export const CATEGORY_LABELS: Record<SkillCategory, string> = {
  language: "Languages",
  framework: "Frameworks & libraries",
  database: "Databases",
  cloud: "Cloud",
  tool: "Tools",
  concept: "Concepts",
  other: "Other",
};

export const LEVEL_HINTS: Record<string, string> = {
  student: "Still studying",
  new_grad: "Graduating or just graduated",
  junior: "1–2 years of work",
  mid: "3–5 years of work",
  senior: "5+ years of work",
};

export const ACCEPTED_EXTENSIONS = ["pdf", "docx", "txt", "md", "png", "jpg", "jpeg", "webp"];
export const ACCEPT_ATTR =
  ".pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown,image/png,image/jpeg,image/webp";
export const ACCEPT_ATTR_TEXT =
  ".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown";
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** Client-side pre-check so obvious mistakes fail instantly (the server validates again). */
export function validateResumeFile(file: File): string | null {
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (ext === "doc") return "Legacy .doc files aren't supported. Save it as .docx or export a PDF.";
  if (!ACCEPTED_EXTENSIONS.includes(ext) && !/^(application\/pdf|text\/|image\/(png|jpeg|webp))/.test(file.type)) {
    return "Upload a PDF, DOCX, TXT or Markdown file, or a PNG/JPG image.";
  }
  if (file.size === 0) return "That file is empty.";
  if (file.size > MAX_UPLOAD_BYTES) return `That file is ${formatBytes(file.size)} — the limit is 5 MB.`;
  return null;
}
