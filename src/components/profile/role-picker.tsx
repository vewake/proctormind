"use client";
import * as React from "react";
import { Check } from "@/components/icons";
import { Input } from "@/components/ui/input";
import { ROLE_PRESETS, rolePreset } from "@/lib/roles";
import type { RoleId } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Role as edited in the profile / onboarding: the preset plus an optional title in the candidate's words. */
export interface RoleDraft {
  roleId: RoleId;
  targetRole: string;
}

const PRESET_LABELS = new Set(ROLE_PRESETS.map((p) => p.label.toLowerCase()));

/** Picking a preset relabels the title only when the title was empty or another preset's label. */
export function pickPreset(prev: RoleDraft, roleId: RoleId): RoleDraft {
  const t = prev.targetRole.trim().toLowerCase();
  const generic = t === "" || PRESET_LABELS.has(t);
  return { roleId, targetRole: generic ? rolePreset(roleId).label : prev.targetRole };
}

/** What the API gets: an empty title falls back to the preset label. */
export function roleBody(d: RoleDraft): { roleId: RoleId; targetRole: string } {
  return { roleId: d.roleId, targetRole: d.targetRole.trim() || rolePreset(d.roleId).label };
}

/**
 * Role presets as radio cards (label + one-line blurb). Native radios, so arrow keys move between them;
 * the visible focus ring sits on the card.
 */
export function RolePresetPicker({
  value,
  onChange,
  legend = "Role",
  description,
  name = "role-preset",
  className,
}: {
  value: RoleId;
  onChange: (id: RoleId) => void;
  legend?: string;
  description?: React.ReactNode;
  name?: string;
  className?: string;
}) {
  const descId = React.useId();
  return (
    <fieldset className={className} aria-describedby={description ? descId : undefined}>
      <legend className="text-small font-medium text-fg">{legend}</legend>
      {description && (
        <p id={descId} className="mt-1 text-caption text-fg-subtle">
          {description}
        </p>
      )}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {ROLE_PRESETS.map((p) => {
          const checked = p.id === value;
          return (
            <label
              key={p.id}
              className={cn(
                "relative flex cursor-pointer items-start gap-3 rounded-2xl border bg-surface px-3.5 py-3 transition-[border-color,box-shadow,background] duration-150",
                "has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-accent-soft",
                checked ? "border-accent shadow-[0_0_0_1px_var(--accent)]" : "border-line hover:border-line-strong",
              )}
            >
              <input
                type="radio"
                name={name}
                value={p.id}
                checked={checked}
                onChange={() => onChange(p.id)}
                className="sr-only"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-body font-medium text-fg">{p.label}</span>
                <span className="block text-caption text-fg-muted">{p.blurb}</span>
              </span>
              <span
                aria-hidden
                className={cn(
                  "mt-0.5 inline-flex size-4.5 shrink-0 items-center justify-center rounded-full border transition-colors",
                  checked ? "border-accent-solid bg-accent-solid text-white" : "border-line-strong",
                )}
              >
                {checked && <Check weight="bold" className="size-3" />}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Optional free-text title ("ML Engineer at a fintech"); shown on reports and to your interviewer. */
export function RoleTitleField({
  value,
  onChange,
  roleId,
  id = "role-title",
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  roleId: RoleId;
  id?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-small font-medium text-fg">
        Job title <span className="font-normal text-fg-subtle">(optional)</span>
      </label>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={`e.g. ${rolePreset(roleId).label} at a fintech startup`}
        autoComplete="organization-title"
        maxLength={80}
        aria-describedby={`${id}-hint`}
      />
      <p id={`${id}-hint`} className="text-caption text-fg-subtle">
        In your words. Questions follow the {rolePreset(roleId).label} mix.
      </p>
    </div>
  );
}
