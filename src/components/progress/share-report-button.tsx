"use client";
import * as React from "react";
import { toast } from "sonner";
import { ArrowUpRight, Check, Copy, Eye, ShareNetwork, Trash2 } from "@/components/icons";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  DEFAULT_SHARE_OPTIONS,
  MAX_ACTIVE_SHARE_LINKS,
  SHARE_EXPIRY_DAYS,
  shortDay,
  type CreateShareResponse,
  type ShareLinkView,
  type ShareOptions,
} from "@/lib/progress";

/**
 * "Share" for the report header: create a read-only link with what to include, copy it, and see / turn off
 * earlier links. A link's address is only known when it's created (the server keeps a hash), so this browser
 * remembers the ones it made to offer "Copy" again.
 */

const STORE = "pm-share-url:";

function remember(id: string, url: string) {
  try {
    localStorage.setItem(STORE + id, url);
  } catch {
    /* private mode — fine */
  }
}
function recall(id: string): string | null {
  try {
    return localStorage.getItem(STORE + id);
  } catch {
    return null;
  }
}
function forget(id: string) {
  try {
    localStorage.removeItem(STORE + id);
  } catch {
    /* ignore */
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

type Expiry = "1" | "7" | "30" | "90" | "never";

const EXPIRY_OPTIONS: { value: Expiry; label: string }[] = [
  ...SHARE_EXPIRY_DAYS.map((d) => ({ value: String(d) as Expiry, label: d === 1 ? "In 1 day" : `In ${d} days` })),
  { value: "never", label: "Never (until you turn it off)" },
];

function ToggleRow({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <label htmlFor={id} className="block cursor-pointer text-body font-medium text-fg">
          {label}
        </label>
        <p className="mt-0.5 text-small text-fg-muted">{hint}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative mt-0.5 inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200",
          checked ? "bg-accent-solid" : "bg-surface-3 ring-1 ring-line-strong ring-inset",
        )}
      >
        <span
          className={cn(
            "inline-block size-5 rounded-full bg-white shadow-soft transition-transform duration-200",
            checked ? "translate-x-[18px]" : "translate-x-0.5",
          )}
        />
      </button>
    </div>
  );
}

function hiddenSummary(o: ShareOptions): string {
  const hidden = [o.anonymous && "name", o.hideTranscript && "what was said", o.hideCode && "code"].filter(Boolean) as string[];
  return hidden.length ? `Hides ${hidden.join(", ")}` : "Shows everything";
}

function expiryText(l: ShareLinkView): string {
  if (l.status === "expired") return "Expired";
  if (!l.expiresAt) return "No expiry";
  return `Expires ${shortDay(l.expiresAt.slice(0, 10))}`;
}

