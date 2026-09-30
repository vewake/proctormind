"use client";
import * as React from "react";
import { Select as S } from "radix-ui";
import { Check, ChevronDown } from "@/components/icons";
import { cn } from "@/lib/utils";

/** Simple controlled select. */
export function Select<T extends string>({
  value,
  onValueChange,
  options,
  placeholder,
  className,
  size = "md",
  disabled,
  "aria-label": ariaLabel,
}: {
  value: T | undefined;
  onValueChange: (v: T) => void;
  options: { value: T; label: React.ReactNode; description?: string }[];
  placeholder?: string;
  className?: string;
  size?: "sm" | "md";
  disabled?: boolean;
  "aria-label"?: string;
}) {
  return (
    <S.Root value={value} onValueChange={(v) => onValueChange(v as T)} disabled={disabled}>
      <S.Trigger
        aria-label={ariaLabel}
        className={cn(
          "inline-flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-line-strong bg-surface px-3 text-body text-fg outline-none focus:border-accent focus:ring-4 focus:ring-accent-soft disabled:opacity-60 data-[placeholder]:text-fg-subtle",
          size === "sm" ? "h-8 rounded-lg text-small" : "h-10",
          className,
        )}
      >
        <S.Value placeholder={placeholder} />
        <S.Icon>
          <ChevronDown className="size-4 text-fg-subtle" />
        </S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content
          position="popper"
          sideOffset={6}
          className="z-50 max-h-80 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-lift"
        >
          <S.Viewport>
            {options.map((o) => (
              <S.Item
                key={o.value}
                value={o.value}
                className="relative flex cursor-pointer items-center rounded-lg py-2 pr-8 pl-2.5 text-body text-fg outline-none select-none data-[highlighted]:bg-surface-2"
              >
                <div className="flex flex-col">
                  <S.ItemText>{o.label}</S.ItemText>
                  {o.description && <span className="text-caption text-fg-subtle">{o.description}</span>}
                </div>
                <S.ItemIndicator className="absolute right-2.5">
                  <Check className="size-4 text-accent" />
                </S.ItemIndicator>
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}
