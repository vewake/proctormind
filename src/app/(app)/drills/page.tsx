import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DrillsView } from "@/components/coaching/drills/drills-view";
import { PageHeader } from "@/components/coaching/ui";
import { getCurrentUser } from "@/server/auth";
import { listAttempts, listPastAnswers } from "@/server/coaching/drills";
import { config } from "@/server/config";

export const metadata: Metadata = {
  title: "Communication drills",
  description: "Practice your pitch and re-record past answers with instant feedback.",
};

export default async function DrillsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/drills");
  const { tab } = await searchParams;
  return (
    <div className="flex flex-col gap-8 sm:gap-10">
      <PageHeader
        eyebrow="Communication drills"
        title="Say it clearly, the first time."
        description="Short, focused reps on how you sound: your answer to “tell me about yourself”, and past answers you'd like another go at."
      />
      <DrillsView
        deepgram={config.deepgram.enabled}
        initialTab={tab === "rerecord" ? "rerecord" : "pitch"}
        pitchAttempts={listAttempts(user.id, "pitch", null, 12)}
        answers={listPastAnswers(user.id)}
      />
    </div>
  );
}
