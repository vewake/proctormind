"use client";
import * as React from "react";
import { Dialog as D } from "radix-ui";
import { X } from "@/components/icons";
import { Button } from "@/components/ui";
import { cn } from "@/lib/utils";

/**
 * The room's confirmation dialog: a bottom sheet with full-width stacked buttons on phones (thumb-reachable,
 * the safe choice at the bottom), a compact centred dialog from `sm` up. The safe action gets focus.
 */
export function ConfirmSheet({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  confirmIcon,
  cancelLabel = "Cancel",
  tone = "primary",
  onConfirm,
  focusConfirm = false,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  confirmLabel: React.ReactNode;
  confirmIcon?: React.ReactNode;
  cancelLabel?: React.ReactNode;
  /** danger = irreversible (ending a timed interview); everything else is the room's one primary action */
  tone?: "primary" | "danger";
  onConfirm: () => void;
  /** focus the confirm button instead of cancel (when confirming is the expected, safe path) */
  focusConfirm?: boolean;
  /** extra content between the description and the buttons */
  children?: React.ReactNode;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px]" />
        <D.Content
          className={cn(
            "pm-rise fixed z-50 border border-line bg-surface shadow-float outline-none [--pm-rise-y:24px]",
            "inset-x-0 bottom-0 rounded-t-[28px] px-5 pt-2.5 pb-[max(1.25rem,env(safe-area-inset-bottom))]",
            "sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[calc(100vw-2rem)] sm:max-w-[420px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl sm:p-6 sm:[--pm-rise-y:8px]",
          )}
        >
          <div className="mx-auto mb-4 h-1 w-9 rounded-full bg-line-strong sm:hidden" aria-hidden />
          <D.Title className="pr-8 text-title-sm font-semibold tracking-[-0.02em] text-balance">{title}</D.Title>
          {description ? (
            <D.Description className="mt-1.5 text-body text-pretty text-fg-muted">{description}</D.Description>
          ) : (
            <D.Description className="sr-only">{typeof title === "string" ? title : "Confirm"}</D.Description>
          )}
          {children}
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <D.Close asChild>
              <Button variant="secondary" autoFocus={!focusConfirm} className="h-12 w-full sm:h-10 sm:w-auto">
                {cancelLabel}
              </Button>
            </D.Close>
            <Button
              variant={tone === "danger" ? "danger" : "primary"}
              autoFocus={focusConfirm}
              onClick={() => {
                onOpenChange(false);
                onConfirm();
              }}
              className="h-12 w-full sm:h-10 sm:w-auto"
            >
              {confirmIcon}
              {confirmLabel}
            </Button>
          </div>
          <D.Close className="absolute top-4 right-4 hidden cursor-pointer rounded-full p-1.5 text-fg-subtle hover:bg-surface-2 hover:text-fg sm:inline-flex">
            <X className="size-4" />
            <span className="sr-only">Close</span>
          </D.Close>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
