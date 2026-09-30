import "server-only";
import { isTag, type Tag } from "@/lib/tags";
import type {
  ResumeEducation,
  ResumeExperience,
  ResumeProfile,
  ResumeProject,
  ResumeSkill,
  SkillCategory,
} from "@/lib/types";
import { categoryFor, lookupSkill, scanText, tagsForSkill, tagsInText } from "./lexicon";
import { firstSentences, parseDateToken, stripBullet, truncate, yearsFromRanges } from "./text";

/**
 * Deterministic post-processing applied to EVERY profile (LLM text, vision, heuristic, user edits):
 * canonical tags only, deduped skills, clamped confidences, bounded lengths, tags ordered by evidence.
 */

export const SKILL_CATEGORIES: SkillCategory[] = [
  "language",
  "framework",
  "database",
  "cloud",
  "tool",
  "concept",
  "other",
];

/** Loose input shape: anything the LLM, the heuristic parser or the editor might hand us. */
export interface RawResume {
  name?: string | null;
  email?: string | null;
  headline?: string | null;
  summary?: string | null;
  skills?: { name?: string | null; category?: string | null; confidence?: number | null }[] | null;
  projects?:
    | { name?: string | null; description?: string | null; tech?: string[] | null; tags?: string[] | null }[]
    | null;
  experience?:
    | {
        company?: string | null;
        role?: string | null;
        start?: string | null;
        end?: string | null;
        highlights?: string[] | null;
        tech?: string[] | null;
      }[]
    | null;
  education?:
    | { institution?: string | null; degree?: string | null; field?: string | null; year?: string | null }[]
    | null;
  yearsOfExperience?: number | null;
}

const PLACEHOLDER = /^(?:n\/?a|none|null|undefined|unknown|not\s+(?:specified|provided|available|mentioned)|-+|—|\?)$/i;

function str(v: string | null | undefined, max: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.replace(/\s+/g, " ").trim();
  if (!t || PLACEHOLDER.test(t)) return undefined;
  return truncate(t, max);
}

function clamp01(n: unknown, fallback: number): number {
  const x = typeof n === "number" && Number.isFinite(n) ? n : fallback;
  // some models answer on a 0..10 or 0..100 scale
  const scaled = x > 1 && x <= 10 ? x / 10 : x > 10 && x <= 100 ? x / 100 : x;
  return Math.round(Math.min(1, Math.max(0.05, scaled)) * 100) / 100;
}

/** Dedupe key for skill/tech names: "Node.js" ≡ "NodeJS" ≡ "node". */
export function skillKey(name: string): string {
  const display = lookupSkill(name)?.display ?? name;
  return display.toLowerCase().replace(/[^a-z0-9+#]/g, "");
}

/** Prefer the canonical spelling for known terms typed in lowercase ("postgresql" → "PostgreSQL"). */
function prettySkillName(name: string): string {
  const cleaned = name.replace(/\s+/g, " ").replace(/^[\s\-–—•*·:,;]+|[\s\-–—•*·:,;.]+$/g, "").trim();
  if (!cleaned) return "";
  if (cleaned === cleaned.toLowerCase() || cleaned === cleaned.toUpperCase()) {
    const hit = lookupSkill(cleaned);
    if (hit) return hit.display;
    if (cleaned === cleaned.toLowerCase() && cleaned.length > 3) {
      return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    }
  }
  return cleaned;
}

function cleanList(items: (string | null | undefined)[] | null | undefined, maxItems: number, maxLen = 40): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const it of items ?? []) {
    if (typeof it !== "string") continue;
    const name = prettySkillName(it);
    if (!name || name.length > maxLen) continue;
    const key = skillKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= maxItems) break;
  }
  return out;
}

/** Free-form tag strings ("Rate Limiting", "rest_api") → canonical tags. */
function normalizeTagList(tags: (string | null | undefined)[] | null | undefined): Tag[] {
  const out = new Set<Tag>();
  for (const raw of tags ?? []) {
    if (typeof raw !== "string") continue;
    const kebab = raw.toLowerCase().trim().replace(/[\s_/]+/g, "-");
    if (isTag(kebab)) out.add(kebab);
    else for (const t of tagsForSkill(raw)) out.add(t);
  }
  return [...out];
}

