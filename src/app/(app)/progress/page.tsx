import "@/components/report/report.css";
import "@/components/progress/progress.css";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ProgressView } from "@/components/progress/progress-view";
import { isRoleId } from "@/lib/roles";
import { getCurrentUser } from "@/server/auth";
import { getProgress, userPrefs } from "@/server/progress";

export const metadata: Metadata = { title: "Progress" };

/** /progress?role=<RoleId> — per-role progress (defaults to the profile's role), streaks, challenge, weekly recap. */
export default async function ProgressPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/progress");
  const { role } = await searchParams;
  const data = getProgress(user.id, { roleId: isRoleId(role) ? role : null, ...(await userPrefs()) });
  return <ProgressView data={data} />;
}
