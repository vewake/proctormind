import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth";
import { getProfile } from "@/server/queries";
import { matchRolePreset, rolePreset } from "@/lib/roles";
import { EXPERIENCE_LEVELS, INTERVIEW_MODES } from "@/lib/types";
import { firstName } from "@/lib/utils";
import { AppFrame } from "@/components/shell/app-frame";
import { Lobby } from "@/components/interview/lobby/lobby";
import { MOCK_MODES, nearestDuration, parseSetupParams } from "@/components/interview/lobby/setup-params";
import { isAdminUser } from "@/server/usage/admin";

export const metadata: Metadata = { title: "New session" };

/**
 * Setup for a new session, inside the app frame (header + nav). Honours deep links such as
 * /interview/new?mode=practice&topics=dp,graphs&difficulty=medium&kinds=coding&role=ml.
 */
export default async function NewSessionPage(props: PageProps<"/interview/new">) {
  const search = await props.searchParams;
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/interview/new");
  if (!user.onboarded) redirect("/onboarding");

  const profile = getProfile(user.id);
  const params = parseSetupParams(search);
  const mockMode = params.mockMode ?? (MOCK_MODES.includes("technical") ? "technical" : MOCK_MODES[0]);
  const roleId = profile.roleId ?? matchRolePreset(profile.targetRole);

  return (
    <AppFrame user={{ name: user.name, email: user.email, isAdmin: isAdminUser(user) }}>
      <Lobby
        key={JSON.stringify(search)}
        defaults={{
          firstName: firstName(user.name),
          track: params.track ?? "practice",
          mockMode,
          durationMin: params.durationMin ?? nearestDuration(INTERVIEW_MODES[mockMode].defaultDurationMin),
          language: profile.preferredLanguage,
          role: { roleId, targetRole: profile.targetRole },
          sessionRole:
            params.roleId && params.roleId !== roleId
              ? { roleId: params.roleId, targetRole: rolePreset(params.roleId).label }
              : null,
          practice: params.practice,
          experience: EXPERIENCE_LEVELS[profile.experienceLevel] ?? "",
        }}
      />
    </AppFrame>
  );
}
