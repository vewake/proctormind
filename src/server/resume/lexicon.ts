import "server-only";
import { TAG_ALIASES, TAGS, isTag, skillToTags, type Tag } from "@/lib/tags";
import type { SkillCategory } from "@/lib/types";

/**
 * Resume lexicon: the dictionary behind heuristic skill extraction (NER) and robust skill → tag
 * normalization. Built from `TAG_ALIASES` + `TAGS` (the shared vocabulary) plus resume-specific
 * phrases below. Every entry maps to canonical tags only.
 */

/** Resume phrases that the shared alias table doesn't cover. Values are canonical tags. */
const EXTRA_ALIASES: Record<string, Tag[]> = {
  // languages & runtimes
  "golang": ["go", "backend"],
  "ecmascript": ["javascript"],
  "html5": ["html-css", "frontend"],
  "css3": ["html-css", "frontend"],
  "sass": ["html-css", "frontend"],
  "scss": ["html-css", "frontend"],
  "shell scripting": ["linux"],
  "powershell": ["devops"],
  "dart": ["flutter", "mobile"],
  "objective-c": ["ios", "mobile"],
  "verilog": ["embedded"],
  "matlab": ["math"],
  "solidity": ["security"],
  // web
  "tailwindcss": ["html-css", "frontend"],
  "bootstrap": ["html-css", "frontend"],
  "material ui": ["react", "frontend"],
  "mui": ["react", "frontend"],
  "shadcn/ui": ["react", "frontend"],
  "chakra ui": ["react", "frontend"],
  "jquery": ["javascript", "frontend"],
  "webpack": ["frontend", "javascript"],
  "vite": ["frontend", "javascript"],
  "d3.js": ["frontend", "javascript", "data"],
  "chart.js": ["frontend", "javascript"],
  "recharts": ["react", "frontend"],
  "three.js": ["frontend", "javascript"],
  "zustand": ["react", "frontend"],
  "react query": ["react", "frontend"],
  "tanstack query": ["react", "frontend"],
  "server-side rendering": ["nextjs", "frontend", "web-performance"],
  "lighthouse": ["web-performance", "frontend"],
  "core web vitals": ["web-performance", "frontend"],
  "lazy loading": ["web-performance", "frontend"],
  "code splitting": ["web-performance", "frontend"],
  "responsive design": ["html-css", "frontend"],
  "accessibility": ["frontend", "html-css"],
  "nuxt": ["vue", "frontend"],
  "remix": ["react", "frontend", "fullstack"],
  "svelte": ["frontend", "javascript"],
  "deno": ["javascript", "backend"],
  "bun": ["javascript", "backend"],
  "koa": ["nodejs", "backend", "rest-api"],
  "hono": ["nodejs", "backend", "rest-api"],
  "trpc": ["typescript", "rest-api", "fullstack"],
  "prisma": ["databases", "sql", "typescript"],
  "drizzle": ["databases", "sql", "typescript"],
  "sequelize": ["databases", "sql", "nodejs"],
  "typeorm": ["databases", "sql", "typescript"],
  "mongoose": ["mongodb", "nosql", "nodejs"],
  "sqlalchemy": ["sql", "databases", "python"],
  "hibernate": ["java", "databases", "sql"],
  "jpa": ["java", "databases", "sql"],
  "maven": ["java"],
  "gradle": ["java"],
  "gin": ["go", "backend", "rest-api"],
  "laravel": ["php", "backend", "rest-api"],
  "asp.net": ["csharp", "backend", "rest-api"],
  "celery": ["messaging", "python", "scheduling"],
  "postman": ["rest-api", "testing"],
  "swagger": ["rest-api"],
  "openapi": ["rest-api"],
  "restful": ["rest-api", "backend"],
  "rest apis": ["rest-api", "backend"],
  "restful api": ["rest-api", "backend"],
  "api design": ["rest-api", "backend", "system-design"],
  "websocket": ["networking", "streaming"],
  "web sockets": ["networking", "streaming"],
  "server-sent events": ["streaming", "networking"],
  "webrtc": ["networking", "streaming"],
  "http": ["networking"],
  "tcp/ip": ["networking"],
  "dns": ["networking"],
  "load balancing": ["distributed-systems", "system-design", "networking"],
  "load balancer": ["distributed-systems", "system-design", "networking"],
  "nginx": ["devops", "networking"],
  "cdn": ["web-performance", "networking"],
  // data & infra
  "supabase": ["postgres", "databases", "auth"],
  "planetscale": ["mysql", "databases"],
  "neo4j": ["nosql", "databases", "graphs"],
  "cockroachdb": ["sql", "databases", "distributed-systems"],
  "clickhouse": ["databases", "data", "sql"],
  "bigquery": ["gcp", "data", "sql"],
  "snowflake": ["data", "sql", "etl"],
  "redshift": ["aws", "data", "sql"],
  "dbt": ["etl", "data", "sql"],
  "hadoop": ["data", "distributed-systems"],
  "apache spark": ["data", "etl", "distributed-systems"],
  "pyspark": ["data", "etl", "python", "distributed-systems"],
  "hive": ["data", "sql"],
  "flink": ["streaming", "data", "distributed-systems"],
  "kinesis": ["streaming", "aws"],
  "pub/sub": ["messaging", "gcp"],
  "sqs": ["messaging", "aws"],
  "sns": ["messaging", "aws"],
  "nats": ["messaging"],
  "message queue": ["messaging"],
  "message queues": ["messaging"],
  "event-driven": ["messaging", "distributed-systems"],
  "etl pipeline": ["etl", "data"],
  "etl pipelines": ["etl", "data"],
  "data pipeline": ["etl", "data"],
  "data pipelines": ["etl", "data"],
  "data warehouse": ["data", "sql", "etl"],
  "data warehousing": ["data", "sql", "etl"],
  "cron": ["scheduling"],
  "cron jobs": ["scheduling"],
  "job scheduler": ["scheduling"],
  "ec2": ["aws", "cloud"],
  "s3": ["aws", "cloud"],
  "aws lambda": ["aws", "cloud"],
  "lambda": ["aws", "cloud"],
  "cloudformation": ["aws", "devops"],
  "cloud run": ["gcp", "cloud", "containers"],
  "gke": ["gcp", "kubernetes"],
  "eks": ["aws", "kubernetes"],
  "serverless": ["cloud"],
  "vercel": ["cloud", "frontend"],
  "netlify": ["cloud", "frontend"],
  "heroku": ["cloud"],
  "digitalocean": ["cloud"],
  "cloudflare": ["cloud", "networking"],
  "helm": ["kubernetes", "devops"],
  "ansible": ["devops"],
  "prometheus": ["logging", "devops"],
  "grafana": ["logging", "devops"],
  "elk": ["logging", "search"],
  "datadog": ["logging", "devops"],
  "opentelemetry": ["logging", "distributed-systems"],
  "observability": ["logging", "devops"],
  "monitoring": ["logging", "devops"],
  "gitlab ci": ["ci-cd", "devops"],
  "circleci": ["ci-cd", "devops"],
  "travis ci": ["ci-cd", "devops"],
  "continuous integration": ["ci-cd", "devops"],
  "github": ["git"],
  "gitlab": ["git"],
  "bitbucket": ["git"],
  "docker compose": ["docker", "containers", "devops"],
  "docker-compose": ["docker", "containers", "devops"],
  "containerization": ["containers", "docker", "devops"],
  "containerized": ["containers", "docker", "devops"],
  "infrastructure as code": ["devops", "cloud"],
  "unix": ["linux", "operating-systems"],
  "shell": ["linux"],
  // testing
  "unit testing": ["testing"],
  "unit tests": ["testing"],
  "integration testing": ["testing"],
  "integration tests": ["testing"],
  "end-to-end testing": ["testing"],
  "e2e tests": ["testing"],
  "tdd": ["testing"],
  "test-driven development": ["testing"],
  "mocha": ["testing", "javascript"],
  "vitest": ["testing", "javascript"],
  "cypress": ["testing", "frontend"],
  "playwright": ["testing", "frontend"],
  "selenium": ["testing"],
  "react testing library": ["testing", "react"],
  "load testing": ["testing", "web-performance"],
  "k6": ["testing", "web-performance"],
  // security & payments
  "authentication": ["auth", "security"],
  "authorization": ["auth", "security"],
  "oauth2": ["auth", "security"],
  "oauth 2.0": ["auth", "security"],
  "openid connect": ["auth", "security"],
  "sso": ["auth", "security"],
  "rbac": ["auth", "security"],
  "bcrypt": ["auth", "security"],
  "session management": ["auth", "security"],
  "encryption": ["security"],
  "owasp": ["security"],
  "cybersecurity": ["security"],
  "razorpay": ["payments", "backend"],
  "paypal": ["payments", "backend"],
  "payment gateway": ["payments", "backend"],
  // backend concepts
  "rate limiting": ["rate-limiting", "backend"],
  "rate limiter": ["rate-limiting", "backend"],
  "rate-limiter": ["rate-limiting", "backend"],
  "rate limit": ["rate-limiting", "backend"],
  "token bucket": ["rate-limiting", "algorithms"],
  "sliding window log": ["rate-limiting"],
  "throttling": ["rate-limiting"],
  "caching": ["caching"],
  "cache": ["caching"],
  "caches": ["caching"],
  "cached": ["caching"],
  "cache invalidation": ["caching", "distributed-systems"],
  "cdn caching": ["caching", "web-performance"],
  "indexing": ["databases"],
  "database indexing": ["databases", "sql"],
  "query optimization": ["databases", "sql"],
  "transactions": ["databases"],
  "acid": ["databases"],
  "sharding": ["databases", "distributed-systems"],
  "replication": ["databases", "distributed-systems"],
  "normalization": ["databases", "sql"],
  "schema design": ["databases", "system-design"],
  "full-text search": ["search", "databases"],
  "vector database": ["search", "ml"],
  "vector search": ["search", "ml"],
  "pinecone": ["search", "ml"],
  "faiss": ["search", "ml"],
  "opensearch": ["search"],
  "solr": ["search"],
  "algolia": ["search"],
  "backend": ["backend"],
  "back-end": ["backend"],
  "back end": ["backend"],
  "frontend": ["frontend"],
  "front-end": ["frontend"],
  "front end": ["frontend"],
  "full stack": ["fullstack"],
  "full-stack": ["fullstack"],
  "fullstack": ["fullstack"],
  "mern": ["fullstack", "mongodb", "express", "react", "nodejs"],
  "mean stack": ["fullstack", "mongodb", "express", "angular", "nodejs"],
  "multi-threading": ["concurrency"],
  "multithreaded": ["concurrency"],
  "parallel programming": ["concurrency"],
  "async/await": ["concurrency", "javascript"],
  "asynchronous programming": ["concurrency"],
  "distributed systems": ["distributed-systems", "system-design"],
  "high availability": ["distributed-systems", "system-design"],
  "scalability": ["system-design", "distributed-systems"],
  "low-level design": ["oop", "system-design"],
  "high-level design": ["system-design"],
  "design patterns": ["oop"],
  "object-oriented programming": ["oop"],
  "object-oriented design": ["oop"],
  "object oriented design": ["oop"],
  "oops": ["oop"],
  "solid principles": ["oop"],
  "computer networking": ["networking"],
  "networking": ["networking"],
  "operating system": ["operating-systems"],
  "database management systems": ["databases", "sql"],
  "database systems": ["databases"],
  "compilers": ["systems"],
  "computer architecture": ["systems"],
  "embedded systems": ["embedded", "c"],
  "arduino": ["embedded", "c"],
  "raspberry pi": ["embedded", "linux"],
  "iot": ["embedded"],
  "game development": ["games"],
  "unity": ["games", "csharp"],
  "unreal engine": ["games", "cpp"],
  "mobile app": ["mobile"],
  "mobile apps": ["mobile"],
  "mobile development": ["mobile"],
  "android development": ["android", "mobile"],
  "ios development": ["ios", "mobile"],
  "swiftui": ["swift", "ios", "mobile"],
  "uikit": ["swift", "ios", "mobile"],
  "jetpack compose": ["kotlin", "android", "mobile"],
  "android studio": ["android", "mobile"],
  "xcode": ["ios", "mobile"],
  "expo": ["react-native", "mobile"],
  // ML & data science
  "artificial intelligence": ["ml"],
  "generative ai": ["nlp", "ml"],
  "large language models": ["nlp", "ml"],
  "llms": ["nlp", "ml"],
  "rag": ["nlp", "ml", "search"],
  "retrieval-augmented generation": ["nlp", "ml", "search"],
  "langchain": ["nlp", "ml", "python"],
  "llamaindex": ["nlp", "ml", "python"],
  "hugging face": ["nlp", "ml"],
  "huggingface": ["nlp", "ml"],
  "transformers": ["nlp", "ml"],
  "bert": ["nlp", "ml"],
  "gpt": ["nlp", "ml"],
  "openai api": ["nlp", "ml"],
  "sentiment analysis": ["nlp", "ml"],
  "text classification": ["nlp", "ml"],
  "named entity recognition": ["nlp", "ml"],
  "word embeddings": ["nlp", "ml"],
  "embeddings": ["ml"],
  "tf-idf": ["nlp", "ml"],
  "spacy": ["nlp", "python"],
  "nltk": ["nlp", "python"],
  "image classification": ["computer-vision", "ml"],
  "object detection": ["computer-vision", "ml"],
  "yolo": ["computer-vision", "ml"],
  "cnn": ["ml", "computer-vision"],
  "cnns": ["ml", "computer-vision"],
  "convolutional neural networks": ["ml", "computer-vision"],
  "rnn": ["ml"],
  "lstm": ["ml", "nlp"],
  "neural networks": ["ml"],
  "neural network": ["ml"],
  "reinforcement learning": ["ml"],
  "supervised learning": ["ml"],
  "unsupervised learning": ["ml"],
  "logistic regression": ["ml", "statistics"],
  "linear regression": ["ml", "statistics"],
  "random forest": ["ml"],
  "decision trees": ["ml"],
  "gradient boosting": ["ml"],
  "xgboost": ["ml"],
  "lightgbm": ["ml"],
  "feature engineering": ["ml", "data"],
  "model training": ["ml"],
  "fine-tuning": ["ml", "nlp"],
  "fine-tuned": ["ml"],
  "mlops": ["ml", "devops"],
  "mlflow": ["ml", "devops"],
  "onnx": ["ml"],
  "jax": ["ml", "python"],
  "matplotlib": ["data", "python"],
  "seaborn": ["data", "python"],
  "plotly": ["data"],
  "jupyter": ["data", "python"],
  "jupyter notebook": ["data", "python"],
  "streamlit": ["data", "python"],
  "excel": ["data"],
  "data visualization": ["data"],
  "data science": ["data", "ml", "statistics"],
  "data engineering": ["data", "etl"],
  "data cleaning": ["data"],
  "exploratory data analysis": ["data", "statistics"],
  "eda": ["data", "statistics"],
  "a/b testing": ["statistics", "data"],
  "hypothesis testing": ["statistics"],
  "probability": ["probability", "math"],
  "linear algebra": ["math"],
  "calculus": ["math"],
  "discrete mathematics": ["math"],
  // DSA
  "dynamic programming": ["dp", "algorithms"],
  "linked lists": ["linked-list", "data-structures"],
  "hash maps": ["hashing", "data-structures"],
  "hashmap": ["hashing", "data-structures"],
  "hashmaps": ["hashing", "data-structures"],
  "hash tables": ["hashing", "data-structures"],
  "hash table": ["hashing", "data-structures"],
  "binary trees": ["trees", "data-structures"],
  "binary search trees": ["trees", "data-structures"],
  "graph algorithms": ["graphs", "algorithms"],
  "graph theory": ["graphs", "math"],
  "bfs": ["graphs", "algorithms"],
  "dfs": ["graphs", "algorithms"],
  "dijkstra": ["graphs", "algorithms"],
  "priority queue": ["heap", "data-structures"],
  "priority queues": ["heap", "data-structures"],
  "heaps": ["heap", "data-structures"],
  "tries": ["trees", "strings", "data-structures"],
  "trie": ["trees", "strings", "data-structures"],
  "segment tree": ["trees", "data-structures"],
  "backtracking": ["recursion", "algorithms"],
  "divide and conquer": ["recursion", "algorithms"],
  "leetcode": ["algorithms", "data-structures"],
  "codeforces": ["algorithms", "data-structures", "math"],
  "codechef": ["algorithms", "data-structures", "math"],
  "hackerrank": ["algorithms", "data-structures"],
  "icpc": ["algorithms", "data-structures", "math"],
  "problem solving": ["algorithms"],
  "competitive coding": ["algorithms", "data-structures", "math"],
};

