"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { UserRound } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-title";
import { AccountSection } from "./bits";
import { DangerZone } from "./danger-zone";
import { DeviceList } from "./device-list";
import { ExportCard } from "./export-card";
import { PasswordForm } from "./password-form";
import type { AccountView, DeviceSession } from "./types";

/** /account: password, signed-in devices, data export, and (last) deleting the resume or the account. */
export function AccountSettings({ initial }: { initial: AccountView }) {
  const router = useRouter();
  const [sessions, setSessions] = React.useState<DeviceSession[]>(initial.sessions);
  const [resume, setResume] = React.useState(initial.resume);

  return (
    <div className="pb-16">
      <PageHeader
        className="pb-6 sm:pb-8"
        title="Account"
        description="Your password, where you're signed in, and your data."
        actions={
          <Button asChild variant="secondary" size="sm">
            <Link href="/profile">
              <UserRound aria-hidden />
              Edit profile
            </Link>
          </Button>
        }
      />

      <AccountSection id="password" title="Password" description="Changing it signs you out on every other device.">
        <PasswordForm email={initial.email} onChanged={setSessions} />
      </AccountSection>

      <AccountSection
        id="devices"
        title="Signed-in devices"
        description="Everywhere you're signed in right now, listed by when you signed in. Sign out of any you don't recognize."
      >
        <DeviceList sessions={sessions} onChange={setSessions} />
      </AccountSection>

      <AccountSection
        id="data"
        title="Your data"
        description="Take a copy of everything you've added and every session you've done."
      >
        <ExportCard />
      </AccountSection>

      <AccountSection id="delete" title="Delete data" description="These can't be undone. We'll ask you to confirm first.">
        <DangerZone
          email={initial.email}
          resume={resume}
          onResumeDeleted={() => {
            setResume(null);
            router.refresh();
          }}
        />
      </AccountSection>
    </div>
  );
}
