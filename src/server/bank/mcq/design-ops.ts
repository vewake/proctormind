import type { McqQuestion } from "@/lib/types";
import { pick, randInt } from "../rng";
import { buildMcq, fmtInt, fmtNum, generatedMcq, staticMcq } from "./_kit";

// ───────────────────────────── System design ─────────────────────────────

const SD = { category: "system_design" as const };

export const systemDesignMcqs: McqQuestion[] = [
  staticMcq({
    ...SD,
    id: "mcq-sd-cache-aside-write",
    title: "Cache-aside on writes",
    difficulty: 2,
    topics: ["caching", "consistency"],
    tags: ["system-design", "caching", "redis", "backend"],
    prompt:
      "A service reads user profiles with the cache-aside pattern (check Redis, fall back to the database and populate the cache). When a profile is updated, which approach keeps stale reads shortest with the least complexity?",
    correct: "Write to the database, then delete the cache key",
    distractors: [
      "Update the cache first, then write to the database",
      "Leave the cache alone and rely on a 24-hour TTL",
      "Write to the database and never cache profiles again",
    ],
    explanation:
      "Deleting the key after the database write means the next read repopulates it from the source of truth. Updating the cache first can leave it holding a value whose database write later fails, and a long TTL serves stale data for hours.",
  }),
  staticMcq({
    ...SD,
    id: "mcq-sd-consistent-hashing",
    title: "Adding a cache node",
    difficulty: 3,
    topics: ["consistent-hashing", "sharding"],
    tags: ["system-design", "distributed-systems", "caching"],
    prompt:
      "Keys are spread over 10 cache nodes. You add an 11th node. Roughly what fraction of keys move with `hash(key) mod N` versus consistent hashing?",
    correct: "Most keys move with mod N; about 1/11 move with consistent hashing",
    distractors: [
      "About 1/11 move in both schemes",
      "Most keys move in both schemes",
      "No keys move with mod N; about half move with consistent hashing",
    ],
    explanation:
      "Changing N changes `hash mod N` for almost every key, flushing the cache. On a consistent-hash ring the new node only takes over the arc it lands on, about 1/(N+1) of the keys.",
  }),
  staticMcq({
    ...SD,
    id: "mcq-sd-idempotency-key",
    title: "Safe payment retries",
    difficulty: 2,
    topics: ["idempotency", "retries"],
    tags: ["system-design", "payments", "rest-api", "backend"],
    prompt:
      "A mobile client retries `POST /payments` when a request times out, and some customers get charged twice. What is the standard fix?",
    correct: "The client sends an idempotency key and the server returns the stored result for a repeated key",
    distractors: [
      "Switch the endpoint from POST to PUT",
      "Increase the client timeout so retries never happen",
      "Put a load balancer in front of the payment service",
    ],
    explanation:
      "A timeout does not tell the client whether the charge happened, so retries must be safe. Storing the outcome per idempotency key turns a duplicate request into a read of the first result. Changing the verb or the timeout does not remove the ambiguity.",
  }),
  staticMcq({
    ...SD,
    id: "mcq-sd-quorum",
    title: "Quorum reads and writes",
    difficulty: 3,
    topics: ["replication", "consistency"],
    tags: ["system-design", "distributed-systems", "databases"],
    prompt:
      "A key-value store keeps N = 5 replicas of each key. Which write quorum W and read quorum R guarantee that every read overlaps the latest successful write?",
    correct: "W = 3, R = 3",
    distractors: ["W = 2, R = 2", "W = 1, R = 3", "W = 3, R = 2"],
    explanation:
      "A read is guaranteed to see the latest write when the read and write sets must intersect: R + W > N. Only 3 + 3 = 6 > 5; the other pairs sum to 4 or 5, so a read can miss every replica that took the write.",
  }),
  generatedMcq({
    ...SD,
    id: "mcq-sd-average-qps",
    title: "Requests per second estimate",
    difficulty: 2,
    topics: ["capacity-estimation"],
    tags: ["system-design", "backend", "math"],
    generate: (rng) => {
      const users = pick(rng, [2, 4, 5, 8, 10, 20, 50]); // million daily active users
      const perUser = pick(rng, [4, 5, 10, 20, 25, 40]);
      const perDay = users * perUser * 1_000_000;
      // 1 day ≈ 10^5 seconds for back-of-the-envelope maths
      const qps = perDay / 100_000;
      const fmt = (x: number) => `about ${fmtInt(x)} requests/s`;
      return buildMcq(
        rng,
        `An app has ${users} million daily active users, each making about ${perUser} API requests a day, spread evenly. Using 1 day ≈ 10^5 seconds, what is the average load?`,
        fmt(qps),
        [fmt(qps * 10), fmt(qps / 10), fmt(qps * 60), fmt(qps * 24), fmt(qps / 24)],
        `${users} million × ${perUser} = ${fmtInt(perDay)} requests a day; ÷ 10^5 s ≈ ${fmtInt(qps)} requests/s on average (peak is usually a few times higher).`,
      );
    },
  }),
];