function isCategory(c: unknown): c is SkillCategory {
  return typeof c === "string" && (SKILL_CATEGORIES as string[]).includes(c);
}

function normalizeSkills(raw: RawResume["skills"]): ResumeSkill[] {
  const byKey = new Map<string, ResumeSkill>();
  for (const s of raw ?? []) {
    if (!s || typeof s.name !== "string") continue;
    const name = prettySkillName(s.name);
    if (!name || name.length > 48 || name.split(" ").length > 6) continue;
    const key = skillKey(name);
    if (!key) continue;
    const given = typeof s.category === "string" ? s.category.toLowerCase().trim() : "";
    const inferred = categoryFor(lookupSkill(name)?.term ?? name, tagsForSkill(name));
    const category: SkillCategory =
      isCategory(given) && !(given === "other" && inferred !== "other") ? given : inferred;
    const confidence = clamp01(s.confidence, 0.6);
    const prev = byKey.get(key);
    if (prev) prev.confidence = Math.max(prev.confidence, confidence);
    else byKey.set(key, { name, category, confidence });
  }
  return [...byKey.values()].slice(0, 60);
}

function normalizeProjects(raw: RawResume["projects"]): ResumeProject[] {
  const out: ResumeProject[] = [];
  const seen = new Set<string>();
  for (const p of raw ?? []) {
    if (!p) continue;
    const description = firstSentences(p.description ?? "", 2, 280);
    const name = str(p.name, 80) ?? (description ? truncate(description, 40) : undefined);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    let tech = cleanList(p.tech, 12);
    if (tech.length === 0) {
      tech = scanText(`${name}\n${description}`)
        .filter((m) => m.entry.category !== "concept")
        .map((m) => m.entry.display)
        .slice(0, 8);
    }
    const tags = new Set<Tag>(normalizeTagList(p.tags));
    for (const t of tech) for (const tag of tagsForSkill(t)) tags.add(tag);
    for (const tag of tagsInText(`${name}. ${description}`)) tags.add(tag);
    out.push({ name, description, tech, tags: [...tags].slice(0, 12) });
    if (out.length >= 12) break;
  }
  return out;
}

function normalizeExperience(raw: RawResume["experience"]): ResumeExperience[] {
  const out: ResumeExperience[] = [];
  for (const e of raw ?? []) {
    if (!e) continue;
    const company = str(e.company, 80);
    const role = str(e.role, 80);
    if (!company && !role) continue;
    const highlights = (e.highlights ?? [])
      .filter((h): h is string => typeof h === "string")
      .map((h) => truncate(stripBullet(h), 220))
      .filter(Boolean)
      .slice(0, 6);
    let tech = cleanList(e.tech, 15);
    if (tech.length === 0 && highlights.length) {
      tech = scanText(highlights.join("\n"))
        .filter((m) => m.entry.category !== "concept")
        .map((m) => m.entry.display)
        .slice(0, 10);
    }
    const item: ResumeExperience = { company: company ?? "", role: role ?? "", highlights, tech };
    const start = str(e.start, 24);
    const end = str(e.end, 24);
    if (start) item.start = start;
    if (end) item.end = /^(present|current|now|ongoing)$/i.test(end) ? "Present" : end;
    out.push(item);
    if (out.length >= 12) break;
  }
  return out;
}

function normalizeEducation(raw: RawResume["education"]): ResumeEducation[] {
  const out: ResumeEducation[] = [];
  for (const e of raw ?? []) {
    if (!e) continue;
    const institution = str(e.institution, 100);
    const degree = str(e.degree, 80);
    if (!institution && !degree) continue;
    const item: ResumeEducation = { institution: institution ?? "" };
    if (degree) item.degree = degree;
    const field = str(e.field, 80);
    if (field) item.field = field;
    const year = str(e.year, 24);
    if (year) item.year = year;
    out.push(item);
    if (out.length >= 6) break;
  }
  return out;
}

function yearsFromExperience(exp: ResumeExperience[]): number | undefined {
  const ranges = exp
    .filter((e) => e.start)
    .map((e) => ({
      start: parseDateToken(e.start ?? ""),
      end: e.end ? parseDateToken(e.end, true) : null,
    }));
  if (!ranges.some((r) => r.start != null && r.end != null)) return exp.length === 0 ? 0 : undefined;
  return yearsFromRanges(ranges);
}

