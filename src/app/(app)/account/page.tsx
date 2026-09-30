import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccountSettings } from "@/components/account/account-settings";
import { getCurrentUser } from "@/server/auth";
import { getAccountView } from "@/server/account";

export const metadata: Metadata = {
  title: "Account",
  description: "Your password, signed-in devices and your data.",
};

export default async function AccountPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/account");
  return <AccountSettings initial={await getAccountView(user)} />;
}
