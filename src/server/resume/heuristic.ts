import "server-only";
import type { SkillCategory } from "@/lib/types";
import { KNOWN_UNTAGGED_TOOLS, SPOKEN_LANGUAGES, lookupSkill, normalizeItem, scanText, tagsForSkill } from "./lexicon";
import type { RawResume } from "./normalize";
import {
  cleanText,
  findDateRange,
  firstSentences,
  isBullet,
  stripBullet,
  stripDates,
  yearsFromRanges,
  type DateRange,
} from "./text";

/**
 * Heuristic resume parser (no LLM): section detection by headings, dictionary NER over the tag
 * lexicon, project/experience/education grouping by bullet structure, years from date ranges.
 */

type SectionKind = "header" | "summary" | "skills" | "experience" | "projects" | "education" | "coursework" | "other";

const HEADINGS: [Exclude<SectionKind, "header">, RegExp][] = [
  [
    "experience",
    /^(?:(?:work|professional|relevant|industry|internship)\s+)?(?:experience|employment(?:\s+history)?|work\s+history|internships?(?:\s+experience)?|career(?:\s+history)?)$/,
  ],
  [
    "projects",
    /^(?:(?:personal|academic|selected|key|side|major|technical|notable|other|relevant)\s+)?projects?(?:\s+(?:&|and)\s+\w+)?$/,
  ],
  [
    "education",
    /^(?:education(?:al)?(?:\s+(?:background|qualifications?|details))?|academics?|academic\s+(?:background|qualifications?|details)|qualifications?)$/,
  ],
  [
    "skills",
    /^(?:(?:technical|core|key|relevant|professional|it|computer|programming)\s+)?(?:skills?|competenc(?:y|ies)|proficienc(?:y|ies))(?:\s+(?:&|and)\s+\w+(?:\s+\w+)?)?$|^(?:technologies|tech(?:nical)?\s+stack|tools(?:\s+(?:&|and)\s+technologies)?|technical\s+expertise|expertise|languages(?:\s+(?:&|and)\s+(?:tools|frameworks|technologies))?|programming\s+languages)$/,
  ],
  ["summary", /^(?:(?:professional|career)\s+)?(?:summary|profile|objective|about(?:\s+me)?|overview)$/],
  ["coursework", /^(?:relevant\s+)?(?:course\s*work|courses)$/],
  [
    "other",
    /^(?:certifications?(?:\s+(?:&|and)\s+\w+)?|certificates|achievements?(?:\s+(?:&|and)\s+\w+)?|awards?(?:\s+(?:&|and)\s+\w+)?|honou?rs|publications?|activities|extra[\s-]?curricular(?:\s+activities)?|leadership(?:\s+(?:&|and)\s+\w+)?|volunteer(?:ing)?(?:\s+experience)?|interests|hobbies|positions?\s+of\s+responsibility|references|accomplishments|involvement|open\s+source(?:\s+contributions?)?)$/,
  ],
];

function headingKind(line: string): Exclude<SectionKind, "header"> | null {
  if (line.length > 50) return null;
  let t = line.replace(/^[^\p{L}]+|[^\p{L})]+$/gu, "").replace(/\s+/g, " ").trim();
  // "P R O J E C T S" → "PROJECTS"
  if (/^(?:\p{L} ){2,}\p{L}$/u.test(t)) t = t.replace(/ /g, "");
  t = t.toLowerCase();
  if (!t || t.split(" ").length > 5) return null;
  for (const [kind, re] of HEADINGS) if (re.test(t)) return kind;
  return null;
}

interface Section {
  kind: SectionKind;
  lines: string[];
}

function splitSections(lines: string[]): Section[] {
  const sections: Section[] = [{ kind: "header", lines: [] }];
  let cur = sections[0];
  for (const line of lines) {
    if (!line) continue;
    const kind = headingKind(line);
    if (kind) {
      cur = { kind, lines: [] };
      sections.push(cur);
      continue;
    }
    // inline heading: "Skills: Python, Java" / "Summary: …"
    const colon = line.indexOf(":");
    if (colon > 0 && colon <= 30) {
      const inline = headingKind(line.slice(0, colon));
      const rest = line.slice(colon + 1).trim();
      if (inline && inline !== "other" && rest && !(cur.kind === "skills" && inline === "skills")) {
        cur = { kind: inline, lines: [rest] };
        sections.push(cur);
        continue;
      }
    }
    cur.lines.push(line);
  }
  return sections;
}

