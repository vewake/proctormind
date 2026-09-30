import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { NotebookLab } from "@/components/notebook/notebook-lab";
import { LabHeader } from "@/components/sql/lab-kit";
import { getCurrentUser } from "@/server/auth";
import { findNotebookTask, listNotebookTasks, publicNotebookTask } from "@/server/formats/notebook";
import { llmEnabled } from "@/server/llm";
import { getRunnerMode } from "@/server/runner";

export const metadata: Metadata = { title: "Data notebook" };

/** /labs/notebook?id=<notebook id> — a dataset, a scratch code cell, and questions checked one by one. */
export default async function NotebookLabPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/labs/notebook");
  const { id } = await searchParams;
  const tasks = listNotebookTasks(user.id);
  const chosen = (typeof id === "string" ? findNotebookTask(user.id, id) : null) ?? (tasks[0] ? findNotebookTask(user.id, tasks[0].id) : null);
  const runner = await getRunnerMode();
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8">
      <LabHeader
        eyebrow="Labs · Data notebook"
        title="Explore the data. Answer as you go."
        description="A real dataset, a scratch cell that runs Python on it, and questions you check one at a time — numbers, judgment calls and short explanations."
      />
      <NotebookLab
        tasks={tasks}
        initial={chosen ? publicNotebookTask(chosen) : null}
        runnerAvailable={runner !== "unavailable"}
        canGenerate={llmEnabled() && runner !== "unavailable"}
      />
    </div>
  );
}
