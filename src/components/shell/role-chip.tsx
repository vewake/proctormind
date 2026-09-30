"use client";
import * as React from "react";
import { toast } from "sonner";
import { ArrowRight, Briefcase, Check, ChevronDown, NotebookPen } from "@/components/icons";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ApiError, api } from "@/lib/api";
import { ROLE_PRESETS, matchRolePreset, rolePreset } from "@/lib/roles";
import type { ProfileView, RoleId } from "@/lib/types";
import { cn } from "@/lib/utils";

/** A role as the UI holds it: the preset code branches on + the title the candidate sees. */
export interface RoleValue {
  roleId: RoleId;
  targetRole: string;
}

/** What to show for a role: the free-text title when there is one, else the preset's label. */
export function roleTitle(v: RoleValue): string {
  return v.targetRole.trim() || rolePreset(v.roleId).label;
}

/** True when the title is the candidate's own words rather than a preset label. */
export function isCustomRole(v: RoleValue): boolean {
  const t = v.targetRole.trim().toLowerCase();
  return t !== "" && !ROLE_PRESETS.some((p) => p.label.toLowerCase() === t);
}

function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.status >= 500 ? "Something went wrong on our side. Please try again." : err.message;
  return "Check your connection and try again.";
}

/**
 * Role state that saves itself as the profile default (optimistically). A preset sends `{ roleId, targetRole }`;
 * free text sends `{ targetRole }` and the server matches the preset. Out-of-order responses are ignored.
 */
export function useProfileRole(initial: RoleValue, opts: { onSaved?: (p: ProfileView) => void } = {}) {
  const [role, setRole] = React.useState<RoleValue>(initial);
  // follow the server's value when it changes under us (⌘K "Switch role…" saves, then router.refresh())
  const initialKey = `${initial.roleId}|${initial.targetRole}`;
  const [seenKey, setSeenKey] = React.useState(initialKey);
  if (seenKey !== initialKey) {
    setSeenKey(initialKey);
    setRole(initial);
  }
  const seq = React.useRef(0);
  const onSaved = React.useRef(opts.onSaved);
  React.useEffect(() => {
    onSaved.current = opts.onSaved;
  });

  const change = React.useCallback(
    async (next: RoleValue) => {
      const prev = role;
      const id = ++seq.current;
      setRole(next);
      const body = isCustomRole(next)
        ? { targetRole: next.targetRole.trim() }
        : { roleId: next.roleId, targetRole: rolePreset(next.roleId).label };
      try {
        const { profile } = await api<{ profile: ProfileView }>("/api/profile", { method: "PUT", body });
        if (id !== seq.current) return;
        setRole({ roleId: profile.roleId, targetRole: profile.targetRole });
        onSaved.current?.(profile);
        toast.success(`Practicing as ${profile.targetRole}`, {
          description: "Saved as your default. Questions and topics now fit this role.",
        });
      } catch (err) {
        if (id !== seq.current) return;
        setRole(prev);
        toast.error("Couldn't switch your role", { description: errorText(err) });
      }
    },
    [role],
  );

  return { role, change, setRole } as const;
}

/**
 * "Practicing as [ML Engineer ▾]" — a pill that opens the role presets (label + one-line blurb) plus an
 * "Other…" free-text option. Controlled: the parent decides whether a change is saved (see useProfileRole).
 */
