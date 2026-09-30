import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth";
import { AppFrame } from "@/components/shell/app-frame";
import { isAdminUser } from "@/server/usage/admin";

/** Signed-in, onboarded area: dashboard, plan, stories, profile, reports. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.onboarded) redirect("/onboarding");

  return <AppFrame user={{ name: user.name, email: user.email, isAdmin: isAdminUser(user) }}>{children}</AppFrame>;
}