/**
 * Terms whose lowercase form is an everyday English word: only matched in their tech spelling
 * (case-sensitive) when they appear in running text.
 */
const CASE_SENSITIVE_FORMS: Record<string, string[]> = {
  go: ["Go"],
  react: ["React", "REACT"],
  express: ["Express", "ExpressJS"],
  spring: ["Spring"],
  swift: ["Swift"],
  rust: ["Rust"],
  ruby: ["Ruby"],
  node: ["Node", "NodeJS"],
  flask: ["Flask"],
  oracle: ["Oracle"],
  rails: ["Rails"],
  rest: ["REST"],
  spark: ["Spark"],
  stripe: ["Stripe"],
  jest: ["Jest"],
  bun: ["Bun"],
  deno: ["Deno"],
  remix: ["Remix"],
  unity: ["Unity"],
  expo: ["Expo"],
  hive: ["Hive"],
  gin: ["Gin"],
  jax: ["JAX"],
  shell: ["Shell"],
  lambda: ["Lambda"],
  gpt: ["GPT"],
  rag: ["RAG"],
  eda: ["EDA"],
  elk: ["ELK"],
  sso: ["SSO"],
  cdn: ["CDN"],
  dns: ["DNS"],
  http: ["HTTP", "HTTPS"],
  ml: ["ML"],
  ai: ["AI"],
  ios: ["iOS", "IOS"],
  ts: ["TS"],
  mui: ["MUI"],
  rnn: ["RNN"],
  cnn: ["CNN"],
  bert: ["BERT"],
  yolo: ["YOLO", "YOLOv5", "YOLOv8"],
  shadcn: ["shadcn"],
  excel: ["Excel", "MS Excel"],
  acid: ["ACID"],
  nats: ["NATS"],
  eks: ["EKS"],
  gke: ["GKE"],
  sqs: ["SQS"],
  sns: ["SNS"],
  mern: ["MERN"],
  oops: ["OOPs", "OOPS"],
  tdd: ["TDD"],
  bfs: ["BFS"],
  dfs: ["DFS"],
  rbac: ["RBAC"],
  iot: ["IoT", "IOT"],
  trie: ["Trie"],
  tries: ["Tries"],
};

