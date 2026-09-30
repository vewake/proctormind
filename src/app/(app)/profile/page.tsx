import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ProfileSettings } from "@/components/profile/profile-settings";
import { getCurrentUser } from "@/server/auth";
import { llmEnabled } from "@/server/llm";
import { getProfileView } from "@/server/resume";

export const metadata: Metadata = {
  title: "Profile",
  description: "Your target role, resume and focus areas.",
};

export default async function ProfilePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/profile");
  return <ProfileSettings initialProfile={getProfileView(user.id)} aiParsing={llmEnabled()} />;
}
