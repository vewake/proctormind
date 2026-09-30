import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { OnsiteLoop } from "@/components/prep/onsite-views";
import { getCurrentUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { getLoop } from "@/server/prep";

export const metadata: Metadata = { title: "Virtual onsite" };

export default async function OnsiteLoopPage(props: PageProps<"/onsite/[id]">) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=/onsite/${encodeURIComponent(id)}`);
  let loop;
  try {
    loop = getLoop(user.id, id);
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) notFound();
    throw err;
  }
  return <OnsiteLoop loop={loop} />;
}