/** Case-sensitive extras that are not alias keys themselves. */
const CASE_SENSITIVE_EXTRA: Record<string, Tag[]> = {
  ml: ["ml"],
  ai: ["ml"],
};

/**
 * Generic words that only count as a skill when they are a whole item of a skills-style list
 * ("Skills: Data Structures, Testing, Security"), never inside running text.
 */
const LIST_ONLY = new Set([
  "c", "r", "ts", "data", "ml", "cloud", "security", "systems", "embedded", "games", "mobile", "messaging",
  "testing", "auth", "payments", "search", "streaming", "logging", "scheduling", "arrays", "strings", "hashing",
  "stack", "queue", "trees", "graphs", "heap", "sorting", "greedy", "dp", "recursion", "intervals", "math",
  "quantitative", "logical", "verbal", "databases", "algorithms", "concurrency", "os", "cn", "dbms", "containers",
  "networking", "shell", "excel", "indexing", "transactions", "normalization",
  "replication", "monitoring", "http", "dns", "embeddings", "calculus", "probability", "statistics",
]);

/** Extra list-only shorthands common in Indian/US CS resumes. */
const LIST_ONLY_EXTRA: Record<string, Tag[]> = {
  os: ["operating-systems"],
  cn: ["networking"],
  "operating system": ["operating-systems"],
};

