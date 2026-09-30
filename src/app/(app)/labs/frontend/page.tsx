import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FrontendLab } from "@/components/frontend-task/frontend-lab";
import { getCurrentUser } from "@/server/auth";
import { publicTasks } from "@/server/frontend-task";
import { llmEnabled } from "@/server/llm";

export const metadata: Metadata = {
  title: "Frontend build",
  description: "Build small UI components in HTML, CSS and JavaScript with a live preview and tests.",
};

export default async function FrontendLabPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/labs/frontend");
  return <FrontendLab tasks={publicTasks()} reviews={llmEnabled()} />;
}
