"use client";
import * as React from "react";

// ── wall clock (seconds), hydration-safe: null during SSR / hydration ──
function subscribeClock(cb: () => void) {
  const t = window.setInterval(cb, 250);
  return () => window.clearInterval(t);
}
const clockSnapshot = () => Math.floor(Date.now() / 1000);
const clockServerSnapshot = () => null;

/** Current epoch seconds, ticking once per second. `null` on the server and during hydration. */
export function useNowSec(): number | null {
  return React.useSyncExternalStore<number | null>(subscribeClock, clockSnapshot, clockServerSnapshot);
}

// ── media query ──
export function useMediaQuery(query: string, serverDefault = true): boolean {
  const subscribe = React.useCallback(
    (cb: () => void) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", cb);
      return () => mql.removeEventListener("change", cb);
    },
    [query],
  );
  return React.useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => serverDefault,
  );
}

// ── `.dark` on <html> (one shared implementation for the whole app) ──
export { useIsDark } from "@/components/ui/use-theme";

// ── platform ──
const noopSubscribe = () => () => {};
export function useIsMac(): boolean {
  return React.useSyncExternalStore(
    noopSubscribe,
    () => /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent),
    () => false,
  );
}

/** Whether the keyboard event originated in a text field / editor (so single-key shortcuts must not fire). */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return Boolean(target.closest(".monaco-editor"));
}

/** Rough size of the edit between two strings (common prefix/suffix trimmed). */
export function changedChars(a: string, b: string): number {
  const max = Math.min(a.length, b.length);
  let start = 0;
  while (start < max && a.charCodeAt(start) === b.charCodeAt(start)) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a.charCodeAt(endA - 1) === b.charCodeAt(endB - 1)) {
    endA--;
    endB--;
  }
  return Math.max(endA - start, endB - start);
}

export function errorMessage(err: unknown, fallback = "Something went wrong"): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err) return err;
  return fallback;
}

export function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}
