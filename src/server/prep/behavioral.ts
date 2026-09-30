import "server-only";
import { z } from "zod";
import { chatJSON, llmEnabled } from "@/server/llm";
import { getProfile } from "@/server/queries";
import { rolePreset } from "@/lib/roles";
import { COMPETENCIES, type CompetencyId } from "@/lib/prep";
import type { ConceptualQuestion, RoleId } from "@/lib/types";
import { listStories } from "./stories";
import { aiBudget, clip } from "./util";

/**
 * Behavioral (STAR) question sets for a behavioral round. Questions are conceptual items with a STAR rubric,
 * so the existing spoken-answer grading (covered / missed points) scores structure, ownership and results.
 * Competencies the candidate has stories for come first (so they rehearse telling them), plus one gap.
 */

const QUESTIONS: Record<CompetencyId, string[]> = {
  ownership: [
    "Tell me about a time you took ownership of a problem that wasn't strictly yours.",
    "Describe a time you noticed something broken that nobody was fixing. What did you do?",
  ],
  conflict: [
    "Tell me about a time you disagreed with a teammate or your manager on a technical decision. How did it play out?",
    "Describe a situation where you had to work closely with someone you didn't see eye to eye with.",
  ],
  failure: [
    "Tell me about a time something you built or shipped went wrong. What happened, and what did you do?",
    "Describe a mistake you made at work or on a project, and how you handled it.",
  ],
  ambiguity: [
    "Tell me about a time you had to make progress when the requirements were unclear.",
    "Describe a project where you had to decide what to build with very little direction.",
  ],
  deadline: [
    "Tell me about a time you had to deliver under a tight deadline. What did you cut, and why?",
    "Describe a time you were juggling competing priorities. How did you decide what came first?",
  ],
  leadership: [
    "Tell me about a time you led a project or a group without formal authority.",
    "Describe a time you had to get a team aligned on a direction.",
  ],
  influence: [
    "Tell me about a time you convinced others to change their approach.",
    "Describe a time you pushed back on a decision. What was the outcome?",
  ],
  impact: [
    "Tell me about the project you're most proud of. What was your part, and what impact did it have?",
    "What's the most technically challenging thing you've built? Walk me through your role.",
  ],
  teamwork: [
    "Tell me about a time you helped a teammate who was struggling.",
    "Describe a time a team you were on wasn't working well. What did you do about it?",
  ],
  learning: [
    "Tell me about a time you had to learn a new technology or domain quickly to get something done.",
    "Describe the last time you were out of your depth. How did you get up to speed?",
  ],
  customer: [
    "Tell me about a time you went out of your way for a user or customer.",
    "Describe a time user feedback changed what you built.",
  ],
  tradeoff: [
    "Tell me about a hard technical trade-off you made. What were the options, and why did you choose the one you did?",
    "Describe a decision where you chose the simpler solution over the ideal one. Was it the right call?",
  ],
};

/** Competencies each role's interviewers lean on, most important first. */
const ROLE_EMPHASIS: Partial<Record<RoleId, CompetencyId[]>> = {
  ml: ["tradeoff", "ambiguity", "failure", "impact"],
  "data-scientist": ["influence", "ambiguity", "impact", "customer"],
  "data-engineer": ["ownership", "failure", "tradeoff", "deadline"],
  devops: ["failure", "ownership", "deadline", "teamwork"],
  frontend: ["customer", "conflict", "tradeoff", "impact"],
  backend: ["tradeoff", "ownership", "failure", "impact"],
  fullstack: ["ownership", "customer", "tradeoff", "deadline"],
  mobile: ["customer", "tradeoff", "deadline", "failure"],
  security: ["influence", "ownership", "failure", "conflict"],
};

const BASE_ORDER: CompetencyId[] = ["impact", "conflict", "failure", "ownership", "ambiguity", "tradeoff", "deadline", "leadership", "influence", "teamwork", "learning", "customer"];

/**
 * The STAR rubric every behavioral answer is graded against (as covered / missed key points), in STAR order.
 * `starRubric(competency)` ties the first point to the question's theme; STAR_RUBRIC is the generic form.
 */
