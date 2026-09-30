import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { OnsiteHub } from "@/components/prep/onsite-views";
import { matchRolePreset } from "@/lib/roles";
import { getCurrentUser } from "@/server/auth";
import { listLoops, previewRounds } from "@/server/prep";
import { getProfile } from "@/server/queries";

export const metadata: Metadata = { title: "Virtual onsite" };

export default async function OnsitePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/onsite");
  const profile = getProfile(user.id);
  return (
    <OnsiteHub
      defaultRole={profile.roleId ?? matchRolePreset(profile.targetRole)}
      previews={previewRounds(user.id)}
      loops={listLoops(user.id)}
    />
  );
}
