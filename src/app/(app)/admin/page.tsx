import "@/components/report/report.css";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminView } from "@/components/usage/admin/admin-view";
import { userPrefs } from "@/server/progress/dates";
import { getAdminUser } from "@/server/usage/admin";
import { getAdminStats } from "@/server/usage/stats";

/**
 * Owner dashboard. Only accounts listed in ADMIN_EMAILS see it; everyone else gets the ordinary in-app 404
 * (not a 403), with the same title. No loading.tsx on purpose: the check runs before anything streams, so the
 * 404 is a real 404 status.
 */
export async function generateMetadata(): Promise<Metadata> {
  return (await getAdminUser()) ? { title: "Admin", robots: { index: false, follow: false } } : { title: "Not found" };
}

export default async function AdminPage() {
  const admin = await getAdminUser();
  if (!admin) notFound();
  const { tz } = await userPrefs();
  const stats = await getAdminStats(tz);
  // keyed on the read time: a router.refresh() (e.g. the time zone cookie was just set) remounts with fresh numbers
  return <AdminView key={stats.at} initial={stats} />;
}
