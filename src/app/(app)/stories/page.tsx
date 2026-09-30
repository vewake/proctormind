import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { StoriesView } from "@/components/prep/stories-view";
import { getCurrentUser } from "@/server/auth";
import { storyBank } from "@/server/prep";

export const metadata: Metadata = { title: "Stories" };

export default async function StoriesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/stories");
  return (
    <Suspense>
      <StoriesView initial={storyBank(user.id)} />
    </Suspense>
  );
}
