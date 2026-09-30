"use client";
import * as React from "react";
import { Check } from "@/components/icons";
import { EXPERIENCE_LEVELS, LANGUAGE_LABELS, LANGUAGES, type ExperienceLevel, type Language } from "@/lib/types";
import { cn } from "@/lib/utils";
import { LEVEL_HINTS } from "./labels";

const LEVELS = Object.keys(EXPERIENCE_LEVELS) as ExperienceLevel[];

const LANGUAGE_GLYPHS: Record<Language, string> = { python: "py", javascript: "js", cpp: "c++", java: "java" };

/** Radio-card group (native radios → arrow-key navigation for free). */
function RadioCards<T extends string>({
  legend,
  name,
  value,
  onChange,
  options,
  columns,
}: {
  legend: string;
  name: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; hint?: string; glyph?: string }[];
  columns: string;
}) {
  return (
    <fieldset>
      <legend className="mb-3 text-small font-medium text-fg">{legend}</legend>
      <div className={cn("grid gap-2", columns)}>
        {options.map((o) => {
          const checked = o.value === value;
          return (
            <label
              key={o.value}
              className={cn(
                "relative flex cursor-pointer items-center gap-3 rounded-2xl border bg-surface px-3.5 py-3 transition-[border-color,box-shadow,background] duration-150",
                "has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-accent-soft",
                checked ? "border-accent shadow-[0_0_0_1px_var(--accent)]" : "border-line hover:border-line-strong",
              )}
            >
              <input
                type="radio"
                name={name}
                value={o.value}
                checked={checked}
                onChange={() => onChange(o.value)}
                className="sr-only"
              />
              {o.glyph && (
                <span
                  aria-hidden
                  className={cn(
                    "inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-1.5 font-mono text-caption font-semibold transition-colors",
                    checked ? "bg-accent-solid text-white" : "bg-surface-2 text-fg-muted",
                  )}
                >
                  {o.glyph}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block text-body font-medium text-fg">{o.label}</span>
                {o.hint && <span className="block text-caption text-fg-subtle">{o.hint}</span>}
              </span>
              <span
                aria-hidden
                className={cn(
                  "inline-flex size-4.5 shrink-0 items-center justify-center rounded-full border transition-colors",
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

export function LevelField({ value, onChange }: { value: ExperienceLevel; onChange: (v: ExperienceLevel) => void }) {
  return (
    <RadioCards
      legend="Experience level"
      name="experience-level"
      value={value}
      onChange={onChange}
      columns="grid-cols-1 sm:grid-cols-2"
      options={LEVELS.map((l) => ({ value: l, label: EXPERIENCE_LEVELS[l], hint: LEVEL_HINTS[l] }))}
    />
  );
}

export function LanguageField({ value, onChange }: { value: Language; onChange: (v: Language) => void }) {
  return (
    <RadioCards
      legend="Preferred coding language"
      name="preferred-language"
      value={value}
      onChange={onChange}
      columns="grid-cols-1 min-[420px]:grid-cols-2"
      options={LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_LABELS[l], glyph: LANGUAGE_GLYPHS[l] }))}
    />
  );
}
