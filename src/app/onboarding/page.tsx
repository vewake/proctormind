import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { OnboardingFlow } from "@/components/onboarding/onboarding-flow";
import { STEPS, type StepId } from "@/components/onboarding/steps";
import { getCurrentUser } from "@/server/auth";
import { llmEnabled } from "@/server/llm";
import { getProfileView } from "@/server/resume";

export const metadata: Metadata = {
  title: "Set up your practice",
  description: "Tell ProctorMind what you're preparing for and add your resume.",
};

/**
 * Full-screen onboarding (no app shell). `?redo=1` lets onboarded users run it again; `?step=` (kept in sync by
 * the flow) reopens the same step after a reload.
 */
export default async function OnboardingPage(props: PageProps<"/onboarding">) {
  const { redo, step } = await props.searchParams;
  const isRedo = redo === "1";
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(isRedo ? "/onboarding?redo=1" : "/onboarding")}`);
  if (user.onboarded && !isRedo) redirect("/dashboard");

  const stepId = typeof step === "string" && STEPS.some((s) => s.id === step) ? (step as StepId) : null;

  return (
    <OnboardingFlow
      user={{ name: user.name, onboarded: user.onboarded }}
      initialProfile={getProfileView(user.id)}
      aiParsing={llmEnabled()}
      initialStep={stepId}
    />
  );
}
