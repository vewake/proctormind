import "server-only";
import { rolePreset } from "@/lib/roles";
import { EXPERIENCE_LEVELS, type Difficulty, type ExperienceLevel, type RoleId } from "@/lib/types";
import { llmEnabled } from "../llm";
import { takeBudget, type BudgetName } from "../ratelimit";
import { getProfileView } from "../resume";
import { getRunnerMode } from "../runner";

/** Who a generated task is for — the user's role preset and level (from their profile). */
export interface FormatContext {
  userId: string;
  roleId: RoleId;
  roleLabel: string;
  targetRole: string;
  level: ExperienceLevel;
  levelLabel: string;
  /** what this role's interviews emphasise (role preset persona) */
  emphasis: string;
  difficulty: Difficulty;
  skills: string[];
}

const LEVEL_DIFFICULTY: Record<ExperienceLevel, Difficulty> = { student: 2, new_grad: 2, junior: 3, mid: 3, senior: 4 };

export function formatContext(userId: string, difficulty?: Difficulty): FormatContext {
  let roleId: RoleId = "swe";
  let targetRole = "";
  let level: ExperienceLevel = "new_grad";
  let skills: string[] = [];
  try {
    const p = getProfileView(userId);
    roleId = p.roleId;
    targetRole = p.targetRole;
    level = p.experienceLevel;
    skills = (p.resume?.skills ?? [])
      .slice()
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, 12)
      .map((s) => s.name);
  } catch {
    /* no profile yet: defaults */
  }
  const preset = rolePreset(roleId);
  return {
    userId,
    roleId,
    roleLabel: preset.label,
    targetRole: targetRole.trim() || preset.label,
    level,
    levelLabel: EXPERIENCE_LEVELS[level],
    emphasis: preset.persona.emphasis,
    difficulty: difficulty ?? LEVEL_DIFFICULTY[level],
    skills,
  };
}

export function candidateLine(ctx: FormatContext): string {
  return [
    `Target role: ${ctx.targetRole} (${ctx.roleLabel} track), ${ctx.levelLabel}.`,
    `This role's interviews emphasise ${ctx.emphasis}.`,
    ...(ctx.skills.length ? [`Their skills: ${ctx.skills.join(", ")}.`] : []),
  ].join("\n");
}

export type Generated<T> = { ok: true; item: T } | { ok: false; message: string };

/** Pre-flight for generation: LLM configured, sandbox usable (when needed), daily budget left. */
export async function canGenerate(
  userId: string,
  budget: BudgetName,
  needsSandbox: boolean,
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!llmEnabled()) {
    return { ok: false, message: "Writing new ones isn't available right now — the hand-picked set works as usual." };
  }
  if (needsSandbox && (await getRunnerMode()) === "unavailable") {
    return { ok: false, message: "Checking new ones needs the code runner, which isn't available right now." };
  }
  if (!takeBudget(budget, userId)) {
    return { ok: false, message: "You've reached today's limit for new ones. The hand-picked set is still open." };
  }
  return { ok: true };
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function log(msg: string): void {
  console.log(`[formats] ${msg}`);
}
