import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ResumeCoachView } from "@/components/coaching/resume/resume-coach-view";
import { getCurrentUser } from "@/server/auth";
import { getResumeCoach } from "@/server/coaching/resume";
import { llmEnabled } from "@/server/llm";

export const metadata: Metadata = {
  title: "Resume coach",
  description: "Stronger rewrites for each resume line, and the questions interviewers will ask about them.",
};

export default async function ResumeCoachPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/resume-coach");
  return <ResumeCoachView initial={getResumeCoach(user.id)} detailedAvailable={llmEnabled()} />;
}
