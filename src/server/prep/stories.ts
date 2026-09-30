import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/server/db";
import { newId } from "@/server/auth";
import { badRequest, notFound } from "@/server/http";
import { chatJSON, llmEnabled } from "@/server/llm";
import { getProfile } from "@/server/queries";
import { COMPETENCIES, type CompetencyId, type StoryBankView, type StoryFeedback, type StoryInput, type StoryView } from "@/lib/prep";
import type { ResumeProfile } from "@/lib/types";
import type { StoryRow } from "@/server/db/schema";
import { aiBudget, clip, spendAi } from "./util";

/**
 * STAR story bank for behavioral rounds: stories the candidate writes (or drafts from their resume), a
 * competency coverage map, and feedback on each story (structure, ownership, a measurable result, length).
 */

const MAX_STORIES = 40;
const COMPETENCY_IDS = COMPETENCIES.map((c) => c.id) as [CompetencyId, ...CompetencyId[]];

export const StoryInputSchema = z.object({
  title: z.string().trim().min(1, "Give the story a title").max(140),
  competencies: z.array(z.enum(COMPETENCY_IDS)).max(6),
  situation: z.string().max(2500),
  task: z.string().max(2500),
  action: z.string().max(4000),
  result: z.string().max(2500),
  reflection: z.string().max(2500),
});

export const StoryPatchSchema = StoryInputSchema.partial();