export function ShareReportButton({
  interviewId,
  variant = "ghost",
  size = "sm",
  className,
}: {
  interviewId: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [include, setInclude] = React.useState({
    name: !DEFAULT_SHARE_OPTIONS.anonymous,
    transcript: !DEFAULT_SHARE_OPTIONS.hideTranscript,
    code: !DEFAULT_SHARE_OPTIONS.hideCode,
  });
  const [expiry, setExpiry] = React.useState<Expiry>("30");
  const [creating, setCreating] = React.useState(false);
  const [created, setCreated] = React.useState<{ id: string; url: string } | null>(null);
  const [copied, setCopied] = React.useState<string | null>(null);
  const [links, setLinks] = React.useState<ShareLinkView[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [revoking, setRevoking] = React.useState<string | null>(null);
  const urlRef = React.useRef<HTMLInputElement>(null);

  const load = React.useCallback(async () => {
    try {
      const res = await api<{ links: ShareLinkView[] }>(`/api/share?interviewId=${encodeURIComponent(interviewId)}`);
      setLinks(res.links);
    } catch (e) {
      setLinks([]);
      setError(e instanceof Error ? e.message : "Couldn't load your links.");
    }
  }, [interviewId]);

  const onOpenChange = (v: boolean) => {
    setOpen(v);
    if (v) {
      setError(null);
      setCreated(null);
      void load();
    }
  };

  const activeCount = links?.filter((l) => l.status === "active").length ?? 0;
  const atLimit = activeCount >= MAX_ACTIVE_SHARE_LINKS;

  async function create() {
    setCreating(true);
    setError(null);
    try {
      const res = await api<CreateShareResponse>("/api/share", {
        method: "POST",
        body: {
          interviewId,
          options: { anonymous: !include.name, hideTranscript: !include.transcript, hideCode: !include.code },
          expiresInDays: expiry === "never" ? null : Number(expiry),
        },
      });
      const url = `${window.location.origin}${res.path}`;
      remember(res.id, url);
      setCreated({ id: res.id, url });
      setLinks((prev) => [res.link, ...(prev ?? [])]);
      if (await copyText(url)) {
        setCopied(res.id);
        toast.success("Link created and copied");
      }
      requestAnimationFrame(() => urlRef.current?.select());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create a link. Please try again.");
    } finally {
      setCreating(false);
    }
  }

  async function copy(id: string, url: string) {
    if (await copyText(url)) {
      setCopied(id);
      toast.success("Link copied");
    } else {
      urlRef.current?.select();
      toast("Select the link and copy it");
    }
  }

  async function revoke(id: string) {
    setRevoking(id);
    try {
      await api(`/api/share/${id}`, { method: "DELETE" });
      forget(id);
      setLinks((prev) => prev?.filter((l) => l.id !== id) ?? null);
      if (created?.id === id) setCreated(null);
      toast.success("Link turned off");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't turn the link off.");
    } finally {
      setRevoking(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant={variant} size={size} className={className}>
          <ShareNetwork />
          Share
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Share this report"
        description="Anyone with the link can view a read-only summary. Your contact details, resume and session monitoring are never included."
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <div className="divide-y divide-line">
          <ToggleRow
            id={`share-name-${interviewId}`}
            label="Include my name"
            hint="Off shows you as “Candidate”."
            checked={include.name}
            onChange={(v) => setInclude((s) => ({ ...s, name: v }))}
          />
          <ToggleRow
            id={`share-quotes-${interviewId}`}
            label="Include what was said"
            hint="Quotes from the conversation."
            checked={include.transcript}
            onChange={(v) => setInclude((s) => ({ ...s, transcript: v }))}
          />
          <ToggleRow
            id={`share-code-${interviewId}`}
            label="Include my code"
            hint="The code you submitted for each problem."
            checked={include.code}
            onChange={(v) => setInclude((s) => ({ ...s, code: v }))}
          />
        </div>

        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="text-small font-medium text-fg">Link expires</span>
            <Select<Expiry> aria-label="Link expires" value={expiry} onValueChange={setExpiry} options={EXPIRY_OPTIONS} />
          </label>
          <Button onClick={create} loading={creating} disabled={atLimit} className="sm:w-auto">
            Create link
          </Button>
        </div>
        {atLimit && (
          <p className="mt-2 text-small text-warning-fg">
            You have {MAX_ACTIVE_SHARE_LINKS} active links. Turn one off to create another.
          </p>
        )}
        {error && (
          <p role="alert" className="mt-2 text-small text-danger-fg">
            {error}
          </p>
        )}

        {created && (
          <div className="mt-4 rounded-2xl border border-accent/25 bg-accent-soft p-3">
            <div className="flex gap-2">
              <input
                ref={urlRef}
                readOnly
                value={created.url}
                aria-label="Share link"
                onFocus={(e) => e.currentTarget.select()}
                className="h-9 min-w-0 flex-1 rounded-xl border border-line-strong bg-surface px-3 font-mono text-caption text-fg outline-none focus:border-accent"
              />
              <Button size="sm" className="h-9" onClick={() => copy(created.id, created.url)}>
                {copied === created.id ? <Check /> : <Copy />}
                {copied === created.id ? "Copied" : "Copy"}
              </Button>
            </div>
            <a
              href={created.url}
              target="_blank"
              rel="noreferrer noopener"
              className="mt-2 inline-flex items-center gap-1 text-small font-medium text-accent underline-offset-4 hover:underline"
            >
              Preview what they&apos;ll see
              <ArrowUpRight className="size-3.5" aria-hidden />
            </a>
          </div>
        )}

        <div className="mt-6">
          <h3 className="text-small font-semibold text-fg">Your links</h3>
          {links == null ? (
            <p className="mt-2 text-small text-fg-subtle">Loading…</p>
          ) : links.length === 0 ? (
            <p className="mt-2 text-small text-fg-subtle">No links yet.</p>
          ) : (
            <ul className="mt-2 divide-y divide-line rounded-2xl border border-line">
              {links.map((l) => {
                const url = created?.id === l.id ? created.url : recall(l.id);
                return (
                  <li key={l.id} className="flex items-center gap-3 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className={cn("truncate text-small font-medium", l.status === "expired" ? "text-fg-muted" : "text-fg")}>
                        Created {shortDay(l.createdAt.slice(0, 10))}
                        <span className="font-normal text-fg-muted"> · {hiddenSummary(l.options)}</span>
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 text-caption text-fg-muted">
                        <Eye className="size-3.5" aria-hidden />
                        {l.views} view{l.views === 1 ? "" : "s"} · {expiryText(l)}
                      </p>
                    </div>
                    {url && l.status === "active" && (
                      <Button variant="ghost" size="icon-sm" aria-label="Copy link" onClick={() => copy(l.id, url)}>
                        {copied === l.id ? <Check /> : <Copy />}
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={l.status === "active" ? "Turn off link" : "Remove expired link"}
                      loading={revoking === l.id}
                      onClick={() => revoke(l.id)}
                      className="hover:text-danger-fg"
                    >
                      {revoking === l.id ? null : <Trash2 />}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