// ───────────────────────────── header: name, email, headline ─────────────────────────────

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE_RE = /\+?\d[\d\s().-]{7,}\d/;
const URL_RE = /(?:https?:\/\/|www\.)|(?:linkedin|github|gitlab|leetcode|portfolio|behance)\b|\.(?:com|io|dev|me|in|org)\b/i;

function isContactLine(l: string): boolean {
  return EMAIL_RE.test(l) || PHONE_RE.test(l) || URL_RE.test(l);
}

function titleCase(s: string): string {
  return s
    .toLowerCase()
    .split(/(\s+|-)/)
    .map((w) => (w.trim() && w !== "-" ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join("");
}

function findName(lines: string[]): { name?: string; index: number } {
  for (let i = 0; i < Math.min(lines.length, 6); i++) {
    const raw = lines[i]
      .replace(/\b(?:resume|curriculum vitae|cv)\b/gi, "")
      .split(/\s[|•·]\s|\s{2,}/)[0]
      .trim();
    if (!raw || isContactLine(raw) || raw.length > 48) continue;
    if (/\d/.test(raw)) continue;
    const words = raw.split(/\s+/);
    if (words.length < 2 || words.length > 5) continue;
    if (!words.every((w) => /^[\p{Lu}][\p{L}.'’-]*$/u.test(w) || /^[\p{L}.'’-]+$/u.test(w))) continue;
    if (headingKind(raw)) continue;
    const name = raw === raw.toUpperCase() ? titleCase(raw) : raw;
    return { name, index: i };
  }
  return { index: -1 };
}

// ───────────────────────────── skills ─────────────────────────────

interface Evidence {
  name: string;
  category: SkillCategory;
  confidence: number;
  mentions: number;
}

const SOFT_SKILLS = new Set([
  "communication", "teamwork", "leadership", "time management", "critical thinking", "public speaking",
  "adaptability", "collaboration", "team player", "creativity", "attention to detail", "work ethic",
  "interpersonal skills", "presentation", "negotiation", "management", "multitasking", "self-motivated",
]);

function labelCategory(label: string): SkillCategory | "skip" | null {
  const l = label.toLowerCase();
  if (/soft|interpersonal|personal|spoken|human/.test(l)) return "skip";
  if (/lang/.test(l)) return "language";
  if (/framework|librar/.test(l)) return "framework";
  if (/database|\bdbs?\b|storage|data\s*stores?/.test(l)) return "database";
  if (/cloud|devops|infra/.test(l)) return "cloud";
  if (/tool|platform|software|technolog|ide|environment/.test(l)) return "tool";
  if (/concept|course|fundamental|core|cs\b|computer science|areas|interests|knowledge/.test(l)) return "concept";
  return null;
}

function splitItems(body: string): string[] {
  // "AWS (EC2, S3)" → "AWS, EC2, S3"
  const flat = body.replace(/\(([^)]*)\)/g, ", $1").replace(/[()]/g, " ");
  const out: string[] = [];
  for (const piece of flat.split(/\s*[,;|•·▪●◦‣]\s*|\s+[-–—]\s+|\s+and\s+|\s+&\s+/i)) {
    const item = piece.trim();
    if (!item) continue;
    if (item.includes("/") && !lookupSkill(item) && tagsForSkill(item).length === 0) {
      out.push(...item.split("/").map((s) => s.trim()).filter(Boolean));
    } else out.push(item);
  }
  return out;
}

function collectListSkills(
  lines: string[],
  ev: Map<string, Evidence>,
  baseConfidence: number,
  opts: { knownOnly?: boolean; defaultCategory?: SkillCategory } = {},
) {
  for (const rawLine of lines) {
    const line = stripBullet(rawLine);
    let label = "";
    let body = line;
    const colon = line.indexOf(":");
    if (colon > 0 && colon <= 32) {
      label = line.slice(0, colon);
      body = line.slice(colon + 1);
    }
    const labelCat = label ? labelCategory(label) : null;
    if (labelCat === "skip") continue;
    for (const item of splitItems(body)) {
      const norm = normalizeItem(item);
      if (!norm || norm.length > 40 || norm.split(" ").length > 5 || !/\p{L}/u.test(norm)) continue;
      if (SPOKEN_LANGUAGES.has(norm) || SOFT_SKILLS.has(norm)) continue;
      if (/^(?:and|or|etc|basic|intermediate|advanced|proficient|familiar|beginner|expert)$/i.test(norm)) continue;
      const hit = lookupSkill(item);
      const tags = tagsForSkill(item);
      if (opts.knownOnly && !hit && tags.length === 0) continue;
      const name = hit?.display ?? item.replace(/[.:]+$/, "").trim();
      const category: SkillCategory =
        hit?.category ??
        (KNOWN_UNTAGGED_TOOLS.has(norm) ? "tool" : null) ??
        (labelCat as SkillCategory | null) ??
        opts.defaultCategory ??
        (tags.length ? "concept" : "other");
      addEvidence(ev, name, category, baseConfidence);
    }
  }
}

function addEvidence(ev: Map<string, Evidence>, name: string, category: SkillCategory, conf: number, count = 1) {
  const key = name.toLowerCase().replace(/[^a-z0-9+#]/g, "");
  if (!key) return;
  const prev = ev.get(key);
  if (prev) {
    prev.confidence = Math.max(prev.confidence, conf);
    prev.mentions += count;
    if (prev.category === "other" && category !== "other") prev.category = category;
  } else ev.set(key, { name, category, confidence: conf, mentions: count });
}

/** Terms that are evidence for tags but read badly as a "skill" chip. */
const NOT_A_SKILL = new Set([
  "backend", "back-end", "back end", "frontend", "front-end", "front end", "full stack", "full-stack", "fullstack",
  "mobile app", "mobile apps", "problem solving", "embeddings", "event-driven", "scalability", "high availability",
  "monitoring", "observability", "serverless", "shell", "http", "dns",
]);

function scanSkills(text: string, ev: Map<string, Evidence>, conf: number) {
  for (const m of scanText(text)) {
    if (NOT_A_SKILL.has(m.entry.term)) continue;
    addEvidence(ev, m.entry.display, m.entry.category, conf, m.count);
  }
}

// ───────────────────────────── grouping entries ─────────────────────────────

interface Entry {
  header: string[];
  body: string[];
}

/** Group lines into entries: non-bullet header line(s) followed by bullets/description lines. */
function groupEntries(lines: string[]): Entry[] {
  const entries: Entry[] = [];
  let cur: Entry | null = null;
  for (const line of lines) {
    if (isBullet(line)) {
      if (!cur) {
        cur = { header: [], body: [] };
        entries.push(cur);
      }
      cur.body.push(stripBullet(line));
      continue;
    }
    // wrapped continuation of the previous bullet ("…using Redis and\nPostgreSQL for …")
    const prev = cur?.body[cur.body.length - 1];
    if (cur && prev !== undefined && (/^[\p{Ll}(]/u.test(line) || /[,\-–(]$|\b(?:and|or|with|of|to|for|the|a|in)$/i.test(prev))) {
      cur.body[cur.body.length - 1] = `${prev} ${line}`;
      continue;
    }
    const hasDate = findDateRange(line) !== null;
    const looksLikeHeader =
      line.length <= 90
        ? /[|—–:]|\s-\s/.test(line) || hasDate || !/[.!?]$/.test(line)
        : line.length <= 180 && (hasDate || /\s\|\s/.test(line));
    if (!cur || (cur.body.length > 0 && looksLikeHeader) || (cur.header.length >= 3 && looksLikeHeader)) {
      cur = { header: [line], body: [] };
      entries.push(cur);
    } else if (cur.body.length === 0 && looksLikeHeader && line.length <= 90) {
      cur.header.push(line);
    } else {
      cur.body.push(line);
    }
  }
  return entries;
}

const SEP_RE = /\s+[|•·]\s+|\s+[—–]\s+|\s+-\s+|:\s+|\s{3,}/;

// ───────────────────────────── projects ─────────────────────────────

const TECH_LINE_RE = /^(?:tech(?:nologies|nology)?(?:\s+stack)?|stack|tools(?:\s+used)?|built\s+with|skills\s+used)\s*[:\-–]\s*/i;

function parseProjects(lines: string[]): NonNullable<RawResume["projects"]> {
  let entries = groupEntries(lines);
  // bullets-only section: "• ShopStream: built …" → one project per bullet
  if (entries.length === 1 && entries[0].header.length === 0 && entries[0].body.length > 0) {
    entries = entries[0].body.map((b) => {
      const m = b.match(/^([^:–—|]{2,60})\s*[:–—|]\s*(.+)$/);
      return m ? { header: [m[1]], body: [m[2]] } : { header: [], body: [b] };
    });
  }
  const out: NonNullable<RawResume["projects"]> = [];
  for (const e of entries) {
    const headerLine = stripDates(e.header.join(" | "));
    const parts = headerLine.split(SEP_RE).map((p) => p.trim()).filter(Boolean);
    let name = (parts[0] ?? "").replace(/\s*[([].*$/, "").trim();
    const subtitles: string[] = [];
    const tech = new Set<string>();
    for (const part of parts.slice(1)) {
      const found = scanText(part, { listContext: true }).filter((m) => m.entry.category !== "concept");
      const listy = /,/.test(part) || part.split(/\s+/).length <= 3;
      if (found.length && listy) found.forEach((m) => tech.add(m.entry.display));
      else subtitles.push(part);
    }
    const body: string[] = [];
    for (const b of e.body) {
      if (TECH_LINE_RE.test(b)) {
        for (const item of splitItems(b.replace(TECH_LINE_RE, ""))) tech.add(lookupSkill(item)?.display ?? item);
      } else body.push(b);
    }
    if (!name && body.length) name = body[0].split(/[.:–—]/)[0].slice(0, 60);
    if (!name) continue;
    if (name.length > 60) name = name.split(/\s+/).slice(0, 6).join(" ");
    for (const m of scanText([e.header.join(" "), ...body].join("\n"))) {
      if (m.entry.category !== "concept") tech.add(m.entry.display);
    }
    const sentences = [...subtitles, ...body].map((s) => (/[.!?]$/.test(s) ? s : `${s}.`));
    out.push({ name, description: firstSentences(sentences.join(" "), 2, 280), tech: [...tech], tags: [] });
  }
  return out;
}

// ───────────────────────────── experience ─────────────────────────────

const ROLE_RE =
  /\b(?:intern(?:ship)?|engineer(?:ing)?|developer|analyst|scientist|manager|lead|consultant|assistant|researcher|architect|designer|associate|trainee|fellow|sde|swe|programmer|administrator|specialist|head|director|founder|co-founder|cto|ceo|volunteer|contributor|tutor|mentor|member|apprentice)\b/i;

function parseExperience(lines: string[]): { items: NonNullable<RawResume["experience"]>; ranges: DateRange[] } {
  const items: NonNullable<RawResume["experience"]> = [];
  const ranges: DateRange[] = [];
  for (const e of groupEntries(lines)) {
    let range: DateRange | null = null;
    for (const h of e.header) range ??= findDateRange(h);
    if (!range) for (const b of e.body.slice(0, 1)) range ??= findDateRange(b);
    const pieces: string[] = [];
    for (const h of e.header) {
      const t = stripDates(h);
      const at = t.match(/^(.+?)\s+(?:at|@)\s+(.+)$/i);
      if (at && ROLE_RE.test(at[1])) pieces.push(at[1], at[2]);
      else pieces.push(...t.split(SEP_RE).map((p) => p.trim()).filter(Boolean));
    }
    let role = pieces.find((p) => ROLE_RE.test(p));
    let company = pieces.find((p) => p !== role && !/^(?:remote|hybrid|on-?site)$/i.test(p));
    if (!role && pieces.length >= 2) role = pieces[1];
    if (company && /,/.test(company) && company.split(",")[0].trim().length >= 2) company = company.split(",")[0].trim();
    if (!company && !role) continue;
    if (range) ranges.push(range);
    const tech = new Set<string>();
    for (const m of scanText([...e.header, ...e.body].join("\n"))) {
      if (m.entry.category !== "concept") tech.add(m.entry.display);
    }
    items.push({
      company: company ?? "",
      role: role ?? "",
      start: range?.startText ?? null,
      end: range?.endText ?? null,
      highlights: e.body.filter((b) => !findDateRange(b) || b.length > 40).slice(0, 5),
      tech: [...tech],
    });
  }
  return { items, ranges };
}

// ───────────────────────────── education ─────────────────────────────

const INSTITUTION_RE =
  /\b(?:university|universit[àa]|institute|college|school|academy|polytechnic|iit|nit|iiit|bits|vit|mit|conservatory)\b/i;
const DEGREE_RE =
  /\b(B\.?\s?Tech|B\.?\s?E\b\.?|B\.?\s?Sc?\b\.?|BCA|MCA|M\.?\s?Tech|M\.?\s?S\b\.?|M\.?\s?Sc\b\.?|M\.?\s?E\b\.?|Ph\.?\s?D\.?|MBA|B\.?\s?A\b\.?|M\.?\s?A\b\.?|Bachelor(?:'s|’s)?(?:\s+of\s+(?:Technology|Engineering|Science|Arts|Computer\s+Applications))?|Master(?:'s|’s)?(?:\s+of\s+(?:Technology|Engineering|Science|Arts|Computer\s+Applications))?|Associate(?:'s)?\s+Degree|Diploma|High\s+School|Senior\s+Secondary|Higher\s+Secondary|HSC|SSC|Class\s+(?:XII|X|12|10)(?:th)?)/i;

function parseEducation(lines: string[]): NonNullable<RawResume["education"]> {
  const out: NonNullable<RawResume["education"]> = [];
  type Ed = { institution?: string; degree?: string; field?: string; year?: string };
  let cur: Ed | null = null;
  const push = () => {
    if (cur && (cur.institution || cur.degree)) out.push(cur);
  };
  for (const raw of lines) {
    const line = stripBullet(raw);
    const hasInst = INSTITUTION_RE.test(line);
    const degM = line.match(DEGREE_RE);
    if (!cur || (hasInst && cur.institution) || (degM && cur.degree && !hasInst)) {
      push();
      cur = {};
    }
    const range = findDateRange(line);
    const years = line.match(/\b(?:19|20)\d{2}\b/g);
    if (range) cur.year = range.endText === "Present" ? `${range.startText} – Present` : range.endText;
    else if (years && !cur.year) cur.year = /expected/i.test(line) ? `Expected ${years[years.length - 1]}` : years[years.length - 1];
    const clean = stripDates(line);
    if (hasInst && !cur.institution) {
      // "Westbrook Institute of Technology, Pune B.Tech in CSE" → cut before the degree
      const beforeDegree = degM && (degM.index ?? 0) > 3 ? clean.slice(0, clean.indexOf(degM[1])) : clean;
      const part = beforeDegree.split(SEP_RE).find((p) => INSTITUTION_RE.test(p)) ?? beforeDegree;
      cur.institution = part.replace(/,\s*[^,]{2,30}$/, (m) => (INSTITUTION_RE.test(m) ? m : "")).trim();
    }
    if (degM && !cur.degree) {
      cur.degree = degM[1].replace(/\s+/g, " ").trim();
      const after = clean.slice(clean.indexOf(degM[1]) + degM[1].length);
      const field = after
        .replace(/^\s*(?:\(|in\b|of\b|[-–—,:])\s*/i, "")
        .split(/\s*[|,(;]|\s[-–—]\s|\bcgpa\b|\bgpa\b|\bpercentage\b|\bexpected\b/i)[0]
        .trim();
      if (field && field.length >= 3 && field.length <= 80 && !INSTITUTION_RE.test(field)) cur.field = field;
    }
    if (!hasInst && !degM && !cur.institution && out.length === 0 && clean.length <= 90 && /\p{L}{3}/u.test(clean)) {
      cur.institution = clean.split(SEP_RE)[0];
    }
  }
  push();
  return out;
}

// ───────────────────────────── main ─────────────────────────────

/**
 * Some exports (and copy-paste) collapse a resume into a few long paragraphs. Re-insert line breaks
 * before inline bullets and before ALL-CAPS section headings so section detection still works.
 */
function reflow(text: string): string {
  const lines = text.split("\n").filter(Boolean);
  const avg = text.length / Math.max(1, lines.length);
  if (lines.length >= 12 && avg < 160) return text;
  const HEADS =
    "(?:PROFESSIONAL |WORK |RELEVANT |TECHNICAL |PERSONAL |ACADEMIC |KEY |CORE )?(?:SUMMARY|PROFILE|OBJECTIVE|EXPERIENCE|EMPLOYMENT|INTERNSHIPS?|PROJECTS|EDUCATION|SKILLS|TECHNOLOGIES|COURSEWORK|CERTIFICATIONS|ACHIEVEMENTS|AWARDS|PUBLICATIONS|ACTIVITIES|LEADERSHIP|INTERESTS)";
  return text
    .replace(/\s+([•●▪◦‣►▸➢➤✓✔■])\s+/g, "\n$1 ")
    .replace(new RegExp(`(^|\\s)(${HEADS})(?=\\s+[A-Z(•])`, "g"), "\n$2\n")
    .replace(/\n{2,}/g, "\n");
}

export function heuristicParse(input: string): RawResume {
  const text = reflow(cleanText(input));
  const lines = text.split("\n").map((l) => l.trim());
  const sections = splitSections(lines);
  const byKind = (k: SectionKind) => sections.filter((s) => s.kind === k).flatMap((s) => s.lines);

  const header = byKind("header");
  const { name, index: nameIdx } = findName(header.length ? header : lines);
  const email = text.match(EMAIL_RE)?.[0];

  // headline: first non-contact line of the header after the name
  let headline: string | undefined;
  for (const l of header.slice(nameIdx + 1, nameIdx + 5)) {
    const cleaned = l.split(/\s[|•·]\s/).filter((p) => !isContactLine(p)).join(" · ").trim();
    if (!isContactLine(l) && cleaned.length >= 8 && cleaned.length <= 120) {
      headline = cleaned;
      break;
    }
  }

  const summaryLines = byKind("summary");
  let summary = summaryLines.length ? firstSentences(summaryLines.join(" "), 3, 480) : undefined;
  if (!summary) {
    const long = header.find((l) => l.length > 120 && !isContactLine(l));
    if (long) summary = firstSentences(long, 3, 480);
  }

  const ev = new Map<string, Evidence>();
  collectListSkills(byKind("skills"), ev, 0.55);
  collectListSkills(byKind("coursework"), ev, 0.4, { knownOnly: true, defaultCategory: "concept" });
  const expLines = byKind("experience");
  const projLines = byKind("projects");
  scanSkills(expLines.join("\n"), ev, 0.8);
  scanSkills(projLines.join("\n"), ev, 0.7);
  scanSkills([...summaryLines, ...byKind("other"), ...header].join("\n"), ev, 0.45);
  // no headings at all (plain paragraph resume): scan everything, including list-only terms
  if (sections.length === 1) {
    scanSkills(text, ev, 0.5);
    for (const m of scanText(text, { listContext: true })) {
      if (m.entry.mode === "list") addEvidence(ev, m.entry.display, m.entry.category, 0.4, m.count);
    }
  }

  const skills = [...ev.values()]
    .map((e) => ({
      name: e.name,
      category: e.category,
      confidence: Math.min(0.95, e.confidence + 0.05 * Math.min(5, e.mentions - 1)),
    }))
    .sort((a, b) => b.confidence - a.confidence);

  const projects = parseProjects(projLines);
  const { items: experience, ranges } = parseExperience(expLines);
  const education = parseEducation(byKind("education"));

  if (!headline) {
    if (experience[0]?.role && experience[0]?.company) headline = `${experience[0].role} at ${experience[0].company}`;
    else if (education[0]?.degree) {
      headline = `${education[0].degree}${education[0].field ? ` in ${education[0].field}` : ""} student`;
    }
  }

  return {
    name,
    email,
    headline,
    summary,
    skills,
    projects,
    experience,
    education,
    yearsOfExperience: experience.length === 0 ? 0 : ranges.length ? yearsFromRanges(ranges) : null,
  };
}
