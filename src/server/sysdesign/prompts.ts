import "server-only";
import { SYS_DESIGN_STAGES, type SysDesignLevel, type SysDesignPromptView } from "@/lib/diagram";
import type { RoleId } from "@/lib/types";
import { CURATED_PROMPTS, curatedPrompt } from "./catalog";
import type { StageSpec, SysDesignSpec } from "./types";

/*
 * Prompt lookup: curated specs by id, generated specs from a process-local store (generated questions live
 * only in memory — after a restart they are graded against the generic key below, using the title and brief
 * the page echoes back).
 */

interface Stored {
  spec: SysDesignSpec;
  userId: string;
  at: number;
}

const MAX_STORED = 500;
const store = ((globalThis as unknown as { __pmSysDesign?: Map<string, Stored> }).__pmSysDesign ??= new Map());

export function rememberPrompt(userId: string, spec: SysDesignSpec): void {
  store.set(spec.id, { spec, userId, at: Date.now() });
  if (store.size > MAX_STORED) {
    const oldest = [...store.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, store.size - MAX_STORED);
    for (const [id] of oldest) store.delete(id);
  }
}

/** A spec the user may grade against: curated, or generated for this same user. */
export function findPrompt(userId: string, id: string): SysDesignSpec | null {
  const curated = curatedPrompt(id);
  if (curated) return curated;
  const s = store.get(id);
  return s && s.userId === userId ? s.spec : null;
}

export function toPromptView(spec: SysDesignSpec): SysDesignPromptView {
  return {
    id: spec.id,
    title: spec.title,
    brief: spec.brief,
    constraints: spec.constraints,
    level: spec.level,
    roleIds: spec.roleIds,
    source: spec.source,
    stages: SYS_DESIGN_STAGES.map((s) => ({ id: s.id, label: s.label, ask: spec.stages[s.id].ask })),
  };
}

/** Curated prompts, the role's own first (then by level closeness). */
export function curatedFor(roleId: RoleId, level: SysDesignLevel): SysDesignPromptView[] {
  const rank: Record<SysDesignLevel, number> = { junior: 0, mid: 1, senior: 2 };
  const score = (p: SysDesignSpec) => {
    const idx = p.roleIds.indexOf(roleId);
    return (idx < 0 ? 100 : idx * 3) + Math.abs(rank[p.level] - rank[level]);
  };
  return [...CURATED_PROMPTS].sort((a, b) => score(a) - score(b)).map(toPromptView);
}

/** Curated fallback for "new question": the best unseen prompt for the role, else any unseen, else the first. */
export function pickCurated(roleId: RoleId, level: SysDesignLevel, exclude: string[]): SysDesignSpec {
  const seen = new Set(exclude.map((e) => e.toLowerCase()));
  const ordered = curatedFor(roleId, level)
    .map((v) => curatedPrompt(v.id)!)
    .filter(Boolean);
  const fresh = ordered.filter((p) => !seen.has(p.id) && !seen.has(p.title.toLowerCase()));
  const forRole = fresh.filter((p) => p.roleIds.includes(roleId));
  return forRole[0] ?? fresh[0] ?? ordered[0];
}

// ───────────────────────────── generic key ─────────────────────────────

const GENERIC_STAGES: Record<keyof SysDesignSpec["stages"], StageSpec> = {
  requirements: {
    ask: "What must the system do, for whom, and how well?",
    points: [
      { text: "Lists the core functional requirements", keywords: ["functional", "must", "should", "user can", "users can", "feature", "core"] },
      { text: "States non-functional goals: latency, availability, consistency", keywords: ["latency", "availability", "available", "consisten", "durab", "non functional", "sla"] },
      { text: "Makes scope explicit: what is out of scope for now", keywords: ["out of scope", "not in scope", "later", "v1", "mvp", "assume", "assumption"] },
    ],
  },
  estimates: {
    ask: "Roughly how much traffic and data? Which numbers drive the design?",
    points: [
      { text: "Estimates request rate (average and peak)", keywords: ["qps", "rps", "per second", "peak", "requests", "dau", "daily active"] },
      { text: "Estimates storage and growth", keywords: ["storage", "tb", "gb", "per day", "per year", "growth"] },
      { text: "Identifies the read/write ratio or the dominant workload", keywords: ["read heavy", "write heavy", "read/write", "ratio", "reads", "writes"] },
    ],
  },
  high_level: {
    ask: "What are the main components, and how does a request flow through them?",
    points: [
      { text: "Clients reach stateless services through a load balancer or gateway", keywords: ["load balancer", "gateway", "stateless"], kinds: ["lb"] },
      { text: "Chooses a primary data store that fits the access pattern", keywords: ["database", "sql", "nosql", "postgres", "cassandra", "dynamo"], kinds: ["database"] },
      { text: "Uses a cache for hot reads", keywords: ["cache", "redis", "memcache", "cdn"], kinds: ["cache", "cdn"] },
      { text: "Moves slow or bursty work to a queue and workers", keywords: ["queue", "kafka", "async", "worker", "background"], kinds: ["queue"] },
    ],
  },
  deep_dive: {
    ask: "Pick the hardest part and go deep: data model, algorithm, scaling.",
    points: [
      { text: "Defines the data model / API for the core entity", keywords: ["schema", "table", "data model", "api", "endpoint", "primary key"] },
      { text: "Explains how data is partitioned or replicated", keywords: ["shard", "partition", "replica", "replication", "consistent hashing"] },
      { text: "Handles the tricky case (hot keys, concurrency, ordering, failures)", keywords: ["hot key", "race", "concurren", "lock", "idempot", "retry", "ordering"] },
    ],
  },
  tradeoffs: {
    ask: "What did you trade away, and what breaks first as load grows?",
    points: [
      { text: "Names an alternative and why it was not chosen", keywords: ["instead of", "alternative", "rather than", "vs", "versus", "trade off", "tradeoff"] },
      { text: "Identifies bottlenecks and single points of failure", keywords: ["bottleneck", "single point of failure", "spof", "hot spot", "breaks first"] },
      { text: "Covers failure handling and degradation", keywords: ["failover", "fallback", "degrad", "retry", "timeout", "circuit breaker"] },
    ],
  },
};

/** Grading key for a question we no longer (or never) had a spec for. */
export function genericSpec(id: string, title: string, brief: string, level: SysDesignLevel = "mid"): SysDesignSpec {
  return {
    id,
    title: title.trim() || "System design",
    brief: brief.trim(),
    constraints: [],
    level,
    roleIds: [],
    source: "generated",
    stages: GENERIC_STAGES,
    deepDives: [
      "Which component fails first if traffic grows ten times, and what would you change?",
      "Walk me through your data model for the most important entity. Why that key?",
      "What happens to an in-flight request if one of your services crashes halfway through?",
    ],
  };
}

export { GENERIC_STAGES };
