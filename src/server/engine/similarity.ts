import "server-only";
import { allBankItems } from "@/server/bank";
import { isTag, skillToTags } from "@/lib/tags";
import type { BankItem, ResumeProfile } from "@/lib/types";
import { CATEGORY_TAGS, roleToTags, scanProse, tagLabel, termToTags } from "./vocab";
import { clamp, joinAnd, unique } from "./util";

/**
 * Resume ↔ item similarity: weighted tag vectors, IDF-weighted over the bank, cosine.
 * The candidate side remembers *where* each tag came from so we can explain the match.
 */

export type EvidenceSource = "skill" | "project" | "experience" | "prose" | "resume" | "focus" | "role";

export interface Evidence {
  /** human label, e.g. the skill as written on the resume ("PostgreSQL") */
  label: string;
  source: EvidenceSource;
  /** project or company name the tag came from */
  context?: string;
}

/** A project or job the LLM can set a story in. */
export interface Anchor {
  name: string;
  kind: "project" | "experience";
  description: string;
  tech: string[];
  tags: string[];
}

export interface CandidateProfile {
  hasResume: boolean;
  /** tag → accumulated weight (capped) */
  weights: Map<string, number>;
  evidence: Map<string, Evidence[]>;
  anchors: Anchor[];
  /** focus-area tags (boosted), in profile order */
  focusTags: string[];
  /** tags sorted by weight, strongest first */
  topTags: string[];
  targetRole: string;
}

const MAX_TAG_WEIGHT = 3;