// ───────────────────────────── DevOps / SRE ─────────────────────────────

const OPS = { category: "devops" as const };

export const devopsMcqs: McqQuestion[] = [
  staticMcq({
    ...OPS,
    id: "mcq-devops-docker-layer-cache",
    title: "Dockerfile layer caching",
    difficulty: 1,
    topics: ["docker", "build-caching"],
    tags: ["devops", "docker", "containers", "ci-cd"],
    prompt:
      "Every commit rebuilds a Node.js image and `npm ci` reruns for five minutes, even when dependencies did not change. Which Dockerfile change helps most?",
    correct: "Copy package.json and the lock file, run npm ci, then copy the rest of the source",
    distractors: [
      "Copy the whole source tree first, then run npm ci",
      "Add `--no-cache` to docker build",
      "Use a larger base image that includes more tools",
    ],
    explanation:
      "Docker reuses a cached layer only while every earlier layer is unchanged. Copying just the dependency manifests first keeps the npm ci layer cached until they change; copying all the source first invalidates it on every commit.",
  }),
  staticMcq({
    ...OPS,
    id: "mcq-devops-readiness-probe",
    title: "Failing readiness probe",
    difficulty: 2,
    topics: ["kubernetes", "health-checks"],
    tags: ["devops", "kubernetes", "containers"],
    prompt:
      "In Kubernetes, a running pod starts failing its readiness probe (its liveness probe still passes). What happens?",
    correct: "It is removed from the Service's endpoints until the probe passes again",
    distractors: [
      "The container is restarted immediately",
      "The pod is deleted and rescheduled on another node",
      "Nothing changes until the liveness probe also fails",
    ],
    explanation:
      "Readiness controls whether a pod receives traffic: failing pods are taken out of Service endpoints but keep running. Restarts are driven by the liveness probe.",
  }),
  staticMcq({
    ...OPS,
    id: "mcq-devops-sigterm",
    title: "Graceful container shutdown",
    difficulty: 2,
    topics: ["linux-signals", "containers"],
    tags: ["devops", "docker", "linux"],
    prompt:
      "`docker stop` is run on a container whose web server ignores signals. What happens by default?",
    correct: "It receives SIGTERM, and after a 10-second grace period SIGKILL",
    distractors: [
      "It receives SIGKILL immediately",
      "It receives SIGHUP and is restarted",
      "It keeps running until the server exits on its own",
    ],
    explanation:
      "Docker sends SIGTERM so the process can drain and exit, then SIGKILL once the grace period (10 s by default) expires. A server that ignores SIGTERM is therefore killed abruptly, dropping in-flight requests.",
  }),
  generatedMcq({
    ...OPS,
    id: "mcq-devops-error-budget",
    title: "Error budget from an SLO",
    difficulty: 2,
    topics: ["slo", "error-budget"],
    tags: ["devops", "cloud", "math"],
    generate: (rng) => {
      const [slo, sloText] = pick(rng, [
        [99, "99%"],
        [99.5, "99.5%"],
        [99.9, "99.9%"],
        [99.95, "99.95%"],
      ] as [number, string][]);
      const days = pick(rng, [7, 14, 28, 30]);
      const minutes = days * 24 * 60;
      const budget = (minutes * (100 - slo)) / 100;
      const fmt = (m: number) => `${fmtNum(m, 2)} minutes`;
      const off = randInt(rng, 2, 3);
      return buildMcq(
        rng,
        `A service has an availability SLO of ${sloText} measured over ${days} days. How much total downtime does its error budget allow in that window?`,
        fmt(budget),
        [fmt(budget * 10), fmt(budget / 10), fmt(budget / 24), fmt((days * 24 * (100 - slo)) / 100), fmt(budget * off)],
        `The budget is the allowed unavailability: ${days} × 24 × 60 = ${fmtInt(minutes)} minutes × ${fmtNum(100 - slo, 2)}% = ${fmt(budget)}.`,
      );
    },
  }),
];