function toView(r: StoryRow): StoryView {
  return {
    id: r.id,
    title: r.title,
    competencies: r.competencies.filter((c): c is CompetencyId => (COMPETENCY_IDS as string[]).includes(c)),
    situation: r.situation,
    task: r.task,
    action: r.action,
    result: r.result,
    reflection: r.reflection,
    source: r.source,
    anchor: r.anchor ?? null,
    feedback: r.feedback ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export function listStories(userId: string): StoryView[] {
  return db
    .select()
    .from(schema.stories)
    .where(eq(schema.stories.userId, userId))
    .orderBy(desc(schema.stories.updatedAt))
    .all()
    .map(toView);
}

function ownedRow(userId: string, id: string): StoryRow {
  const row = db
    .select()
    .from(schema.stories)
    .where(and(eq(schema.stories.id, id), eq(schema.stories.userId, userId)))
    .get();
  if (!row) throw notFound("Story not found");
  return row;
}

export function getStory(userId: string, id: string): StoryView {
  return toView(ownedRow(userId, id));
}

export function storyBank(userId: string): StoryBankView {
  const stories = listStories(userId);
  const profile = getProfile(userId);
  return {
    stories,
    coverage: COMPETENCIES.map((c) => ({ id: c.id, label: c.label, storyIds: stories.filter((s) => s.competencies.includes(c.id)).map((s) => s.id) })),
    hasResume: Boolean(profile.resume),
  };
}

export function createStory(
  userId: string,
  input: Partial<StoryInput> & { anchor?: string | null; source?: "manual" | "resume" },
): StoryView {
  const count = db.select({ id: schema.stories.id }).from(schema.stories).where(eq(schema.stories.userId, userId)).all().length;
  if (count >= MAX_STORIES) throw badRequest(`You can keep up to ${MAX_STORIES} stories — delete one to add another.`);
  const id = newId("st_");
  db.insert(schema.stories)
    .values({
      id,
      userId,
      title: clip(input.title || "Untitled story", 140),
      competencies: input.competencies ?? [],
      situation: input.situation ?? "",
      task: input.task ?? "",
      action: input.action ?? "",
      result: input.result ?? "",
      reflection: input.reflection ?? "",
      source: input.source ?? "manual",
      anchor: input.anchor ? clip(input.anchor, 120) : null,
    })
    .run();
  return getStory(userId, id);
}

export function updateStory(userId: string, id: string, patch: Partial<StoryInput>): StoryView {
  const row = ownedRow(userId, id);
  const changed = (["situation", "task", "action", "result", "reflection"] as const).some((k) => patch[k] != null && patch[k] !== row[k]);
  db.update(schema.stories)
    .set({
      ...patch,
      // feedback describes the old text; drop it once the story body changes
      ...(changed ? { feedback: null } : {}),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(schema.stories.id, id))
    .run();
  return getStory(userId, id);
}

export function deleteStory(userId: string, id: string): void {
  ownedRow(userId, id);
  db.delete(schema.stories).where(eq(schema.stories.id, id)).run();
}

// ───────────────────────────── drafts from the resume ─────────────────────────────

const DraftSchema = z.object({
  stories: z
    .array(
      z.object({
        title: z.string(),
        anchor: z.string(),
        competencies: z.array(z.enum(COMPETENCY_IDS)).max(3),
        situation: z.string(),
        task: z.string(),
        action: z.string(),
        result: z.string(),
        reflection: z.string(),
      }),
    )
    .max(5),
});

function resumeDigest(r: ResumeProfile): string {
  const jobs = r.experience
    .slice(0, 5)
    .map((e) => `- ${e.role} at ${e.company}${e.start ? ` (${e.start}–${e.end ?? "now"})` : ""}: ${e.highlights.slice(0, 4).join("; ")}`);
  const projects = r.projects.slice(0, 6).map((p) => `- Project ${p.name}: ${clip(p.description, 300)} [${p.tech.slice(0, 6).join(", ")}]`);
  return [r.headline ?? "", ...jobs, ...projects].filter(Boolean).join("\n");
}

function templateDrafts(r: ResumeProfile, gaps: CompetencyId[], count: number): (StoryInput & { anchor: string })[] {
  const anchors = [
    ...r.projects.map((p) => ({ name: p.name, about: p.description, tech: p.tech })),
    ...r.experience.map((e) => ({ name: e.company, about: e.highlights[0] ?? e.role, tech: e.tech })),
  ].slice(0, count);
  return anchors.map((a, i) => {
    const comp = gaps[i % Math.max(1, gaps.length)] ?? "impact";
    return {
      title: `${a.name}: ${COMPETENCIES.find((c) => c.id === comp)?.label ?? "Impact"}`,
      anchor: a.name,
      competencies: [comp],
      situation: clip(a.about, 400) || `[Where were you working, what was the product, what was at stake?]`,
      task: "[What were YOU responsible for? What made it hard?]",
      action: a.tech.length
        ? `[The two or three decisions you made yourself — e.g. how you used ${a.tech.slice(0, 2).join(" and ")} and why]`
        : "[The two or three decisions you made yourself, and why]",
      result: "[A measurable result: a number, a before/after, who it helped]",
      reflection: "[What you learned, or what you'd do differently]",
    };
  });
}

/** Draft up to `count` STAR stories from the resume, aimed at competencies the bank doesn't cover yet. */
export async function draftStoriesFromResume(userId: string, count = 3): Promise<StoryView[]> {
  const profile = getProfile(userId);
  const resume = profile.resume;
  if (!resume || (!resume.projects.length && !resume.experience.length)) {
    throw badRequest("Add your resume first — we draft stories from your projects and roles.");
  }
  const existing = listStories(userId);
  if (existing.length + count > MAX_STORIES) throw badRequest(`You can keep up to ${MAX_STORIES} stories.`);
  const covered = new Set(existing.flatMap((s) => s.competencies));
  const gaps = COMPETENCIES.map((c) => c.id).filter((c) => !covered.has(c));
  const n = Math.max(1, Math.min(5, count));

  let drafts: (StoryInput & { anchor: string })[] = [];
  if (llmEnabled()) {
    spendAi(userId, "story-draft", { burst: 3, everyMs: 60_000 });
    if (aiBudget(userId)) {
      try {
        const out = await chatJSON({
          name: "story_drafts",
          effort: "low",
          maxTokens: 2600,
          schema: DraftSchema,
          system: [
            "You help candidates prepare behavioral interview answers in STAR form from their own resume.",
            "Write in first person, plain and specific. Use only facts the resume supports; where a detail is unknown (numbers, names, conflicts), leave a short fill-in prompt in square brackets, e.g. [how much faster?].",
            "Each part 1–3 sentences. The action must say what THEY did (\"I\"), not the team. Never invent metrics.",
            "title: a short 3–7 word label for the story (no competency names, no parentheses). anchor: just the project or company name.",
          ].join(" "),
          prompt: `Draft ${n} different stories, each anchored on a different project or role, preferably covering these competencies: ${
            (gaps.length ? gaps : COMPETENCY_IDS).slice(0, 6).join(", ")
          }.\n\nResume:\n${clip(resumeDigest(resume), 5000)}`,
        });
        drafts = out.stories.slice(0, n).map((d) => ({ ...d, competencies: d.competencies.length ? d.competencies : [gaps[0] ?? "impact"] }));
      } catch (err) {
        console.warn(`[prep] story drafts failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  if (!drafts.length) drafts = templateDrafts(resume, gaps, n);
  return drafts.map((d) =>
    createStory(userId, {
      title: clip(d.title, 140),
      competencies: d.competencies,
      situation: clip(d.situation, 2500),
      task: clip(d.task, 2500),
      action: clip(d.action, 4000),
      result: clip(d.result, 2500),
      reflection: clip(d.reflection, 2500),
      anchor: d.anchor,
      source: "resume",
    }),
  );
}

// ───────────────────────────── feedback ─────────────────────────────

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Deterministic signals: ownership ("I" vs "we"), numbers in the result, per-part length. */
function heuristics(s: StoryView) {
  const all = [s.situation, s.task, s.action, s.result, s.reflection].join(" ");
  const i = (all.match(/\b(i|i'm|i've|i'd|my|me)\b/gi) ?? []).length;
  const we = (all.match(/\b(we|we're|we've|our|us|the team)\b/gi) ?? []).length;
  const ownership = i + we === 0 ? 0.5 : i / (i + we);
  const quantified = /\d|percent|%|\bx\b|twice|double|half/i.test(s.result);
  const placeholders = /\[[^\]]+\]/.test(all);
  const total = words(all);
  return { ownership, quantified, placeholders, spokenSec: Math.round((total / 150) * 60), total };
}

function templateFeedback(s: StoryView): StoryFeedback {
  const h = heuristics(s);
  const part = (text: string, min: number, max: number, notes: { empty: string; short: string; long: string; ok: string }) => {
    const w = words(text);
    if (!w || /^\s*\[[^\]]*\]\s*$/.test(text)) return { score: 0, note: notes.empty };
    if (w < min) return { score: 0.5, note: notes.short };
    if (w > max) return { score: 0.7, note: notes.long };
    return { score: 1, note: notes.ok };
  };
  const parts: StoryFeedback["parts"] = {
    situation: part(s.situation, 12, 90, { empty: "Set the scene: where, when, what was at stake.", short: "Add a little context — why did this matter?", long: "Trim the backstory; one or two sentences is enough.", ok: "Clear context." }),
    task: part(s.task, 8, 60, { empty: "Say what you were responsible for.", short: "Make your responsibility and the challenge explicit.", long: "Keep the task to the challenge and your role.", ok: "Your responsibility is clear." }),
    action: part(s.action, 30, 220, { empty: "Describe what you did, step by step.", short: "Go one level deeper: two or three decisions you made and why.", long: "Pick the two or three actions that mattered most.", ok: "Good detail on what you did." }),
    result: part(s.result, 8, 80, { empty: "End with the outcome.", short: "Make the outcome concrete.", long: "Keep the result crisp.", ok: "Clear outcome." }),
    reflection: part(s.reflection, 6, 70, { empty: "Add one line on what you learned.", short: "What would you do differently next time?", long: "One or two sentences of reflection is plenty.", ok: "Thoughtful reflection." }),
  };
  if (!h.quantified && parts.result.score > 0) parts.result = { score: Math.min(parts.result.score, 0.6), note: "Add a number — time saved, users helped, errors cut." };
  const suggestions: string[] = [];
  if (h.ownership < 0.5) suggestions.push("Say \"I\" more than \"we\" — interviewers are assessing what you did.");
  if (!h.quantified) suggestions.push("Quantify the result, even roughly (\"about 30% faster\", \"cut support tickets in half\").");
  if (h.placeholders) suggestions.push("Fill in the bracketed prompts with your real details.");
  if (h.spokenSec > 150) suggestions.push("It runs long when spoken — aim for about two minutes.");
  if (h.spokenSec < 45) suggestions.push("It's short — add a key decision and why you made it.");
  const avg = Object.values(parts).reduce((a, p) => a + p.score, 0) / 5;
  const score = Math.round(100 * (0.7 * avg + 0.15 * h.ownership + 0.15 * (h.quantified ? 1 : 0)));
  return {
    score,
    parts,
    ownership: h.ownership,
    quantified: h.quantified,
    spokenSec: h.spokenSec,
    suggestions: suggestions.slice(0, 4),
    generatedBy: "template",
    createdAt: new Date().toISOString(),
  };
}

const PartSchema = z.object({ score: z.number().min(0).max(1), note: z.string() });
const FeedbackSchema = z.object({
  situation: PartSchema,
  task: PartSchema,
  action: PartSchema,
  result: PartSchema,
  reflection: PartSchema,
  suggestions: z.array(z.string()).max(4),
});

/** Score a story (AI when available, else the heuristic rubric) and store the feedback on it. */
export async function storyFeedback(userId: string, id: string): Promise<StoryView> {
  const story = getStory(userId, id);
  const base = templateFeedback(story);
  let feedback = base;
  if (llmEnabled()) {
    spendAi(userId, "story-feedback", { burst: 5, everyMs: 20_000 });
    if (aiBudget(userId)) {
      try {
        const out = await chatJSON({
          name: "story_feedback",
          effort: "minimal",
          maxTokens: 900,
          schema: FeedbackSchema,
          system:
            "You are a behavioral-interview coach. Score each STAR part 0..1 (1 = specific, concise and convincing) with one short, concrete note on how to improve it (or what works). Then give up to 4 prioritized suggestions. Be direct and kind; no fluff.",
          prompt: `Story: ${story.title}\nSituation: ${story.situation}\nTask: ${story.task}\nAction: ${story.action}\nResult: ${story.result}\nReflection: ${story.reflection}\n\nSignals: "I" share ${Math.round(base.ownership * 100)}%, result quantified: ${base.quantified ? "yes" : "no"}, ~${base.spokenSec}s spoken.`,
        });
        const parts = {
          situation: { score: out.situation.score, note: clip(out.situation.note, 240) },
          task: { score: out.task.score, note: clip(out.task.note, 240) },
          action: { score: out.action.score, note: clip(out.action.note, 240) },
          result: { score: out.result.score, note: clip(out.result.note, 240) },
          reflection: { score: out.reflection.score, note: clip(out.reflection.note, 240) },
        };
        const avg = Object.values(parts).reduce((a, p) => a + p.score, 0) / 5;
        feedback = {
          ...base,
          parts,
          score: Math.round(100 * (0.7 * avg + 0.15 * base.ownership + 0.15 * (base.quantified ? 1 : 0))),
          suggestions: out.suggestions.map((s) => clip(s, 240)).filter(Boolean).slice(0, 4),
          generatedBy: "ai",
        };
      } catch (err) {
        console.warn(`[prep] story feedback failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  db.update(schema.stories).set({ feedback }).where(eq(schema.stories.id, id)).run();
  return getStory(userId, id);
}
