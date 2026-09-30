import "server-only";
import { rolePreset } from "@/lib/roles";
import { INTERVIEW_MODES, type InterviewMode, type McqCategory, type RoleId } from "@/lib/types";
import type { CandidateProfile } from "./similarity";
import type { SlotSpec } from "./state";
import { APTITUDE_CATEGORIES, CS_CATEGORY_AFFINITY, CS_CATEGORY_BASE } from "./vocab";
import { clamp } from "./util";

/**
 * Per-mode plans. `oa` and `technical` open with a short resume-based warm-up (fast to generate, so the
 * session starts immediately while the coding problems generate in the background).
 *  - oa (60 min): warm-up, 3 aptitude MCQs, 2 CS MCQs (categories from the role, tie-broken by the resume), 2 coding
 *    (+1 closing conceptual at ≥ 75 min)
 *  - technical (45 min): warm-up, coding, coding (conceptual + coding at ≥ 60 min, more at ≥ 90)
 *  - resume (25 min): 5 resume-generated conceptual questions (~5 min each)
 * Counts scale modestly with the requested duration.
 */
export function buildPlan(mode: InterviewMode, durationMin: number, cp: CandidateProfile, roleId: RoleId): SlotSpec[] {
  switch (mode) {
    case "oa":
      return oaPlan(durationMin, cp, roleId);
    case "technical":
      return technicalPlan(durationMin);
    case "resume":
      return resumePlan(durationMin);
    case "behavioral":
      return behavioralPlan(durationMin);
    case "practice":
      // open-ended: slots are appended one at a time as the session goes (engine/practice.ts)
      return [];
  }
}

const WARMUP: SlotSpec = { kind: "conceptual", section: "warmup" };

function oaPlan(durationMin: number, cp: CandidateProfile, roleId: RoleId): SlotSpec[] {
  const f = durationMin / INTERVIEW_MODES.oa.defaultDurationMin;
  const aptitude = clamp(Math.round(3 * f), 1, 5);
  const cs = clamp(Math.round(2 * f), 1, 4);
  const coding = clamp(Math.round(2 * f), 1, 3);
  const conceptual = f >= 1.25 ? 1 : 0;
  const slots: SlotSpec[] = [{ ...WARMUP }];
  for (let i = 0; i < aptitude; i++) {
    slots.push({ kind: "mcq", section: "aptitude", category: APTITUDE_CATEGORIES[i % APTITUDE_CATEGORIES.length] });
  }
  for (const category of pickCsCategories(cp, cs, roleId)) slots.push({ kind: "mcq", section: "cs", category });
  for (let i = 0; i < coding; i++) slots.push({ kind: "coding", section: "coding" });
  for (let i = 0; i < conceptual; i++) slots.push({ kind: "conceptual", section: "conceptual" });
  return slots;
}

function technicalPlan(durationMin: number): SlotSpec[] {
  // warm-up, coding, coding, conceptual, coding, conceptual …
  const order: ("coding" | "conceptual")[] =
    durationMin < 30
      ? ["coding"]
      : durationMin < 60
        ? ["coding", "coding"]
        : durationMin < 90
          ? ["coding", "coding", "conceptual", "coding"]
          : ["coding", "coding", "conceptual", "coding", "conceptual"];
  return [{ ...WARMUP }, ...order.map((kind) => ({ kind, section: kind }))];
}

/** behavioral (30 min): 4–5 STAR questions (~6–7 min each, follow-ups included) from the story bank + role */
function behavioralPlan(durationMin: number): SlotSpec[] {
  const n = clamp(Math.round(durationMin / 6.5), 3, 7);
  return Array.from({ length: n }, () => ({ kind: "conceptual" as const, section: "behavioral" as const }));
}

function resumePlan(durationMin: number): SlotSpec[] {
  const n = clamp(Math.round(durationMin / 5), 3, 8);
  return Array.from({ length: n }, () => ({ kind: "conceptual" as const, section: "resume" as const }));
}

/**
 * CS MCQ categories for the role (rolePreset.mcqCategories — ML roles get ml/statistics), ranked by the role's
 * weight plus resume affinity (dbms for SQL people, web for frontend …). Roles without categories fall back
 * to the general mix (os/networks first).
 */
export function pickCsCategories(cp: CandidateProfile, count: number, roleId: RoleId): McqCategory[] {
  const roleWeights = rolePreset(roleId).mcqCategories;
  const fromRole = (Object.keys(roleWeights) as McqCategory[]).filter(
    (c) => (roleWeights[c] ?? 0) > 0 && !APTITUDE_CATEGORIES.includes(c),
  );
  const cats = fromRole.length ? fromRole : (Object.keys(CS_CATEGORY_BASE) as McqCategory[]);
  const maxW = Math.max(...cats.map((c) => (fromRole.length ? (roleWeights[c] ?? 0) : (CS_CATEGORY_BASE[c] ?? 0))), 0) || 1;
  const affinity = new Map<McqCategory, number>();
  for (const cat of cats) {
    let a = 0;
    for (const t of CS_CATEGORY_AFFINITY[cat] ?? []) a += cp.weights.get(t) ?? 0;
    affinity.set(cat, a);
  }
  const maxA = Math.max(0, ...affinity.values());
  const scored = cats
    .map((cat) => ({
      cat,
      score:
        (fromRole.length ? (roleWeights[cat] ?? 0) / maxW : (CS_CATEGORY_BASE[cat] ?? 0)) +
        (maxA > 0 ? (0.6 * (affinity.get(cat) ?? 0)) / maxA : 0),
    }))
    .sort((a, b) => b.score - a.score);
  const out: McqCategory[] = [];
  for (let i = 0; i < count; i++) out.push(scored[i % scored.length].cat);
  return out;
}