export function buildCandidateProfile(input: {
  resume: ResumeProfile | null;
  focusAreas: string[];
  targetRole: string;
}): CandidateProfile {
  const weights = new Map<string, number>();
  const evidence = new Map<string, Evidence[]>();
  const add = (tags: readonly string[], w: number, ev: Evidence) => {
    for (const t of tags) {
      if (!isTag(t)) continue;
      weights.set(t, Math.min(MAX_TAG_WEIGHT, (weights.get(t) ?? 0) + w));
      const list = evidence.get(t) ?? [];
      if (!list.some((e) => e.label === ev.label && e.source === ev.source && e.context === ev.context)) list.push(ev);
      evidence.set(t, list);
    }
  };

  const resume = input.resume;
  const anchors: Anchor[] = [];
  if (resume) {
    for (const s of resume.skills ?? []) {
      const conf = Number.isFinite(s.confidence) ? clamp(s.confidence, 0, 1) : 0.5;
      add(termToTags(s.name), 0.5 + 0.8 * conf, { label: s.name, source: "skill" });
    }
    for (const t of resume.tags ?? []) add([t], 0.5, { label: tagLabel(t), source: "resume" });
    for (const p of resume.projects ?? []) {
      const techTags: string[] = [];
      for (const tech of p.tech ?? []) {
        const tags = termToTags(tech);
        techTags.push(...tags);
        add(tags, 0.7, { label: tech, source: "project", context: p.name });
      }
      for (const t of p.tags ?? []) add([t], 0.8, { label: tagLabel(t), source: "project", context: p.name });
      const prose = scanProse(`${p.name} ${p.description ?? ""}`);
      for (const h of prose) add(h.tags, 0.3, { label: tagLabel(h.tags[0]), source: "prose", context: p.name });
      if (p.name?.trim()) {
        anchors.push({
          name: p.name.trim(),
          kind: "project",
          description: p.description ?? "",
          tech: p.tech ?? [],
          tags: unique([...(p.tags ?? []).filter(isTag), ...techTags, ...prose.flatMap((h) => h.tags)]),
        });
      }
    }
    for (const e of resume.experience ?? []) {
      const techTags: string[] = [];
      for (const tech of e.tech ?? []) {
        const tags = termToTags(tech);
        techTags.push(...tags);
        add(tags, 0.8, { label: tech, source: "experience", context: e.company });
      }
      const prose = scanProse((e.highlights ?? []).join(" "));
      for (const h of prose) add(h.tags, 0.3, { label: tagLabel(h.tags[0]), source: "prose", context: e.company });
      if (e.company?.trim()) {
        anchors.push({
          name: e.company.trim(),
          kind: "experience",
          description: [e.role, ...(e.highlights ?? [])].filter(Boolean).join("; "),
          tech: e.tech ?? [],
          tags: unique([...techTags, ...prose.flatMap((h) => h.tags)]),
        });
      }
    }
    for (const h of scanProse(`${resume.headline ?? ""} ${resume.summary ?? ""}`)) {
      add(h.tags, 0.3, { label: tagLabel(h.tags[0]), source: "prose" });
    }
  }

  const focusTags: string[] = [];
  for (const f of input.focusAreas ?? []) {
    const tags = termToTags(f);
    focusTags.push(...tags);
    add(tags, 1.2, { label: tagLabel(tags[0] ?? f), source: "focus" });
  }
  if (input.targetRole) add(roleToTags(input.targetRole), 0.8, { label: input.targetRole, source: "role", context: input.targetRole });

  const topTags = [...weights.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
  return {
    hasResume: Boolean(resume),
    weights,
    evidence,
    anchors,
    focusTags: unique(focusTags),
    topTags,
    targetRole: input.targetRole,
  };
}

const COMPANY_SUFFIX = /\b(?:corp(?:oration)?|inc|ltd|llc|limited|pvt|private|labs?|technolog(?:y|ies)|solutions|systems|software|company|co|gmbh|plc)\.?$/i;

/** Core of a project/company name for matching ("Acme Corp." → "acme"). */
export function anchorCore(name: string): string {
  let n = name.trim().toLowerCase().replace(/[.,]+$/, "");
  for (let i = 0; i < 2; i++) n = n.replace(COMPANY_SUFFIX, "").trim().replace(/[.,]+$/, "");
  return n || name.trim().toLowerCase();
}

/** Does the text mention this project/company (full name, or its core name as a whole word)? */
export function anchorMentioned(text: string, anchorName: string): boolean {
  const t = text.toLowerCase();
  if (t.includes(anchorName.trim().toLowerCase())) return true;
  const core = anchorCore(anchorName);
  if (core.length < 3) return false;
  const esc = core.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${esc}('s)?($|[^a-z0-9])`, "i").test(t);
}

// ───────────── item vectors + IDF over the bank ─────────────

export function itemTagVector(input: { tags: string[]; topics: string[]; category?: keyof typeof CATEGORY_TAGS }): Map<string, number> {
  const v = new Map<string, number>();
  const put = (t: string, w: number) => {
    if (isTag(t)) v.set(t, Math.max(v.get(t) ?? 0, w));
  };
  for (const t of input.tags) for (const tt of isTag(t) ? [t] : skillToTags(t)) put(tt, 1);
  for (const topic of input.topics) for (const t of termToTags(topic)) put(t, 0.7);
  if (input.category) for (const t of CATEGORY_TAGS[input.category]) put(t, 0.8);
  return v;
}

export function bankItemVector(item: BankItem): Map<string, number> {
  return itemTagVector({
    tags: item.tags,
    topics: item.topics,
    category: item.kind === "mcq" ? item.category : undefined,
  });
}

export interface BankIndex {
  size: number;
  idf: Map<string, number>;
  /** idf for tags never seen in the bank */
  maxIdf: number;
  vectors: Map<string, Map<string, number>>;
}

let cachedIndex: { key: string; index: BankIndex } | null = null;

/** IDF over the whole bank (cached; the bank is static at runtime). */
export function getBankIndex(): BankIndex {
  const items = allBankItems();
  const key = `${items.length}:${items[0]?.id ?? ""}:${items[items.length - 1]?.id ?? ""}`;
  if (cachedIndex?.key === key) return cachedIndex.index;
  const df = new Map<string, number>();
  const vectors = new Map<string, Map<string, number>>();
  for (const it of items) {
    const v = bankItemVector(it);
    vectors.set(it.id, v);
    for (const t of v.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  }
  const n = items.length;
  const idf = new Map<string, number>();
  for (const [t, d] of df) idf.set(t, Math.log((n + 1) / (d + 1)) + 1);
  const index: BankIndex = { size: n, idf, maxIdf: Math.log(n + 1) + 1, vectors };
  cachedIndex = { key, index };
  return index;
}

export interface SimilarityResult {
  /** cosine similarity 0..1 */
  score: number;
  /** shared tags, strongest contribution first */
  matched: string[];
}

/** IDF-weighted cosine between the candidate and an item tag vector. */
export function similarity(cp: CandidateProfile, itemVec: Map<string, number>, idx: BankIndex): SimilarityResult {
  if (cp.weights.size === 0 || itemVec.size === 0) return { score: 0, matched: [] };
  const idfOf = (t: string) => idx.idf.get(t) ?? idx.maxIdf;
  // Candidate norm is taken over the bank vocabulary so tags no question can ever match don't dilute scores.
  let cNorm = 0;
  for (const [t, w] of cp.weights) {
    if (idx.size > 0 && !idx.idf.has(t) && !itemVec.has(t)) continue;
    cNorm += (w * idfOf(t)) ** 2;
  }
  let iNorm = 0;
  for (const [t, w] of itemVec) iNorm += (w * idfOf(t)) ** 2;
  const contributions: [string, number][] = [];
  let dot = 0;
  for (const [t, w] of itemVec) {
    const cw = cp.weights.get(t);
    if (!cw) continue;
    const c = cw * idfOf(t) * w * idfOf(t);
    dot += c;
    contributions.push([t, c]);
  }
  if (dot === 0 || cNorm === 0 || iNorm === 0) return { score: 0, matched: [] };
  contributions.sort((a, b) => b[1] - a[1]);
  return { score: clamp(dot / Math.sqrt(cNorm * iNorm), 0, 1), matched: contributions.map(([t]) => t) };
}

// ───────────── explanations ─────────────

/** Similarity good enough to justify personalizing (reframing / a "why this" reason). */
export function isMeaningful(sim: SimilarityResult): boolean {
  return sim.score >= 0.12 && sim.matched.length > 0;
}

/**
 * Deterministic one-sentence reason built from the resume evidence behind the matched tags,
 * e.g. "Matches your experience with PostgreSQL and REST APIs." Null when nothing resume-based matched.
 */
export function matchReason(matched: string[], cp: CandidateProfile): string | null {
  if (!cp.hasResume || matched.length === 0) return null;
  const top = matched.slice(0, 4);
  const evs = top.flatMap((t) => cp.evidence.get(t) ?? []);
  const skillLabels = unique(
    top
      .map((t) => (cp.evidence.get(t) ?? []).find((e) => e.source === "skill" || e.source === "experience" || e.source === "project"))
      .filter((e): e is Evidence => Boolean(e))
      .map((e) => e.label),
  ).slice(0, 3);

  const contextCounts = new Map<string, { n: number; kind: EvidenceSource }>();
  for (const t of top) {
    const seen = new Set<string>();
    for (const e of cp.evidence.get(t) ?? []) {
      if (!e.context || (e.source !== "project" && e.source !== "experience") || seen.has(e.context)) continue;
      seen.add(e.context);
      const c = contextCounts.get(e.context) ?? { n: 0, kind: e.source };
      c.n++;
      contextCounts.set(e.context, c);
    }
  }
  const bestContext = [...contextCounts.entries()].sort((a, b) => b[1].n - a[1].n)[0];

  if (skillLabels.length >= 2 || (skillLabels.length === 1 && !bestContext)) {
    return `Matches your experience with ${joinAnd(skillLabels)}.`;
  }
  if (bestContext) {
    const [name, { kind }] = bestContext;
    const what = joinAnd(unique(top.map(tagLabel)).slice(0, 2));
    return kind === "project"
      ? `Connects to your ${name} project, which involved ${what}.`
      : `Connects to your work at ${name}, which involved ${what}.`;
  }
  const focus = evs.find((e) => e.source === "focus");
  if (focus) return `Targets ${focus.label}, a focus area for your target role.`;
  const resumeTag = evs.find((e) => e.source === "resume" || e.source === "prose");
  if (resumeTag) return `Matches ${resumeTag.label} from your resume.`;
  const role = evs.find((e) => e.source === "role");
  if (role) return `Aligned with your target role (${role.label}).`;
  return null;
}
