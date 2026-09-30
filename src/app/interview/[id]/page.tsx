import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth";
import { getInterviewState } from "@/server/engine";
import { HttpError } from "@/server/http";
import type { InterviewStateView } from "@/lib/types";
import { InterviewRoom } from "@/components/interview/interview-room";

export const metadata: Metadata = { title: "Interview" };

export default async function InterviewPage(props: PageProps<"/interview/[id]">) {
  const { id } = await props.params;
  const search = await props.searchParams;

  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/interview/${id}`)}`);
  if (!user.onboarded) redirect("/onboarding");

  let state: InterviewStateView;
  try {
    state = await getInterviewState(user.id, id);
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) notFound();
    throw err;
  }
  if (state.status !== "active") redirect(`/report/${id}`);

  const camera = search.camera;
  const cameraRequested = camera === "1" || (Array.isArray(camera) && camera.includes("1"));

  return <InterviewRoom initialState={state} cameraRequested={cameraRequested} />;
}
