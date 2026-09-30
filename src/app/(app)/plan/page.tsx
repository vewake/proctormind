import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PlanSetup } from "@/components/prep/plan-setup";
import { PlanView } from "@/components/prep/plan-view";
import { TimeZoneSync } from "@/components/prep/tz-sync";
import { matchRolePreset } from "@/lib/roles";
import { getCurrentUser } from "@/server/auth";
import { getMastery, getPlanView, userTimeZone } from "@/server/prep";
import { getProfile } from "@/server/queries";

export const metadata: Metadata = { title: "Prep plan" };

export default async function PlanPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/plan");
  const profile = getProfile(user.id);
  const defaults = { roleId: profile.roleId ?? matchRolePreset(profile.targetRole), targetRole: profile.targetRole };
  const view = getPlanView(user.id, await userTimeZone());
  return (
    <>
      <TimeZoneSync />
      {view ? (
        <PlanView view={view} defaults={defaults} />
      ) : (
        <PlanSetup defaults={defaults} dueReviews={getMastery(user.id).review.filter((c) => c.status === "due").length} />
      )}
    </>
  );
}
