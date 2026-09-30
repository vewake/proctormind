import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth";
import { homeFor, safeNext } from "@/components/shell/safe-next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to ProctorMind to continue practicing with your voice interviewer.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const next = safeNext((await searchParams).next);
  const user = await getCurrentUser();
  if (user) redirect(user.onboarded ? (next ?? "/dashboard") : homeFor(user));
  return <LoginForm next={next} />;
}
