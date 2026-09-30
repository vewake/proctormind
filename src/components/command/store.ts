"use client";
import * as React from "react";

/**
 * Open/closed state of the command palette and the keyboard-shortcuts sheet, shared by <CommandPalette/> (the
 * dialogs + their hotkeys) and <CommandHint/> (the header button) without a provider. Module state, so it
 * survives page navigations.
 */

type Flag = "palette" | "shortcuts";

const state: Record<Flag, boolean> = { palette: false, shortcuts: false };
const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function set(flag: Flag, next: boolean) {
  if (state[flag] === next) return;
  state[flag] = next;
  listeners.forEach((l) => l());
}

export const isCommandPaletteOpen = (): boolean => state.palette;
export const setCommandPaletteOpen = (next: boolean) => set("palette", next);
export const openCommandPalette = () => set("palette", true);
export const closeCommandPalette = () => set("palette", false);
export const toggleCommandPalette = () => set("palette", !state.palette);

export function useCommandPaletteOpen(): boolean {
  return React.useSyncExternalStore(subscribe, isCommandPaletteOpen, () => false);
}

export const isShortcutsOpen = (): boolean => state.shortcuts;
export const setShortcutsOpen = (next: boolean) => set("shortcuts", next);
/** Open the keyboard-shortcuts sheet (e.g. from an account menu item). Needs <CommandPalette/> mounted. */
export const openShortcuts = () => set("shortcuts", true);

export function useShortcutsOpen(): boolean {
  return React.useSyncExternalStore(subscribe, isShortcutsOpen, () => false);
}

// ── platform (⌘ on Apple devices, Ctrl elsewhere) ──

/** Call from event handlers / effects only (reads navigator). */
export function isApplePlatform(): boolean {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

const noopSubscribe = () => () => {};
/** For rendering key hints; false on the server and during hydration, so the first paint shows "Ctrl". */
export function useIsApple(): boolean {
  return React.useSyncExternalStore(noopSubscribe, isApplePlatform, () => false);
}
