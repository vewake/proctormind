"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, FileText, Trash2, type IconType } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { FormError, PasswordInput, errorText } from "./bits";
import { useDataExport } from "./export-card";
import { DELETE_PHRASE, confirmsDeletion, type AccountView } from "./types";

function DangerRow({
  icon: Icon,
  title,
  description,
  note,
  action,
}: {
  icon: IconType;
  title: string;
  description: string;
  note?: React.ReactNode;
  action: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:p-6">
      <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-danger-soft text-danger-fg sm:inline-flex">
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-body font-medium text-fg">{title}</p>
        <p className="mt-0.5 text-small text-pretty text-fg-muted">{description}</p>
        {note && <p className="mt-1.5 truncate text-caption text-fg-subtle">{note}</p>}
      </div>
      <div className="shrink-0">{action}</div>
    </div>
  );
}

// ───────────────────────────── resume ─────────────────────────────

function DeleteResumeDialog({
  open,
  onOpenChange,
  fileName,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fileName: string | null;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/account/resume", { method: "DELETE" });
      onDeleted();
      onOpenChange(false);
      toast.success("Resume deleted", { description: "Upload a new one from your profile any time." });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (busy) return;
        setError(null);
        onOpenChange(o);
      }}
    >
      <DialogContent
        title="Delete your resume?"
        description={`We'll remove ${fileName ? `“${fileName}”` : "your resume"}, its text and everything we read from it. Your profile, sessions and reports stay.`}
        hideClose={busy}
      >
        <div className="space-y-4">
          {error && <FormError>{error}</FormError>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <DialogClose asChild>
              <Button variant="ghost" disabled={busy}>
                Keep it
              </Button>
            </DialogClose>
            <Button variant="danger" onClick={() => void confirm()} loading={busy}>
              Delete resume
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ───────────────────────────── account ─────────────────────────────

function DeleteAccountDialog({
  open,
  onOpenChange,
  email,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  email: string;
}) {
  const router = useRouter();
  const exporter = useDataExport();
  const [typed, setTyped] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const ready = confirmsDeletion(typed, email) && password.length > 0;

  const reset = () => {
    setTyped("");
    setPassword("");
    setError(null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api("/api/account/delete", { method: "POST", body: { confirmation: typed, password } });
      setDone(true);
      toast.success("Your account has been deleted", { description: "Thanks for practicing with ProctorMind." });
      router.replace("/?goodbye=1");
      router.refresh();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (busy || done) return;
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent
        title="Delete your account?"
        description="This permanently deletes your account and everything in it: your profile and resume, every session and report, your plan, stories, drills and saved questions. Share links stop working and you're signed out everywhere. This can't be undone."
        className="max-w-xl"
        hideClose={busy || done}
      >
        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-5">
          <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
          <div className="flex flex-col gap-2 rounded-2xl border border-line bg-surface-2/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-small text-fg-muted">Want a copy of your data first?</p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void exporter.download()}
              loading={exporter.busy}
              disabled={busy || done}
            >
              {!exporter.busy && <Download aria-hidden />}
              Download my data
            </Button>
          </div>
          <Field
            htmlFor="delete-account-confirm"
            label={
              <>
                Type <span className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-small">{DELETE_PHRASE}</span> to
                confirm
              </>
            }
            hint="Or type your email address."
          >
            <Input
              id="delete-account-confirm"
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
                setError(null);
              }}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={320}
              disabled={busy || done}
            />
          </Field>
          <Field htmlFor="delete-account-password" label="Your password">
            <PasswordInput
              id="delete-account-password"
              name="password"
              autoComplete="current-password"
              value={password}
              maxLength={200}
              onChange={(e) => {
                setPassword(e.target.value);
                setError(null);
              }}
              disabled={busy || done}
            />
          </Field>
          {error && <FormError>{error}</FormError>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <DialogClose asChild>
              <Button type="button" variant="ghost" disabled={busy || done}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" variant="danger" disabled={!ready || done} loading={busy}>
              <Trash2 aria-hidden />
              Delete my account
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────────────────────── zone ─────────────────────────────

/** Deleting the resume or the whole account. Both ask again in a dialog; the account also needs the password. */
export function DangerZone({
  email,
  resume,
  onResumeDeleted,
}: {
  email: string;
  resume: AccountView["resume"];
  onResumeDeleted: () => void;
}) {
  const [dialog, setDialog] = React.useState<"resume" | "account" | null>(null);
  const setOpen = (which: "resume" | "account") => (open: boolean) => setDialog(open ? which : null);

  return (
    <>
      <Card className="divide-y divide-line overflow-hidden border-danger/35">
        <DangerRow
          icon={FileText}
          title="Delete my resume"
          description="Removes the file and everything we read from it. Your profile, sessions and reports stay."
          note={resume ? (resume.fileName ?? "Your resume") : "You haven't added a resume."}
          action={
            <Button
              variant="danger"
              size="sm"
              className="w-full sm:w-auto"
              disabled={!resume}
              onClick={() => setDialog("resume")}
            >
              Delete resume
            </Button>
          }
        />
        <DangerRow
          icon={Trash2}
          title="Delete my account"
          description="Permanently deletes your account and all your data, and signs you out everywhere."
          action={
            <Button variant="danger" size="sm" className="w-full sm:w-auto" onClick={() => setDialog("account")}>
              Delete account
            </Button>
          }
        />
      </Card>
      <DeleteResumeDialog
        open={dialog === "resume"}
        onOpenChange={setOpen("resume")}
        fileName={resume?.fileName ?? null}
        onDeleted={onResumeDeleted}
      />
      <DeleteAccountDialog open={dialog === "account"} onOpenChange={setOpen("account")} email={email} />
    </>
  );
}