export function RoleChip({
  value,
  onChange,
  className,
  size = "md",
}: {
  value: RoleValue;
  onChange: (next: RoleValue) => void;
  className?: string;
  size?: "sm" | "md";
}) {
  const [open, setOpen] = React.useState(false);
  const custom = isCustomRole(value);
  const [other, setOther] = React.useState(custom);
  const [text, setText] = React.useState(custom ? value.targetRole : "");
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const title = roleTitle(value);
  const selectedIndex = custom ? -1 : ROLE_PRESETS.findIndex((p) => p.id === value.roleId);
  const guess = text.trim() ? rolePreset(matchRolePreset(text)) : null;

  const pick = (id: RoleId) => {
    setOpen(false);
    if (id !== value.roleId || custom) onChange({ roleId: id, targetRole: rolePreset(id).label });
  };

  const submitOther = (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return inputRef.current?.focus();
    setOpen(false);
    if (t !== value.targetRole.trim()) onChange({ roleId: matchRolePreset(t), targetRole: t });
  };

  const onKeyDown = (e: React.KeyboardEvent, i: number) => {
    const n = ROLE_PRESETS.length;
    const to =
      e.key === "ArrowDown" ? (i + 1) % n : e.key === "ArrowUp" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    refs.current[to]?.focus();
  };

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setOther(custom);
          setText(custom ? value.targetRole : "");
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Role: ${title}. Change role`}
          className={cn(
            "group inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border border-line bg-surface font-medium text-fg shadow-soft transition-[border-color,box-shadow,background] duration-150 hover:border-line-strong hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent data-[state=open]:border-accent/50 data-[state=open]:ring-4 data-[state=open]:ring-accent-soft",
            size === "sm" ? "h-7 pr-2 pl-2.5 text-caption" : "h-8 pr-2.5 pl-3 text-small",
            className,
          )}
        >
          <Briefcase weight="duotone" className="size-3.5 shrink-0 text-accent" aria-hidden />
          <span className="truncate">{title}</span>
          <ChevronDown
            className="size-3.5 shrink-0 text-fg-subtle transition-transform duration-200 group-data-[state=open]:rotate-180"
            aria-hidden
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Choose your role"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          if (custom) inputRef.current?.focus();
          else refs.current[Math.max(0, selectedIndex)]?.focus();
        }}
      >
        <div className="px-2.5 pt-2 pb-2">
          <p className="text-small font-semibold text-fg">Practicing as</p>
          <p className="mt-0.5 text-caption text-pretty text-fg-muted">
            Your default role. Questions, topics and your interviewer adapt to it.
          </p>
        </div>
        <div role="radiogroup" aria-label="Role presets" className="max-h-[min(52vh,360px)] overflow-y-auto overscroll-contain">
          {ROLE_PRESETS.map((p, i) => {
            const checked = i === selectedIndex;
            return (
              <button
                key={p.id}
                ref={(el) => {
                  refs.current[i] = el;
                }}
                type="button"
                role="radio"
                aria-checked={checked}
                tabIndex={checked || (selectedIndex < 0 && i === 0) ? 0 : -1}
                onClick={() => pick(p.id)}
                onKeyDown={(e) => onKeyDown(e, i)}
                className={cn(
                  "flex w-full cursor-pointer items-start gap-3 rounded-xl px-2.5 py-2 text-left transition-colors outline-none hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:ring-2 focus-visible:ring-accent/40",
                  checked && "bg-accent-soft hover:bg-accent-soft",
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-small font-medium text-fg">{p.label}</span>
                  <span className="block text-caption text-fg-muted">{p.blurb}</span>
                </span>
                <Check
                  weight="bold"
                  className={cn("mt-0.5 size-4 shrink-0 text-accent", !checked && "invisible")}
                  aria-hidden
                />
              </button>
            );
          })}
        </div>
        <div className="mt-1 border-t border-line pt-1">
          {other ? (
            <form onSubmit={submitOther} className="px-1.5 pt-1.5 pb-1">
              <label htmlFor="role-other" className="px-1 text-caption font-medium text-fg-muted">
                Your role, in your words
              </label>
              <div className="mt-1.5 flex items-center gap-1.5">
                <input
                  ref={inputRef}
                  id="role-other"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  maxLength={80}
                  placeholder="e.g. Quant developer"
                  autoComplete="organization-title"
                  className="h-9 min-w-0 flex-1 rounded-xl border border-line-strong bg-surface px-3 text-small text-fg outline-none placeholder:text-fg-subtle focus:border-accent focus:ring-4 focus:ring-accent-soft"
                />
                <button
                  type="submit"
                  aria-label="Use this role"
                  className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-accent-solid text-white transition-colors hover:bg-accent-solid-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <ArrowRight className="size-4" />
                </button>
              </div>
              <p className="mt-1.5 min-h-4 px-1 text-caption text-fg-subtle" aria-live="polite">
                {guess ? `Questions follow the ${guess.label} mix.` : ""}
              </p>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setOther(true);
                requestAnimationFrame(() => inputRef.current?.focus());
              }}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-small font-medium text-fg-muted transition-colors outline-none hover:bg-surface-2 hover:text-fg focus-visible:bg-surface-2 focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <NotebookPen className="size-4" aria-hidden />
              Other…
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
