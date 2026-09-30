import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth";
import { homeFor, safeNext } from "@/components/shell/safe-next";
import { SignupForm } from "./signup-form";

export const metadata: Metadata = {
  title: "Create your account",
  description: "Create a free ProctorMind account and practice with a voice interviewer that asks why.",
};

export default async function SignupPage({ searchParams }: PageProps<"/signup">) {
  const next = safeNext((await searchParams).next);
  const user = await getCurrentUser();
  if (user) redirect(user.onboarded ? (next ?? "/dashboard") : homeFor(user));
  return <SignupForm next={next} />;
}
