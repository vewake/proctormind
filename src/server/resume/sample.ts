import "server-only";

/**
 * Demo resume for "Use a sample resume". Entirely fictional: the person, the employer
 * (Northwind Traders — Microsoft's classic sample company), the institute and the phone number
 * (555-01xx is reserved for fiction) are all made up.
 */
export const SAMPLE_RESUME_FILE_NAME = "Sample resume — Maya Raman.txt";

export const SAMPLE_RESUME_TEXT = `Maya Raman
Final-year Computer Science student · Backend systems and applied ML
maya.raman@example.com | +1 (555) 010-2233 | Pune, India

SUMMARY
Final-year computer science student who enjoys building reliable backend services and small, well-measured ML systems. Interned on an event-processing team, where I shipped a production microservice end to end.

EXPERIENCE
Software Engineering Intern — Northwind Traders, Bengaluru          May 2025 – Jul 2025
• Built an internal order-tracking microservice in Node.js and TypeScript backed by PostgreSQL, handling 1.2M events per day.
• Added Kafka consumers with idempotent writes and bounded retries, reducing duplicate order records by 97%.
• Wrote integration tests with Jest and set up a GitHub Actions pipeline that cut review-to-deploy time from two days to four hours.

PROJECTS
CartFlow — E-commerce backend | Node.js, Express, PostgreSQL, Redis, Docker          Jan 2025 – Apr 2025
• Designed a REST API for catalog, cart and checkout (40+ endpoints) with JWT authentication and role-based access control.
• Implemented a token-bucket rate limiter in Redis using a Lua script; p99 latency stayed under 30 ms at 2,000 requests/s in load tests.
• Cached product listings in Redis with invalidation on writes, cutting median response time from 180 ms to 35 ms.
• Modeled orders and inventory in PostgreSQL with transactions and row-level locking to prevent overselling.

Pulseboard — Real-time analytics dashboard | Next.js, React, TypeScript, Tailwind CSS, WebSockets          Sep 2024 – Dec 2024
• Built a dashboard that streams product metrics over WebSockets and renders 10k-point charts at 60 fps using windowing and memoization.
• Server-rendered pages with Next.js and reduced Largest Contentful Paint from 3.1 s to 1.4 s through code splitting.

Tonecheck — Sentiment classifier for product reviews | Python, scikit-learn, PyTorch, pandas, FastAPI          Mar 2024 – Jun 2024
• Trained a TF-IDF + logistic regression baseline and fine-tuned a DistilBERT model on 50k product reviews, raising macro-F1 from 0.81 to 0.89.
• Served the model behind a FastAPI endpoint with request batching, and wrote an error analysis comparing failure cases across classes.

EDUCATION
Westbrook Institute of Technology, Pune
B.Tech in Computer Science and Engineering — CGPA 8.7/10          Aug 2022 – May 2026

TECHNICAL SKILLS
Languages: Python, JavaScript, TypeScript, Java, C++, SQL
Frameworks & Libraries: Node.js, Express, React, Next.js, FastAPI, PyTorch, scikit-learn, pandas
Databases: PostgreSQL, Redis, MongoDB
Tools & Cloud: Docker, Git, GitHub Actions, AWS (EC2, S3), Linux
Coursework: Data Structures, Algorithms, Operating Systems, DBMS, Computer Networks, Machine Learning

ACHIEVEMENTS
• Solved 600+ problems on LeetCode and Codeforces (Codeforces rating 1650).
• Finalist, Westbrook Hack 2024 — built a voice-controlled expense tracker in 36 hours.
`;
