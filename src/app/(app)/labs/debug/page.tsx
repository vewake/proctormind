import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DebugLab } from "@/components/debug-task/debug-lab";
import { LabHeader } from "@/components/sql/lab-kit";
import { getCurrentUser } from "@/server/auth";
import { findDebugTask, listDebugTasks, publicDebugTask } from "@/server/formats/debug";
import { findReviewTask, listReviewTasks, publicReviewTask } from "@/server/formats/review";
import { llmEnabled } from "@/server/llm";
import { getRunnerMode } from "@/server/runner";

export const metadata: Metadata = { title: "Debugging & code review" };

type Search = Record<string, string | string[] | undefined>;

/** /labs/debug?tab=fix|review&id=<exercise>&review=<review id> */
export default async function DebugLabPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/labs/debug");
  const sp = await searchParams;
  const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : null);

  const tasks = listDebugTasks(user.id);
  const reviews = listReviewTasks(user.id);
  const idParam = str(sp.id);
  const reviewParam = str(sp.review);
  const task = (idParam ? findDebugTask(user.id, idParam) : null) ?? (tasks[0] ? findDebugTask(user.id, tasks[0].id) : null);
  const review = (reviewParam ? findReviewTask(user.id, reviewParam) : null) ?? (reviews[0] ? findReviewTask(user.id, reviews[0].id) : null);
  const runner = await getRunnerMode();
  const llm = llmEnabled();

  return (
    <div className="flex flex-col gap-8">
      <LabHeader
        eyebrow="Labs · Debugging"
        title="Find the bug. Review the change."
        description="Fix a program that is almost right, or review a pull request the way a senior engineer would — line by line."
      />
      <DebugLab
        tab={str(sp.tab) === "review" || (reviewParam && !idParam) ? "review" : "fix"}
        tasks={tasks}
        task={task ? publicDebugTask(task) : null}
        reviews={reviews}
        review={review ? publicReviewTask(review) : null}
        runnerAvailable={runner !== "unavailable"}
        canGenerateDebug={llm && runner !== "unavailable"}
        canGenerateReview={llm}
      />
    </div>
  );
}