/** Human display names for lexicon terms (only where title-casing would be wrong). */
const DISPLAY: Record<string, string> = {
  python: "Python", python3: "Python", javascript: "JavaScript", js: "JavaScript", es6: "JavaScript",
  ecmascript: "JavaScript", typescript: "TypeScript", ts: "TypeScript", java: "Java", "c++": "C++", cpp: "C++",
  c: "C", go: "Go", golang: "Go", rust: "Rust", kotlin: "Kotlin", swift: "Swift", "c#": "C#", csharp: "C#",
  ".net": ".NET", php: "PHP", ruby: "Ruby", rails: "Ruby on Rails", "ruby on rails": "Ruby on Rails", sql: "SQL",
  node: "Node.js", "node.js": "Node.js", nodejs: "Node.js", express: "Express", "express.js": "Express",
  nestjs: "NestJS", react: "React", "react.js": "React", reactjs: "React", redux: "Redux", "next.js": "Next.js",
  nextjs: "Next.js", vue: "Vue", "vue.js": "Vue", angular: "Angular", svelte: "Svelte", html: "HTML", css: "CSS",
  html5: "HTML", css3: "CSS", tailwind: "Tailwind CSS", "tailwind css": "Tailwind CSS", tailwindcss: "Tailwind CSS",
  django: "Django", flask: "Flask", fastapi: "FastAPI", spring: "Spring", "spring boot": "Spring Boot",
  rest: "REST APIs", "rest api": "REST APIs", "restful apis": "REST APIs", "rest apis": "REST APIs",
  restful: "REST APIs", "restful api": "REST APIs", "rest-api": "REST APIs", graphql: "GraphQL", grpc: "gRPC",
  microservices: "Microservices", postgresql: "PostgreSQL", postgres: "PostgreSQL", mysql: "MySQL",
  sqlite: "SQLite", "sql server": "SQL Server", oracle: "Oracle", mongodb: "MongoDB", mongo: "MongoDB",
  dynamodb: "DynamoDB", cassandra: "Cassandra", firebase: "Firebase", redis: "Redis", memcached: "Memcached",
  kafka: "Kafka", rabbitmq: "RabbitMQ", elasticsearch: "Elasticsearch", aws: "AWS", "amazon web services": "AWS",
  gcp: "GCP", "google cloud": "Google Cloud", azure: "Azure", docker: "Docker", kubernetes: "Kubernetes",
  k8s: "Kubernetes", terraform: "Terraform", jenkins: "Jenkins", "github actions": "GitHub Actions",
  "ci/cd": "CI/CD", "ci-cd": "CI/CD", linux: "Linux", bash: "Bash", git: "Git", jest: "Jest", pytest: "pytest",
  junit: "JUnit", pandas: "pandas", numpy: "NumPy", "scikit-learn": "scikit-learn", sklearn: "scikit-learn",
  pytorch: "PyTorch", tensorflow: "TensorFlow", keras: "Keras", "machine learning": "Machine learning",
  "deep learning": "Deep learning", nlp: "NLP", "natural language processing": "NLP",
  "computer vision": "Computer vision", "computer-vision": "Computer vision", opencv: "OpenCV", llm: "LLMs",
  llms: "LLMs", "data analysis": "Data analysis", spark: "Apache Spark", "apache spark": "Apache Spark",
  pyspark: "PySpark", airflow: "Airflow", tableau: "Tableau", "power bi": "Power BI", statistics: "Statistics",
  android: "Android", ios: "iOS", flutter: "Flutter", "react native": "React Native", "react-native": "React Native",
  oauth: "OAuth", "oauth 2.0": "OAuth", jwt: "JWT", stripe: "Stripe", websockets: "WebSockets",
  websocket: "WebSockets", "web sockets": "WebSockets", "socket.io": "Socket.IO", "system design": "System design",
  "system-design": "System design", "data structures": "Data structures", "data-structures": "Data structures",
  algorithms: "Algorithms", dsa: "DSA", "competitive programming": "Competitive programming", oop: "OOP",
  oops: "OOP", "object oriented programming": "OOP", "object-oriented programming": "OOP", dbms: "DBMS",
  "operating systems": "Operating systems", "operating-systems": "Operating systems", os: "Operating systems",
  "operating system": "Operating systems", "computer networks": "Computer networks", cn: "Computer networks",
  multithreading: "Multithreading", concurrency: "Concurrency", ml: "Machine learning", ai: "AI",
  "rate-limiting": "Rate limiting", "rate limiting": "Rate limiting", "rate limiter": "Rate limiting",
  "rate-limiter": "Rate limiting", "rate limit": "Rate limiting", "ci cd": "CI/CD", etl: "ETL", nosql: "NoSQL",
  "html-css": "HTML/CSS", "web-performance": "Web performance", "two-pointers": "Two pointers",
  "sliding-window": "Sliding window", "linked-list": "Linked lists", "binary-search": "Binary search",
  "bit-manipulation": "Bit manipulation", "prefix-sum": "Prefix sums", dp: "Dynamic programming",
  "dynamic programming": "Dynamic programming", "distributed-systems": "Distributed systems",
  "distributed systems": "Distributed systems", fullstack: "Full-stack", "full stack": "Full-stack",
  "full-stack": "Full-stack", backend: "Backend", "back-end": "Backend", "back end": "Backend",
  frontend: "Frontend", "front-end": "Frontend", "front end": "Frontend", devops: "DevOps", mern: "MERN stack",
  "mean stack": "MEAN stack", "d3.js": "D3.js", "chart.js": "Chart.js", "three.js": "Three.js", mui: "Material UI",
  "material ui": "Material UI", "shadcn/ui": "shadcn/ui", jquery: "jQuery", sqlalchemy: "SQLAlchemy",
  typeorm: "TypeORM", "asp.net": "ASP.NET", ec2: "AWS EC2", s3: "AWS S3", lambda: "AWS Lambda",
  "aws lambda": "AWS Lambda", sqs: "AWS SQS", sns: "AWS SNS", eks: "AWS EKS", gke: "GKE", "pub/sub": "Pub/Sub",
  bigquery: "BigQuery", dbt: "dbt", mlops: "MLOps", mlflow: "MLflow", onnx: "ONNX", xgboost: "XGBoost",
  lightgbm: "LightGBM", bert: "BERT", gpt: "GPT", "openai api": "OpenAI API", rag: "RAG", langchain: "LangChain",
  llamaindex: "LlamaIndex", "hugging face": "Hugging Face", huggingface: "Hugging Face", spacy: "spaCy",
  nltk: "NLTK", yolo: "YOLO", cnn: "CNNs", cnns: "CNNs", rnn: "RNNs", lstm: "LSTM", "tf-idf": "TF-IDF",
  eda: "EDA", "a/b testing": "A/B testing", "tcp/ip": "TCP/IP", http: "HTTP", dns: "DNS", cdn: "CDN",
  nginx: "Nginx", sso: "SSO", rbac: "RBAC", owasp: "OWASP", elk: "ELK stack", tdd: "TDD",
  bfs: "BFS", dfs: "DFS", iot: "IoT", swiftui: "SwiftUI", uikit: "UIKit", "gitlab ci": "GitLab CI",
  circleci: "CircleCI", github: "GitHub", gitlab: "GitLab", "docker compose": "Docker Compose",
  "docker-compose": "Docker Compose", trpc: "tRPC", "server-sent events": "Server-sent events", webrtc: "WebRTC",
  supabase: "Supabase", neo4j: "Neo4j", cockroachdb: "CockroachDB", clickhouse: "ClickHouse", opentelemetry: "OpenTelemetry",
  "react query": "React Query", "tanstack query": "TanStack Query", nuxt: "Nuxt", k6: "k6",
  leetcode: "Competitive programming", codeforces: "Competitive programming", codechef: "Competitive programming",
  hackerrank: "Competitive programming", icpc: "Competitive programming", "competitive coding": "Competitive programming",
  cache: "Caching", caches: "Caching", cached: "Caching", caching: "Caching", "fine-tuned": "Fine-tuning",
  "fine-tuning": "Fine-tuning", containerized: "Containerization", containerization: "Containerization",
  multithreaded: "Multithreading", "multi-threading": "Multithreading", "unit tests": "Unit testing",
  "unit testing": "Unit testing", "integration tests": "Integration testing", "integration testing": "Integration testing",
  "e2e tests": "End-to-end testing", "end-to-end testing": "End-to-end testing",
  "token bucket": "Token bucket rate limiting", "load balancer": "Load balancing", "message queue": "Message queues",
  "etl pipeline": "ETL pipelines", "etl pipelines": "ETL pipelines", "data pipeline": "Data pipelines",
  "hash maps": "Hash maps", hashmap: "Hash maps", hashmaps: "Hash maps", "hash tables": "Hash maps", "hash table": "Hash maps",
  "neural network": "Neural networks", "priority queue": "Priority queues", heaps: "Heaps", trie: "Tries",
  "linked lists": "Linked lists", "binary trees": "Binary trees", oauth2: "OAuth", authentication: "Authentication",
  authorization: "Authorization",
  matplotlib: "Matplotlib", jupyter: "Jupyter", "jupyter notebook": "Jupyter", nats: "NATS", "k8s ": "Kubernetes",
};

