"use client";
import * as React from "react";

/**
 * The ONE place that reads and changes the colour theme (the `.dark` class on <html>, remembered in
 * localStorage under `pm-theme` — the same key the pre-paint script in src/lib/theme.ts reads).
 * ThemeToggle, the app header's account menu and the interview top bar all go through here.
 */

const STORAGE_KEY = "pm-theme";

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

const getSnapshot = () => document.documentElement.classList.contains("dark");
const getServerSnapshot = () => false;

/** Live view of the `.dark` class on <html>, in sync with every toggle on the page. */
export function useIsDark(): boolean {
  return React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** Switch to a theme and remember the choice. */
export function setTheme(theme: "light" | "dark") {
  document.documentElement.classList.toggle("dark", theme === "dark");
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {}
}

/** Flip between light and dark and remember the choice. */
export function toggleTheme() {
  setTheme(document.documentElement.classList.contains("dark") ? "light" : "dark");
}

/** `{ dark, toggle, setTheme }` for components that show and change the theme. */
export function useTheme() {
  const dark = useIsDark();
  return { dark, toggle: toggleTheme, setTheme } as const;
}
