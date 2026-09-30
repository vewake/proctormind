import type { McqQuestion } from "@/lib/types";
import { pick, randInt, shuffled } from "../rng";
import { buildMcq, fmtNum, generatedMcq, numericDistractors, staticMcq } from "./_kit";

// ───────────────────────────── DBMS ─────────────────────────────

const DB = { category: "dbms" as const };

export const dbmsMcqs: McqQuestion[] = [
  staticMcq({
    ...DB,
    id: "mcq-dbms-normal-form",
    title: "Which normal form is violated?",
    difficulty: 2,
    topics: ["normalization"],
    tags: ["databases", "sql"],
    prompt:
      "A table `OrderItems(order_id, product_id, product_name, quantity)` has the composite primary key `(order_id, product_id)`. `product_name` depends only on `product_id`. Which normal form does the table violate first?",
    correct: "Second normal form (2NF)",
    distractors: ["First normal form (1NF)", "Third normal form (3NF) only", "Boyce–Codd normal form (BCNF) only"],
    explanation:
      "product_name depends on part of the composite key (a partial dependency), which 2NF forbids. Fix: move product_name into a Products(product_id, product_name) table.",
  }),
  staticMcq({
    ...DB,
    id: "mcq-dbms-left-join-count",
    title: "LEFT JOIN with COUNT",
    difficulty: 3,
    topics: ["sql", "joins", "aggregation"],
    tags: ["sql", "databases", "postgres", "mysql"],
    prompt: `Table \`users\` has ids 1, 2, 3. Table \`orders\` has rows with user_id 1, 1 and 3.

\`\`\`sql
SELECT u.id, COUNT(o.user_id) AS n
FROM users u
LEFT JOIN orders o ON o.user_id = u.id
GROUP BY u.id;
\`\`\`

What is returned for user 2?`,
    correct: "A row (2, 0)",
    distractors: ["A row (2, 1)", "A row (2, NULL)", "No row for user 2"],
    explanation:
      "The LEFT JOIN keeps user 2 with NULL order columns. COUNT(column) ignores NULLs, so n = 0. (COUNT(*) would have returned 1.)",
  }),
  generatedMcq({
    ...DB,
    id: "mcq-dbms-join-cardinality",
    title: "Join result size",
    difficulty: 3,
    topics: ["sql", "joins"],
    tags: ["sql", "databases"],
    generate: (rng) => {
      const nA = randInt(rng, 4, 6);
      const nB = randInt(rng, 3, 6);
      const A = Array.from({ length: nA }, () => randInt(rng, 1, 4)).sort((x, y) => x - y);
      const B = Array.from({ length: nB }, () => randInt(rng, 1, 5)).sort((x, y) => x - y);
      const cnt = (arr: number[], k: number) => arr.filter((x) => x === k).length;
      const inner = A.reduce((s, k) => s + cnt(B, k), 0);
      const left = A.reduce((s, k) => s + Math.max(1, cnt(B, k)), 0);
      const common = new Set(A.filter((k) => B.includes(k))).size;
      const askLeft = rng() < 0.5;
      const ans = askLeft ? left : inner;
      return buildMcq(
        rng,
        `Table A has a column \`k\` with values (${A.join(", ")}). Table B has a column \`k\` with values (${B.join(", ")}). How many rows does \`SELECT * FROM A ${askLeft ? "LEFT JOIN" : "INNER JOIN"} B ON A.k = B.k\` return?`,
        String(ans),
        numericDistractors(ans, [askLeft ? inner : left, common, nA * nB, Math.min(nA, nB), nA], 1, true).map(String),
        askLeft
          ? `Each row of A matches every B row with the same k, and unmatched A rows still appear once (with NULLs): ${A.map((k) => Math.max(1, cnt(B, k))).join(" + ")} = ${left}.`
          : `Each row of A pairs with every B row that has the same k: ${A.map((k) => cnt(B, k)).join(" + ")} = ${inner}. Duplicated keys multiply.`,
      );
    },
  }),
  staticMcq({
    ...DB,
    id: "mcq-dbms-composite-index",
    title: "Using a composite index",
    difficulty: 3,
    topics: ["indexes", "query-optimization"],
    tags: ["databases", "sql", "postgres", "mysql"],
    prompt: "A table has a B-tree index on `(last_name, first_name)`. Which query can use this index most effectively?",
    correct: "WHERE last_name = 'Rao' AND first_name LIKE 'An%'",
    distractors: ["WHERE first_name = 'Anil'", "WHERE LOWER(last_name) = 'rao'", "WHERE first_name LIKE '%nil'"],
    explanation:
      "A composite B-tree index is ordered by its leftmost column first, and a prefix LIKE on the second column is still a range scan. Filtering only on first_name skips the leading column, wrapping the column in a function defeats a plain index, and a leading-wildcard LIKE can't use ordering.",
  }),
  staticMcq({
    ...DB,
    id: "mcq-dbms-isolation-phantom",
    title: "Isolation levels",
    difficulty: 4,
    topics: ["transactions", "isolation-levels"],
    tags: ["databases", "sql", "concurrency"],
    prompt:
      "According to the SQL standard, which anomaly is still permitted under REPEATABLE READ but prevented under SERIALIZABLE?",
    correct: "Phantom reads",
    distractors: ["Dirty reads", "Non-repeatable reads", "Dirty writes"],
    explanation:
      "REPEATABLE READ keeps rows you already read stable, but a re-run range query may see newly inserted rows (phantoms). SERIALIZABLE forbids that too. (Postgres's snapshot-based REPEATABLE READ happens to prevent phantoms as well, but the standard allows them.)",
  }),
  staticMcq({
    ...DB,
    id: "mcq-dbms-acid-atomicity",
    title: "ACID properties",
    difficulty: 1,
    topics: ["transactions", "acid"],
    tags: ["databases", "sql", "payments"],
    prompt:
      "A money transfer debits account A, then the server crashes before crediting account B. After recovery, the debit has been undone. Which ACID property ensured this?",
    correct: "Atomicity",
    distractors: ["Consistency", "Isolation", "Durability"],
    explanation: "Atomicity means a transaction happens completely or not at all; the partial debit is rolled back on recovery.",
  }),
  staticMcq({
    ...DB,
    id: "mcq-dbms-write-skew",
    title: "Snapshot isolation anomaly",
    difficulty: 5,
    topics: ["transactions", "isolation-levels", "concurrency-control"],
    tags: ["databases", "sql", "concurrency", "postgres"],
    prompt:
      "Under snapshot isolation, two on-call doctors run the same transaction concurrently: \"if at least 2 doctors are on call, set me off call\". Both see 2 on call, both commit, and nobody is left on call. What is this anomaly, and what prevents it?",
    correct: "Write skew; prevented by SERIALIZABLE isolation (e.g. Postgres SSI) or by locking the rows read",
    distractors: [
      "Dirty read; prevented by READ COMMITTED",
      "Lost update; snapshot isolation already prevents it, so this cannot happen",
      "Phantom read; prevented by REPEATABLE READ",
    ],
    explanation:
      "Each transaction reads an overlapping set of rows but writes a different row, so no write–write conflict is detected under snapshot isolation. That is write skew. SERIALIZABLE (serializable snapshot isolation) detects the dangerous read–write dependency; alternatively SELECT … FOR UPDATE on the rows checked.",
  }),
];