export function starRubric(competency?: CompetencyId): string[] {
  const label = competency ? (COMPETENCIES.find((c) => c.id === competency)?.label.toLowerCase() ?? competency) : null;
  return [
    `Describes one specific, real situation (when, where, what was at stake)${label ? ` that fits the question about ${label}` : " that fits the question"}`,
    "Makes their own responsibility and the challenge clear",
    "Explains the actions THEY personally took and why (\"I\", not only \"we\"), including at least one decision or trade-off",
    "States a concrete, preferably measurable result (numbers, before/after, who benefited)",
    "Reflects on what they learned or would do differently",
  ];
}

export const STAR_RUBRIC: readonly string[] = starRubric();

export const BEHAVIORAL_FOLLOW_UPS = [
  "What exactly did you do, versus the rest of the team?",
  "How did you know it worked — what did you measure?",
  "What would you do differently if it happened again?",
  "What was the hardest part, and why?",
];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Which competencies to ask about: story-backed ones first, the role's emphasis, then one gap. */
export function pickCompetencies(roleId: RoleId, storyCompetencies: CompetencyId[], count: number): CompetencyId[] {
  const emphasis = ROLE_EMPHASIS[roleId] ?? [];
  const order = [...new Set([...emphasis, ...BASE_ORDER])];
  const withStories = order.filter((c) => storyCompetencies.includes(c));
  const gaps = order.filter((c) => !storyCompetencies.includes(c));
  const picked = [...withStories.slice(0, Math.max(0, count - 1)), ...gaps.slice(0, 1)];
  for (const c of order) if (picked.length < count && !picked.includes(c)) picked.push(c);
  return picked.slice(0, count);
}

const TailorSchema = z.object({ questions: z.array(z.object({ competency: z.string(), prompt: z.string() })).max(8) });

/**
 * Build `count` behavioral questions (ConceptualQuestion with STAR rubrics) for a behavioral round.
 * `storyIds` restricts which stories count as "backed"; with AI available the wording is tailored to the role.
 */
export async function buildBehavioralSet(opts: {
  userId: string;
  roleId: RoleId;
  count: number;
  storyIds?: string[];
}): Promise<ConceptualQuestion[]> {
  const count = Math.max(1, Math.min(8, opts.count));
  const stories = listStories(opts.userId).filter((s) => !opts.storyIds || opts.storyIds.includes(s.id));
  const comps = pickCompetencies(opts.roleId, [...new Set(stories.flatMap((s) => s.competencies))], count);
  const seed = `${opts.userId}:${new Date().toISOString().slice(0, 10)}`;
  const prompts = new Map<CompetencyId, string>(comps.map((c) => [c, QUESTIONS[c][hash(`${seed}:${c}`) % QUESTIONS[c].length]]));

  if (llmEnabled() && aiBudget(opts.userId)) {
    try {
      const preset = rolePreset(opts.roleId);
      const profile = getProfile(opts.userId);
      const out = await chatJSON({
        name: "behavioral_questions",
        effort: "minimal",
        maxTokens: 700,
        schema: TailorSchema,
        system:
          "You write behavioral interview questions. Rephrase each seed question so it sounds natural for the role (one or two sentences, open-ended, no hints about the answer, no names of the candidate's projects). Keep the competency. Output JSON.",
        prompt: `Role: ${profile.targetRole || preset.label} (${preset.persona.emphasis}).\nSeeds:\n${comps.map((c) => `- ${c}: ${prompts.get(c)}`).join("\n")}`,
      });
      for (const q of out.questions) {
        const c = q.competency as CompetencyId;
        if (prompts.has(c) && q.prompt.trim().length > 20) prompts.set(c, clip(q.prompt, 400));
      }
    } catch (err) {
      console.warn(`[prep] behavioral tailoring failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return comps.map((c, i) => ({
    id: `beh:${c}:${hash(`${seed}:${i}`).toString(36)}`,
    kind: "conceptual",
    title: `Behavioral · ${COMPETENCIES.find((x) => x.id === c)?.label ?? c}`,
    difficulty: 3,
    topics: ["behavioral", c],
    tags: [],
    prompt: prompts.get(c)!,
    rubric: starRubric(c),
    followUps: BEHAVIORAL_FOLLOW_UPS.slice(0, 3),
  }));
}