/** Canonical categories by primary tag. */
const LANGUAGE_TAGS = new Set<Tag>([
  "python", "javascript", "typescript", "java", "cpp", "c", "go", "rust", "kotlin", "swift", "csharp", "php", "ruby", "sql",
]);
const FRAMEWORK_TAGS = new Set<Tag>([
  "react", "nextjs", "vue", "angular", "nodejs", "express", "django", "flask", "fastapi", "spring", "pandas", "numpy",
  "pytorch", "tensorflow", "scikit-learn", "flutter", "react-native", "graphql",
]);
const DATABASE_TAGS = new Set<Tag>(["postgres", "mysql", "mongodb", "redis", "nosql"]);
const CLOUD_TAGS = new Set<Tag>(["aws", "gcp", "azure", "cloud"]);
const TOOL_TAGS = new Set<Tag>(["docker", "kubernetes", "git", "linux", "kafka", "ci-cd", "containers"]);

/** Category overrides for terms whose primary tag would mislead. */
const CATEGORY_OVERRIDES: Record<string, SkillCategory> = {
  html: "language", css: "language", html5: "language", css3: "language", bash: "language", "shell scripting": "language",
  dart: "language", "objective-c": "language", verilog: "language", matlab: "language", solidity: "language",
  powershell: "language", sass: "language", scss: "language",
  tailwind: "framework", "tailwind css": "framework", tailwindcss: "framework", bootstrap: "framework", redux: "framework",
  nestjs: "framework", svelte: "framework", rails: "framework", "ruby on rails": "framework", ".net": "framework",
  "asp.net": "framework", laravel: "framework", jquery: "framework", "d3.js": "framework", "chart.js": "framework",
  recharts: "framework", "three.js": "framework", keras: "framework", opencv: "framework", langchain: "framework",
  "hugging face": "framework", huggingface: "framework", spacy: "framework", nltk: "framework", xgboost: "framework",
  lightgbm: "framework", matplotlib: "framework", seaborn: "framework", streamlit: "framework", prisma: "framework",
  drizzle: "framework", sequelize: "framework", typeorm: "framework", mongoose: "framework", sqlalchemy: "framework",
  hibernate: "framework", "socket.io": "framework", grpc: "framework", android: "framework", ios: "framework",
  swiftui: "framework", uikit: "framework", "jetpack compose": "framework", expo: "framework", celery: "framework",
  "apache spark": "framework", spark: "framework", pyspark: "framework", flink: "framework", hadoop: "framework",
  sqlite: "database", "sql server": "database", oracle: "database", dynamodb: "database", cassandra: "database",
  elasticsearch: "database", supabase: "database", neo4j: "database", cockroachdb: "database", clickhouse: "database",
  bigquery: "database", snowflake: "database", redshift: "database", memcached: "database", pinecone: "database",
  firebase: "cloud", vercel: "cloud", netlify: "cloud", heroku: "cloud", digitalocean: "cloud", cloudflare: "cloud",
  ec2: "cloud", s3: "cloud", lambda: "cloud", "aws lambda": "cloud", sqs: "cloud", sns: "cloud", eks: "cloud",
  gke: "cloud", "cloud run": "cloud", "pub/sub": "cloud", kinesis: "cloud", terraform: "tool",
  jenkins: "tool", "github actions": "tool", "gitlab ci": "tool", circleci: "tool", jest: "tool", pytest: "tool",
  junit: "tool", mocha: "tool", vitest: "tool", cypress: "tool", playwright: "tool", selenium: "tool",
  postman: "tool", swagger: "tool", webpack: "tool", vite: "tool", nginx: "tool", rabbitmq: "tool", helm: "tool",
  ansible: "tool", prometheus: "tool", grafana: "tool", datadog: "tool", airflow: "tool", dbt: "tool", mlflow: "tool",
  tableau: "tool", "power bi": "tool", excel: "tool", jupyter: "tool", "jupyter notebook": "tool", maven: "tool",
  gradle: "tool", github: "tool", gitlab: "tool", bitbucket: "tool", "docker compose": "tool", "docker-compose": "tool",
  "android studio": "tool", xcode: "tool", stripe: "tool", razorpay: "tool", paypal: "tool", figma: "tool",
  jira: "tool", "vs code": "tool", unity: "tool", "unreal engine": "tool", k6: "tool", nats: "tool",
};