/**
 * Evidence strength per canonical tag, 0..1. Skills count by confidence; project and work usage
 * count more than a bare skills-section listing. Used to order `tags` and to pick focus areas.
 */
export function tagStrengths(profile: Pick<ResumeProfile, "skills" | "projects" | "experience">): Map<Tag, number> {
  const raw = new Map<Tag, number>();
  const add = (tags: readonly Tag[], w: number, primaryOnlyFull = true) => {
    tags.forEach((t, i) => raw.set(t, (raw.get(t) ?? 0) + (i === 0 || !primaryOnlyFull ? w : w * 0.6)));
  };
  for (const s of profile.skills) add(tagsForSkill(s.name), 0.5 * (0.4 + 0.6 * s.confidence));
  for (const p of profile.projects) {
    add(p.tags.filter(isTag), 0.25, false);
    for (const t of p.tech) add(tagsForSkill(t), 0.15);
  }
  for (const e of profile.experience) {
    for (const t of e.tech) add(tagsForSkill(t), 0.35);
    add(tagsInText(e.highlights.join("\n")), 0.2, false);
  }
  const out = new Map<Tag, number>();
  for (const [t, v] of raw) out.set(t, Math.round((1 - Math.exp(-v)) * 1000) / 1000);
  return out;
}

export function normalizeProfile(raw: RawResume, parsedBy: ResumeProfile["parsedBy"]): ResumeProfile {
  const skills = normalizeSkills(raw.skills);
  const projects = normalizeProjects(raw.projects);
  const experience = normalizeExperience(raw.experience);
  const education = normalizeEducation(raw.education);

  const strengths = tagStrengths({ skills, projects, experience });
  const tags = [...strengths.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([t]) => t)
    .filter(isTag);

  const profile: ResumeProfile = { skills, projects, experience, education, tags, parsedBy };
  const name = str(raw.name, 80);
  if (name) profile.name = name;
  const email = str(raw.email, 120);
  if (email && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) profile.email = email.toLowerCase();
  const headline = str(raw.headline, 120);
  if (headline) profile.headline = headline;
  const summary = raw.summary ? firstSentences(raw.summary, 3, 480) : "";
  if (summary) profile.summary = summary;

  const yoe =
    typeof raw.yearsOfExperience === "number" && Number.isFinite(raw.yearsOfExperience)
      ? Math.round(Math.min(50, Math.max(0, raw.yearsOfExperience)) * 10) / 10
      : yearsFromExperience(experience);
  if (yoe !== undefined) profile.yearsOfExperience = yoe;
  return profile;
}

/** Plain-text rendering of a profile (stored as `resumeText` for image uploads). */
export function profileToText(p: ResumeProfile): string {
  const lines: string[] = [];
  if (p.name) lines.push(p.name);
  if (p.email) lines.push(p.email);
  if (p.headline) lines.push(p.headline);
  if (p.summary) lines.push("", "SUMMARY", p.summary);
  if (p.skills.length) lines.push("", "SKILLS", p.skills.map((s) => s.name).join(", "));
  if (p.experience.length) {
    lines.push("", "EXPERIENCE");
    for (const e of p.experience) {
      const dates = [e.start, e.end].filter(Boolean).join(" – ");
      lines.push([e.role, e.company].filter(Boolean).join(" — ") + (dates ? `  (${dates})` : ""));
      for (const h of e.highlights) lines.push(`• ${h}`);
      if (e.tech.length) lines.push(`Tech: ${e.tech.join(", ")}`);
    }
  }
  if (p.projects.length) {
    lines.push("", "PROJECTS");
    for (const pr of p.projects) {
      lines.push(pr.name + (pr.tech.length ? ` | ${pr.tech.join(", ")}` : ""));
      if (pr.description) lines.push(`• ${pr.description}`);
    }
  }
  if (p.education.length) {
    lines.push("", "EDUCATION");
    for (const ed of p.education) {
      lines.push([ed.institution, [ed.degree, ed.field].filter(Boolean).join(" in "), ed.year].filter(Boolean).join(" — "));
    }
  }
  return lines.join("\n").trim();
}
