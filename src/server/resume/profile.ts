import "server-only";
import { eq } from "drizzle-orm";
import type { ExperienceLevel, Language, ProfileView, ResumeProfile, RoleId } from "@/lib/types";
import { matchRolePreset, ROLE_PRESETS, rolePreset } from "@/lib/roles";
import { db, schema } from "../db";
import type { Profile } from "../db/schema";
import { getProfile } from "../queries";
import { computeFocusAreas } from "./focus";
import { normalizeProfile, type RawResume } from "./normalize";

const MAX_STORED_TEXT = 60_000;

export function toProfileView(row: Profile): ProfileView {
  return {
    userId: row.userId,
    targetRole: row.targetRole,
    roleId: row.roleId ?? matchRolePreset(row.targetRole),
    experienceLevel: row.experienceLevel,
    preferredLanguage: row.preferredLanguage,
    resumeFileName: row.resumeFileName ?? null,
    resume: row.resume ?? null,
    focusAreas: row.focusAreas ?? [],
    updatedAt: row.updatedAt,
  };
}

export function getProfileView(userId: string): ProfileView {
  return toProfileView(getProfile(userId));
}

/** The profile's effective role preset: the stored one, else matched from the free-text role. */
function roleOf(row: Profile): RoleId {
  return row.roleId ?? matchRolePreset(row.targetRole);
}

/** Store a freshly parsed resume (replaces any previous one) and recompute focus areas. */
export function saveParsedResume(
  userId: string,
  input: { fileName: string; text: string; resume: ResumeProfile },
): ProfileView {
  const row = getProfile(userId);
  db.update(schema.profiles)
    .set({
      resumeFileName: input.fileName.slice(0, 200),
      resumeText: input.text.slice(0, MAX_STORED_TEXT),
      resume: input.resume,
      focusAreas: computeFocusAreas(input.resume, roleOf(row), row.experienceLevel),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(schema.profiles.userId, userId))
    .run();
  return getProfileView(userId);
}

export interface ProfilePatch {
  targetRole?: string;
  /** role preset picked explicitly (a changed targetRole without it re-matches the preset) */
  roleId?: RoleId;
  experienceLevel?: ExperienceLevel;
  preferredLanguage?: Language;
  /** an edited profile (re-normalized here, so loose shapes are fine), or null to remove the resume */
  resume?: (RawResume & { parsedBy: ResumeProfile["parsedBy"] }) | null;
  completeOnboarding?: boolean;
}

export interface ProfileUpdateResult {
  profile: ProfileView;
  /** role or resume content changed (worth regenerating tailored questions) */
  contentChanged: boolean;
  /** the effective role preset changed (warm the pool for the new role) */
  roleChanged: boolean;
}

const PRESET_LABELS = new Set(ROLE_PRESETS.map((p) => p.label.toLowerCase()));

/**
 * Role fields after a patch. Picking a preset replaces a free-text role that is empty or just another
 * preset's label with the new preset's label (a custom title like "Research Engineer, Search" is kept);
 * editing the free-text role without a preset re-matches the preset.
 */
function resolveRole(row: Profile, patch: ProfilePatch): { targetRole: string; roleId: RoleId | null } {
  if (patch.roleId !== undefined) {
    let targetRole = patch.targetRole ?? row.targetRole;
    const t = targetRole.trim().toLowerCase();
    if (patch.targetRole === undefined && (t === "" || PRESET_LABELS.has(t))) targetRole = rolePreset(patch.roleId).label;
    return { targetRole, roleId: patch.roleId };
  }
  if (patch.targetRole !== undefined && patch.targetRole.trim() !== row.targetRole.trim()) {
    return { targetRole: patch.targetRole, roleId: matchRolePreset(patch.targetRole) };
  }
  return { targetRole: patch.targetRole ?? row.targetRole, roleId: row.roleId ?? null };
}

/** Partial update. Tags are re-derived from an edited resume; focus areas always recomputed for the role. */
export function updateProfile(userId: string, patch: ProfilePatch): ProfileUpdateResult {
  const row = getProfile(userId);
  const { targetRole, roleId } = resolveRole(row, patch);
  const effectiveRole = roleId ?? matchRolePreset(targetRole);
  const experienceLevel = patch.experienceLevel ?? row.experienceLevel;

  let resume: ResumeProfile | null = row.resume ?? null;
  const set: Partial<typeof schema.profiles.$inferInsert> = {};
  if (patch.resume !== undefined) {
    resume = patch.resume === null ? null : normalizeProfile(patch.resume, patch.resume.parsedBy);
    set.resume = resume;
    if (resume === null) {
      set.resumeFileName = null;
      set.resumeText = null;
    }
  }
  if (targetRole !== row.targetRole) set.targetRole = targetRole;
  if (roleId !== (row.roleId ?? null)) set.roleId = roleId;
  if (patch.experienceLevel !== undefined) set.experienceLevel = experienceLevel;
  if (patch.preferredLanguage !== undefined) set.preferredLanguage = patch.preferredLanguage;
  set.focusAreas = computeFocusAreas(resume, effectiveRole, experienceLevel);
  set.updatedAt = new Date().toISOString();

  const roleChanged = effectiveRole !== roleOf(row);
  const contentChanged =
    roleChanged ||
    targetRole !== row.targetRole ||
    (patch.experienceLevel !== undefined && patch.experienceLevel !== row.experienceLevel) ||
    (patch.resume !== undefined && JSON.stringify(resume) !== JSON.stringify(row.resume ?? null));

  db.transaction((tx) => {
    tx.update(schema.profiles).set(set).where(eq(schema.profiles.userId, userId)).run();
    if (patch.completeOnboarding) {
      tx.update(schema.users).set({ onboarded: true }).where(eq(schema.users.id, userId)).run();
    }
  });
  return { profile: getProfileView(userId), contentChanged, roleChanged };
}
