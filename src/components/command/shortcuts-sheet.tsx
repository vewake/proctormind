"use client";
import * as React from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/misc";
import { setShortcutsOpen, useIsApple, useShortcutsOpen } from "./store";

/** "mod" renders as ⌘ on Apple devices and Ctrl elsewhere. */
type Key = string;

interface Shortcut {
  keys: Key[][];
  label: string;
  note?: string;
}

interface Section {
  title: string;
  items: Shortcut[];
}

/** Read-only reference. Room shortcuts mirror src/components/interview/** (interview-room, coding, mcq, conceptual). */
const SECTIONS: Section[] = [
  {
    title: "Anywhere in the app",
    items: [
      { keys: [["mod", "K"]], label: "Open the command menu" },
      { keys: [["/"]], label: "Open the command menu", note: "When you’re not typing" },
      { keys: [["?"]], label: "Show keyboard shortcuts", note: "When you’re not typing" },
      { keys: [["Esc"]], label: "Close a menu or dialog" },
    ],
  },
  {
    title: "In the command menu",
    items: [
      { keys: [["↑"], ["↓"]], label: "Move between results" },
      { keys: [["↵"]], label: "Run the highlighted result" },
      { keys: [["mod", "↵"]], label: "Open a page in a new tab" },
      { keys: [["Esc"]], label: "Close the menu", note: "In a sub-list, goes back first" },
      { keys: [["⌫"]], label: "Back to all commands", note: "From a sub-list, with the search empty" },
    ],
  },
  {
    title: "During a session",
    items: [{ keys: [["M"]], label: "Mute or unmute your microphone", note: "When you’re not typing" }],
  },
  {
    title: "Coding questions",
    items: [
      { keys: [["mod", "'"]], label: "Run your code" },
      { keys: [["mod", "↵"]], label: "Submit your solution" },
      { keys: [["mod", "↵"]], label: "Run with your own input", note: "In the custom input box" },
    ],
  },
  {
    title: "Multiple choice",
    items: [
      { keys: [["1"], ["–"], ["9"]], label: "Pick an option by number" },
      { keys: [["A"], ["–"], ["F"]], label: "Pick an option by letter" },
      { keys: [["↑"], ["↓"]], label: "Move between options", note: "Once an option has focus" },
      { keys: [["↵"]], label: "Submit your answer" },
    ],
  },
  {
    title: "Written answers",
    items: [{ keys: [["mod", "↵"]], label: "Submit what you wrote" }],
  },
];

function Keys({ combos, apple }: { combos: Key[][]; apple: boolean }) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      {combos.map((combo, i) =>
        combo.length === 1 && combo[0] === "–" ? (
          <span key={i} className="text-caption text-fg-subtle" aria-hidden>
            –
          </span>
        ) : (
          <span key={i} className="flex items-center gap-0.5">
            {combo.map((k) => (
              <Kbd key={k} className="min-w-6 px-1.5">
                {k === "mod" ? (apple ? "⌘" : "Ctrl") : k}
              </Kbd>
            ))}
          </span>
        ),
      )}
    </span>
  );
}

/** The keyboard-shortcuts reference. Opened from the command menu, "?" or openShortcuts() (see ./store). */
export function ShortcutsSheet() {
  const open = useShortcutsOpen();
  const apple = useIsApple();
  const id = React.useId();
  return (
    <Dialog open={open} onOpenChange={setShortcutsOpen}>
      <DialogContent title="Keyboard shortcuts" description="Get around faster without leaving the keyboard." className="max-w-xl">
        <div className="-mx-6 -mb-6 max-h-[min(62dvh,540px)] overflow-y-auto overscroll-contain border-t border-line px-6 pt-5 pb-6">
          <div className="flex flex-col gap-6">
            {SECTIONS.map((s, si) => (
              <section key={s.title} aria-labelledby={`${id}-${si}`}>
                <h3 id={`${id}-${si}`} className="text-caption font-medium text-fg-subtle">
                  {s.title}
                </h3>
                <dl className="mt-2 divide-y divide-line rounded-2xl border border-line">
                  {s.items.map((it, i) => (
                    <div key={i} className="flex min-h-11 items-center justify-between gap-4 px-4 py-2">
                      <dt className="min-w-0 text-body text-fg">
                        {it.label}
                        {it.note && <span className="block text-caption text-fg-subtle">{it.note}</span>}
                      </dt>
                      <dd>
                        <Keys combos={it.keys} apple={apple} />
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