/** Items that often appear in skills sections but carry no tag. Kept as skills (category "tool"). */
export const KNOWN_UNTAGGED_TOOLS = new Set([
  "figma", "jira", "vs code", "vscode", "notion", "slack", "confluence", "trello", "canva", "photoshop", "latex",
  "intellij", "eclipse", "pycharm", "ms office", "microsoft office",
]);

/** Human languages (a "Languages: English, Hindi" section is not about programming). */
export const SPOKEN_LANGUAGES = new Set([
  "english", "hindi", "spanish", "french", "german", "marathi", "tamil", "telugu", "kannada", "bengali", "bangla",
  "gujarati", "punjabi", "malayalam", "urdu", "mandarin", "chinese", "japanese", "korean", "arabic", "portuguese",
  "italian", "russian", "odia", "assamese", "sanskrit", "dutch", "turkish", "vietnamese", "thai", "indonesian",
]);

// ───────────────────────────── lexicon build ─────────────────────────────

type MatchMode = "ci" | "cs" | "list";

export interface LexEntry {
  /** lowercase lookup term */
  term: string;
  tags: Tag[];
  display: string;
  category: SkillCategory;
  mode: MatchMode;
  /** regex for ci/cs modes (global) */
  re: RegExp | null;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

/** Word-ish boundaries that treat `+`, `#` and `.` as part of a token (C++, C#, .NET, Node.js). */
function boundaryRe(body: string, flags: string): RegExp {
  return new RegExp(`(?<![A-Za-z0-9+#.])(?:${body})(?![A-Za-z0-9+#]|\\.[A-Za-z0-9])`, flags);
}

export function displayName(term: string): string {
  const key = term.toLowerCase();
  if (DISPLAY[key]) return DISPLAY[key];
  return key
    .split(/(\s+|-)/)
    .map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join("");
}

export function categoryFor(term: string, tags: readonly Tag[]): SkillCategory {
  const key = term.toLowerCase();
  if (CATEGORY_OVERRIDES[key]) return CATEGORY_OVERRIDES[key];
  if (KNOWN_UNTAGGED_TOOLS.has(key)) return "tool";
  const primary = tags[0];
  if (!primary) return "other";
  if (LANGUAGE_TAGS.has(primary)) return "language";
  if (FRAMEWORK_TAGS.has(primary)) return "framework";
  if (DATABASE_TAGS.has(primary)) return "database";
  if (CLOUD_TAGS.has(primary)) return "cloud";
  if (TOOL_TAGS.has(primary)) return "tool";
  return "concept";
}

function buildLexicon(): LexEntry[] {
  const map = new Map<string, Tag[]>();
  const add = (term: string, tags: readonly Tag[]) => {
    const key = term.toLowerCase().trim();
    if (!key) return;
    const prev = map.get(key);
    map.set(key, prev ? [...new Set([...prev, ...tags])] : [...tags]);
  };
  for (const [k, v] of Object.entries(TAG_ALIASES)) add(k, v);
  for (const t of TAGS) {
    add(t, [t]);
    if (t.includes("-")) add(t.replace(/-/g, " "), [t]);
  }
  for (const [k, v] of Object.entries(EXTRA_ALIASES)) add(k, v);
  for (const [k, v] of Object.entries(CASE_SENSITIVE_EXTRA)) add(k, v);
  for (const [k, v] of Object.entries(LIST_ONLY_EXTRA)) add(k, v);

  const out: LexEntry[] = [];
  for (const [term, tags] of map) {
    const mode: MatchMode = CASE_SENSITIVE_FORMS[term] ? "cs" : LIST_ONLY.has(term) ? "list" : "ci";
    let re: RegExp | null = null;
    if (mode === "ci") re = boundaryRe(escapeRe(term).replace(/\\ |\s+/g, "[\\s-]+"), "gi");
    if (mode === "cs") {
      const forms = CASE_SENSITIVE_FORMS[term].map(escapeRe);
      // "Spring 2025" is a semester, not the framework
      const tail =
        term === "spring" ? "(?!\\s*[''’]?\\d{2,4})" : term === "go" ? "(?!\\s+to\\b|-to-|\\s+live\\b)" : "";
      re = boundaryRe(`(?:${forms.join("|")})${tail}`, "g");
    }
    out.push({ term, tags, display: displayName(term), category: categoryFor(term, tags), mode, re });
  }
  // longest terms first so "React Native" masks "React", "Spring Boot" masks "Spring" …
  out.sort((a, b) => b.term.length - a.term.length);
  return out;
}

let LEXICON: LexEntry[] | null = null;
let LIST_INDEX: Map<string, LexEntry> | null = null;

export function lexicon(): LexEntry[] {
  LEXICON ??= buildLexicon();
  return LEXICON;
}

function listIndex(): Map<string, LexEntry> {
  if (!LIST_INDEX) {
    LIST_INDEX = new Map();
    for (const e of lexicon()) LIST_INDEX.set(e.term, e);
  }
  return LIST_INDEX;
}

export interface LexMatch {
  entry: LexEntry;
  count: number;
}

/** Normalize a list item for exact lookup ("Node.js (Express)" → "node.js express"). */
export function normalizeItem(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’']/g, "'")
    .replace(/^[\s\-–—•*·▪●◦‣>:]+|[\s.,;:]+$/g, "")
    .replace(/\s+\d+(\.\d+)*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

const LIST_SPLIT = /\s*(?:[,;|•·▪●◦‣]|\s\/\s|\/|\s-\s|\s–\s|\band\b|&)\s*/i;

/**
 * Dictionary NER. Finds lexicon terms in `text`.
 * - "ci"/"cs" entries anywhere (longest match first; matched spans are masked)
 * - "list" entries only as whole items of delimited lists, when `listContext` is true
 */
export function scanText(text: string, opts: { listContext?: boolean } = {}): LexMatch[] {
  const found = new Map<string, LexMatch>();
  const bump = (entry: LexEntry, n = 1) => {
    const m = found.get(entry.term);
    if (m) m.count += n;
    else found.set(entry.term, { entry, count: n });
  };
  let work = text;
  for (const entry of lexicon()) {
    if (!entry.re) continue;
    entry.re.lastIndex = 0;
    if (!entry.re.test(work)) continue;
    entry.re.lastIndex = 0;
    let n = 0;
    work = work.replace(entry.re, (m) => {
      n++;
      return " ".repeat(m.length);
    });
    if (n) bump(entry, n);
  }
  if (opts.listContext) {
    const idx = listIndex();
    for (const line of work.split("\n")) {
      const body = line.includes(":") ? line.slice(line.indexOf(":") + 1) : line;
      for (const raw of body.split(LIST_SPLIT)) {
        const item = normalizeItem(raw.replace(/[()]/g, " "));
        if (!item || item.length > 40) continue;
        const e = idx.get(item);
        if (e && e.mode === "list") bump(e);
      }
    }
  }
  return [...found.values()];
}

/** All tags evidenced in running text (not lists). */
export function tagsInText(text: string): Tag[] {
  const out = new Set<Tag>();
  for (const m of scanText(text)) for (const t of m.entry.tags) out.add(t);
  return [...out];
}

/**
 * Robust skill → canonical tags. Tries the shared `skillToTags` first, then the resume lexicon,
 * then splits compound skills ("AWS (EC2, S3)", "HTML/CSS", "React & Redux"), then scans.
 */
export function tagsForSkill(skill: string): Tag[] {
  const direct = skillToTags(skill);
  if (direct.length) return direct;
  const key = normalizeItem(skill.replace(/[()]/g, " "));
  if (!key) return [];
  const hit = listIndex().get(key);
  if (hit) return hit.tags;
  const kebab = key.replace(/[\s_/]+/g, "-");
  if (isTag(kebab)) return [kebab];
  const out = new Set<Tag>();
  const parts = skill.split(/\s*(?:[,;/&|()]|\band\b)\s*/i).filter((p) => p.trim() && p.trim() !== skill.trim());
  for (const p of parts) for (const t of tagsForSkill(p)) out.add(t);
  if (out.size) return [...out];
  for (const m of scanText(skill, { listContext: true })) for (const t of m.entry.tags) out.add(t);
  return [...out];
}

/** Look up a lexicon entry for a skill name (for display names / categories). */
export function lookupSkill(skill: string): LexEntry | undefined {
  return listIndex().get(normalizeItem(skill.replace(/[()]/g, " ")));
}
