"use client";
import * as React from "react";
import { Dialog as D } from "radix-ui";
import { X } from "@/components/icons";
import { cn } from "@/lib/utils";

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

export function DialogContent({
  className,
  children,
  title,
  description,
  hideClose,
  ...props
}: React.ComponentProps<typeof D.Content> & {
  title: React.ReactNode;
  description?: React.ReactNode;
  hideClose?: boolean;
}) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] data-[state=closed]:animate-out data-[state=open]:animate-in" />
      <D.Content
        className={cn(
          "fixed top-1/2 left-1/2 z-50 w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-3xl border border-line bg-surface p-6 shadow-float outline-none",
          className,
        )}
        {...props}
      >
        <D.Title className="text-title-sm font-semibold tracking-[-0.015em]">{title}</D.Title>
        {description ? (
          <D.Description className="mt-1 text-body text-pretty text-fg-muted">{description}</D.Description>
        ) : (
          <D.Description className="sr-only">{typeof title === "string" ? title : "Dialog"}</D.Description>
        )}
        <div className="mt-5">{children}</div>
        {!hideClose && (
          <D.Close className="absolute top-4 right-4 cursor-pointer rounded-full p-1.5 text-fg-subtle hover:bg-surface-2 hover:text-fg">
            <X className="size-4" />
            <span className="sr-only">Close</span>
          </D.Close>
        )}
      </D.Content>
    </D.Portal>
  );
}
