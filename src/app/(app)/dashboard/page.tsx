import "@/components/report/report.css";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DashboardView } from "@/components/dashboard/dashboard-view";
import type { TrendPoint } from "@/components/dashboard/trend-chart";
import { formatDate } from "@/lib/utils";
import { getCurrentUser } from "@/server/auth";
import { getDashboardData } from "@/server/report/dashboard";
import { getUsage } from "@/server/usage";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/dashboard");
  const data = getDashboardData(user.id);
  const trend: TrendPoint[] = data.trend.map((t, i) => ({
    idx: i,
    label: formatDate(t.startedAt, { month: "short", day: "numeric" }),
    overall: t.overall,
    understanding: t.understanding,
  }));
  const usage = await getUsage(user.id).catch(() => null);
  return <DashboardView user={{ name: user.name }} data={data} trend={trend} usage={usage} />;
}
