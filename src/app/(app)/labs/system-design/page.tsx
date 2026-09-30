import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SystemDesignLab } from "@/components/whiteboard/system-design-lab";
import { isRoleId } from "@/lib/roles";
import { getCurrentUser } from "@/server/auth";
import { llmEnabled } from "@/server/llm";
import { curatedFor, labsProfile } from "@/server/sysdesign";

export const metadata: Metadata = {
  title: "System design",
  description: "Whiteboard a system design and get stage-by-stage feedback.",
};

/** /labs/system-design?role=<RoleId>&prompt=<id> */
export default async function SystemDesignPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/labs/system-design");
  const sp = await searchParams;
  const profile = labsProfile(user.id);
  const roleId = isRoleId(sp.role) ? sp.role : profile.roleId;
  const prompts = curatedFor(roleId, profile.level);
  const requested = typeof sp.prompt === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(sp.prompt) ? sp.prompt : null;
  return (
    <SystemDesignLab
      prompts={prompts}
      initialPromptId={prompts[0].id}
      requestedPromptId={requested && prompts.some((p) => p.id === requested) ? requested : null}
      roleId={roleId}
      level={profile.level}
      reviews={llmEnabled()}
    />
  );
}