// ───────────────────────────── OS ─────────────────────────────

const OS = { category: "os" as const };

function faults(ref: number[], frames: number, policy: "FIFO" | "LRU"): number {
  const mem: number[] = [];
  let f = 0;
  for (const p of ref) {
    const i = mem.indexOf(p);
    if (i >= 0) {
      if (policy === "LRU") {
        mem.splice(i, 1);
        mem.push(p);
      }
      continue;
    }
    f++;
    if (mem.length === frames) mem.shift();
    mem.push(p);
  }
  return f;
}

export const osMcqs: McqQuestion[] = [
  generatedMcq({
    ...OS,
    id: "mcq-os-cpu-scheduling",
    title: "Average waiting time",
    difficulty: 3,
    topics: ["cpu-scheduling"],
    tags: ["operating-systems", "scheduling", "systems"],
    generate: (rng) => {
      const k = randInt(rng, 3, 4);
      let bursts: number[] = [];
      do bursts = Array.from({ length: k }, () => randInt(rng, 1, 12));
      while (bursts.every((b, i) => i === 0 || b >= bursts[i - 1]));
      const avgWait = (order: number[]) => {
        let t = 0;
        let sum = 0;
        for (const b of order) {
          sum += t;
          t += b;
        }
        return sum / order.length;
      };
      const avgTat = (order: number[]) => avgWait(order) + order.reduce((a, b) => a + b, 0) / order.length;
      const sjf = [...bursts].sort((a, b) => a - b);
      const askSjf = rng() < 0.5;
      const ans = askSjf ? avgWait(sjf) : avgWait(bursts);
      const opts = [askSjf ? avgWait(bursts) : avgWait(sjf), askSjf ? avgTat(sjf) : avgTat(bursts), ans + 1, ans + 2, ans - 1]
        .filter((v) => v >= 0)
        .map((v) => fmtNum(v));
      const names = bursts.map((_, i) => `P${i + 1}`);
      return buildMcq(
        rng,
        `Processes ${names.join(", ")} all arrive at time 0 (in that order) with CPU bursts of ${bursts.join(", ")} ms respectively. Using ${askSjf ? "non-preemptive Shortest Job First (SJF)" : "First-Come, First-Served (FCFS)"} scheduling, what is the average waiting time?`,
        `${fmtNum(ans)} ms`,
        opts.map((o) => `${o} ms`),
        `${askSjf ? `SJF runs them in order of burst length: ${sjf.join(", ")}` : `FCFS runs them in arrival order: ${bursts.join(", ")}`}. Each process waits for the bursts before it; the waiting times average to ${fmtNum(ans)} ms.`,
      );
    },
  }),
  generatedMcq({
    ...OS,
    id: "mcq-os-page-faults",
    title: "Page replacement",
    difficulty: 3,
    topics: ["paging", "virtual-memory", "page-replacement"],
    tags: ["operating-systems", "systems", "caching"],
    generate: (rng) => {
      const pages = shuffled(rng, [0, 1, 2, 3, 4, 5]).slice(0, randInt(rng, 4, 5));
      const ref: number[] = [];
      for (let i = 0; i < 12; i++) ref.push(i > 0 && rng() < 0.3 ? ref[randInt(rng, Math.max(0, i - 3), i - 1)] : pick(rng, pages));
      const policy = rng() < 0.5 ? "FIFO" : "LRU";
      const ans = faults(ref, 3, policy);
      const other = faults(ref, 3, policy === "FIFO" ? "LRU" : "FIFO");
      return buildMcq(
        rng,
        `A process has 3 page frames, initially empty. For the page reference string ${ref.join(", ")}, how many page faults occur with ${policy} page replacement?`,
        String(ans),
        numericDistractors(ans, [other, faults(ref, 4, policy), ans + 1, ans - 1, new Set(ref).size]).map(String),
        `Simulate ${policy}: ${policy === "FIFO" ? "evict the page that was loaded earliest" : "evict the page that was used least recently"}. Every reference to a page not in memory is a fault — ${ans} in total (${policy === "FIFO" ? "LRU" : "FIFO"} would give ${other}).`,
      );
    },
  }),
  staticMcq({
    ...OS,
    id: "mcq-os-coffman",
    title: "Deadlock conditions",
    difficulty: 2,
    topics: ["deadlock"],
    tags: ["operating-systems", "concurrency"],
    prompt: "Which of the following is NOT one of the four necessary (Coffman) conditions for deadlock?",
    correct: "Preemption of resources",
    distractors: ["Mutual exclusion", "Hold and wait", "Circular wait"],
    explanation:
      "The four conditions are mutual exclusion, hold and wait, NO preemption, and circular wait. Allowing preemption is actually one way to prevent deadlock.",
  }),
  staticMcq({
    ...OS,
    id: "mcq-os-threads-share",
    title: "Threads vs processes",
    difficulty: 1,
    topics: ["threads", "processes"],
    tags: ["operating-systems", "concurrency"],
    prompt: "Which of these is shared by threads of the same process but NOT, by default, by two separate processes?",
    correct: "Heap memory and global variables",
    distractors: ["The call stack", "CPU registers and program counter", "Thread-local storage"],
    explanation:
      "Threads of one process share its address space (heap, globals, open files); each thread has its own stack, registers and thread-local storage. Separate processes have separate address spaces.",
  }),
  staticMcq({
    ...OS,
    id: "mcq-os-semaphore",
    title: "Binary semaphore",
    difficulty: 2,
    topics: ["synchronization", "semaphores"],
    tags: ["operating-systems", "concurrency"],
    prompt:
      "A binary semaphore initialised to 1 guards a critical section. Two threads call wait() on it at the same moment. What happens?",
    correct: "One thread enters; the other blocks until signal() is called",
    distractors: ["Both threads enter the critical section", "Both threads block forever", "The semaphore becomes −1 and both proceed"],
    explanation: "wait() atomically decrements the value if it is positive; the first thread takes it to 0 and enters, the second blocks until the first calls signal().",
  }),
  staticMcq({
    ...OS,
    id: "mcq-os-thrashing",
    title: "Virtual memory symptom",
    difficulty: 2,
    topics: ["virtual-memory", "paging"],
    tags: ["operating-systems", "systems"],
    prompt:
      "As more processes are started, CPU utilisation drops sharply while the disk is busy swapping pages in and out constantly. What is this called?",
    correct: "Thrashing",
    distractors: ["Starvation", "Belady's anomaly", "Priority inversion"],
    explanation:
      "Thrashing happens when the working sets of running processes don't fit in RAM, so the system spends its time servicing page faults instead of doing useful work.",
  }),
  staticMcq({
    ...OS,
    id: "mcq-os-belady",
    title: "Belady's anomaly",
    difficulty: 4,
    topics: ["paging", "page-replacement"],
    tags: ["operating-systems", "systems", "caching"],
    prompt: "Which page-replacement policy can suffer from Belady's anomaly, where giving a process MORE frames causes MORE page faults?",
    correct: "FIFO",
    distractors: ["LRU", "Optimal (Belady's MIN)", "None — adding frames can never increase faults"],
    explanation:
      "LRU and OPT are stack algorithms: the pages held with k frames are always a subset of those held with k + 1 frames, so faults never increase. FIFO lacks that property; the reference string 1 2 3 4 1 2 5 1 2 3 4 5 gives 9 faults with 3 frames but 10 with 4.",
  }),
];

