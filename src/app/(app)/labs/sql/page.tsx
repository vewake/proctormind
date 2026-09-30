import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LabHeader } from "@/components/sql/lab-kit";
import { SqlLab } from "@/components/sql/sql-lab";
import { getCurrentUser } from "@/server/auth";
import { findSqlProblem, listSqlProblems, publicSqlProblem } from "@/server/formats/sql";
import { llmEnabled } from "@/server/llm";
import { getRunnerMode } from "@/server/runner";

export const metadata: Metadata = { title: "SQL lab" };

/** /labs/sql?id=<problem id> — SQL against a real database: schema browser, editor, run on sample / submit on all. */
export default async function SqlLabPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/labs/sql");
  const { id } = await searchParams;
  const problems = listSqlProblems(user.id);
  const chosen = (typeof id === "string" ? findSqlProblem(user.id, id) : null) ?? (problems[0] ? findSqlProblem(user.id, problems[0].id) : null);
  const runner = await getRunnerMode();
  return (
    <div className="flex flex-col gap-8">
      <LabHeader
        eyebrow="Labs · SQL"
        title="Query a real database"
        description="Write one query against real tables. Run checks it on the sample rows you can see; Submit also checks hidden datasets built around the tricky cases."
      />
      <SqlLab
        problems={problems}
        initial={chosen ? publicSqlProblem(chosen) : null}
        runnerAvailable={runner !== "unavailable"}
        canGenerate={llmEnabled() && runner !== "unavailable"}
      />
    </div>
  );
}