// ───────────────────────────── Networks ─────────────────────────────

const NET = { category: "networks" as const };

export const networkMcqs: McqQuestion[] = [
  staticMcq({
    ...NET,
    id: "mcq-net-tcp-vs-udp",
    title: "TCP vs UDP",
    difficulty: 1,
    topics: ["tcp", "udp", "transport-layer"],
    tags: ["networking"],
    prompt: "Which statement about UDP, compared with TCP, is correct?",
    correct: "It has no connection setup and no delivery or ordering guarantees",
    distractors: [
      "It guarantees ordered delivery but not reliability",
      "It uses a three-way handshake before sending data",
      "It automatically retransmits lost datagrams",
    ],
    explanation:
      "UDP is connectionless and best-effort: datagrams can be lost, duplicated or reordered. That makes it attractive for real-time audio/video, DNS and games, where the application handles loss.",
  }),
  staticMcq({
    ...NET,
    id: "mcq-net-handshake",
    title: "TCP three-way handshake",
    difficulty: 1,
    topics: ["tcp", "handshake"],
    tags: ["networking"],
    prompt: "In the TCP three-way handshake, what does the server send in reply to the client's initial SYN?",
    correct: "SYN-ACK",
    distractors: ["ACK", "FIN", "RST"],
    explanation: "Client → SYN, server → SYN-ACK (its own SYN plus an ACK of the client's), client → ACK. Then data can flow.",
  }),
  staticMcq({
    ...NET,
    id: "mcq-net-dns-resolution",
    title: "DNS resolution",
    difficulty: 2,
    topics: ["dns"],
    tags: ["networking", "web-performance"],
    prompt:
      "A recursive resolver with an empty cache must resolve `api.example.com`. Which server does it query first?",
    correct: "A root name server",
    distractors: ["The authoritative server for example.com", "The .com TLD server", "The web server at api.example.com"],
    explanation:
      "Resolution walks down the hierarchy: root servers point to the .com TLD servers, which point to example.com's authoritative servers, which answer for api.example.com.",
  }),
  staticMcq({
    ...NET,
    id: "mcq-net-http-403",
    title: "HTTP status codes",
    difficulty: 2,
    topics: ["http", "status-codes"],
    tags: ["networking", "rest-api", "backend", "auth"],
    prompt:
      "A request carries a valid, unexpired access token, but the user lacks permission for the requested resource. Which status code should the API return?",
    correct: "403 Forbidden",
    distractors: ["401 Unauthorized", "400 Bad Request", "409 Conflict"],
    explanation:
      "401 means the request is not authenticated (missing or invalid credentials). 403 means the server knows who you are but you are not allowed to do this.",
  }),
  staticMcq({
    ...NET,
    id: "mcq-net-idempotent-methods",
    title: "Idempotent HTTP methods",
    difficulty: 2,
    topics: ["http", "rest"],
    tags: ["networking", "rest-api", "backend"],
    prompt: "Which HTTP method is NOT idempotent by definition?",
    correct: "POST",
    distractors: ["PUT", "DELETE", "GET"],
    explanation:
      "Repeating GET, PUT or DELETE leaves the server in the same state as doing it once. Repeating POST may create a second resource, which is why payment APIs add idempotency keys.",
  }),
  staticMcq({
    ...NET,
    id: "mcq-net-tcp-timeout",
    title: "TCP congestion control",
    difficulty: 4,
    topics: ["tcp", "congestion-control"],
    tags: ["networking", "systems", "distributed-systems"],
    prompt: "In classic TCP Reno, what happens to the congestion window (cwnd) after a retransmission TIMEOUT (not triple duplicate ACKs)?",
    correct: "ssthresh is set to half the current window and cwnd drops to 1 segment, restarting slow start",
    distractors: [
      "cwnd is halved and the sender continues in congestion avoidance (fast recovery)",
      "cwnd is unchanged; only the lost segment is retransmitted",
      "The connection is reset and a new three-way handshake begins",
    ],
    explanation:
      "A timeout signals severe congestion, so Reno collapses cwnd to 1 MSS and slow-starts up to the new ssthresh (half the previous window). Three duplicate ACKs instead trigger fast retransmit/fast recovery, which only halves the window.",
  }),
  generatedMcq({
    ...NET,
    id: "mcq-net-subnetting",
    title: "Subnetting",
    difficulty: 3,
    topics: ["subnetting", "ip-addressing"],
    tags: ["networking", "cloud"],
    generate: (rng) => {
      if (rng() < 0.5) {
        const prefix = randInt(rng, 20, 30);
        const hosts = 2 ** (32 - prefix) - 2;
        return buildMcq(
          rng,
          `How many usable host addresses does an IPv4 subnet with prefix /${prefix} provide?`,
          String(hosts),
          numericDistractors(hosts, [hosts + 2, hosts + 1, 2 ** (31 - prefix) - 2, 2 ** (33 - prefix) - 2].filter((v) => v > 0)).map(String),
          `A /${prefix} leaves ${32 - prefix} host bits: 2^${32 - prefix} = ${hosts + 2} addresses, minus the network and broadcast addresses = ${hosts}.`,
        );
      }
      const prefix = randInt(rng, 25, 29);
      const block = 2 ** (32 - prefix);
      const [a, b, c] = [pick(rng, [10, 172, 192]), randInt(rng, 0, 255), randInt(rng, 0, 255)];
      const d = randInt(rng, 1, 254);
      const net = Math.floor(d / block) * block;
      const ip = (x: number) => `${a}.${b}.${c}.${x}`;
      return buildMcq(
        rng,
        `What is the network address of the host ${ip(d)}/${prefix}?`,
        ip(net),
        [ip(0), ip(net + block - 1), ip(net + 1), ip((net + block) % 256), ip(Math.max(0, net - block))],
        `/${prefix} means blocks of 2^${32 - prefix} = ${block} addresses in the last octet. ${d} falls in the block starting at ${net} (${d} − ${d} mod ${block}), so the network address is ${ip(net)} and the broadcast is ${ip(net + block - 1)}.`,
      );
    },
  }),
];
