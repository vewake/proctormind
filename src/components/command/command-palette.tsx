"use client";
import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Dialog as D } from "radix-ui";
import { toast } from "sonner";
import { ArrowLeft, CornerDownLeft, Keyboard, Search, X } from "@/components/icons";
import { Kbd } from "@/components/ui/misc";
import { toggleTheme, useIsDark } from "@/components/ui/use-theme";
import { ApiError, api } from "@/lib/api";
import {
  COMMAND_PAGES,
  buildCommands,
  buildRoleCommands,
  searchCommands,
  type Command,
  type CommandPageId,
  type Range,
  type ResultItem,
} from "@/lib/commands";
import { rolePreset } from "@/lib/roles";
import type { InterviewSummary, ProfileView, RoleId } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ShortcutsSheet } from "./shortcuts-sheet";
import {
  closeCommandPalette,
  isApplePlatform,
  isCommandPaletteOpen,
  isShortcutsOpen,
  openCommandPalette,
  setCommandPaletteOpen,
  setShortcutsOpen,
  toggleCommandPalette,
  useCommandPaletteOpen,
} from "./store";

/**
 * ⌘K / Ctrl+K command palette (also "/" when you're not typing; "?" opens the shortcuts sheet).
 * Mount once in the signed-in frame (`<CommandPalette user={user} />`). Renders nothing until opened; the command
 * list, matching and grouping live in src/lib/commands.ts. Recent sessions and the profile role are fetched
 * each time it opens (the last copy shows meanwhile).
 */

// ───────────────────────────── hotkeys ─────────────────────────────

/** Text fields, selects, rich text and code editors: "/" and "?" are typed there, not intercepted. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || inCodeEditor(target)) return true;
  const tag = target.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (target as HTMLInputElement).type;
    return !["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"].includes(type);
  }
  return target.getAttribute("role") === "textbox";
}

/** Code editors and rich text own ⌘K themselves (Monaco chords, "insert link"). */
function inCodeEditor(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || Boolean(target.closest(".monaco-editor, .cm-editor, [data-command-palette-ignore]")))
  );
}

/** Another modal dialog is up (popovers also say role="dialog" but live in a popper wrapper). */
function otherDialogOpen(): boolean {
  const open = document.querySelectorAll('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]');
  for (const el of open) {
    if (!el.closest("[data-radix-popper-content-wrapper]") && !el.hasAttribute("data-command-palette")) return true;
  }
  return false;
}

function useHotkeys() {
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat) return;
      // non-Latin layouts: fall back to the physical key (but not on Dvorak & co., where e.key is a letter)
      const isK = e.key.toLowerCase() === "k" || (!/^[a-z]$/i.test(e.key) && e.code === "KeyK");
      if (isK && (isApplePlatform() ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey) {
        if (inCodeEditor(e.target)) return;
        if (!isCommandPaletteOpen() && (isShortcutsOpen() || otherDialogOpen())) return;
        e.preventDefault();
        toggleCommandPalette();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || (e.key !== "/" && e.key !== "?")) return;
      if (isCommandPaletteOpen() || isShortcutsOpen() || isTypingTarget(e.target) || otherDialogOpen()) return;
      e.preventDefault();
      if (e.key === "/") openCommandPalette();
      else setShortcutsOpen(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

// ───────────────────────────── data ─────────────────────────────

interface PaletteData {
  /** whose data this is (the signed-in email), so another account in the same tab never sees it */
  owner: string | null;
  /** newest first; null until the first load */
  recent: InterviewSummary[] | null;
  roleId: RoleId | null;
  /** when `recent` was loaded (for "2 days ago") */
  now: number;
}

const EMPTY: PaletteData = { owner: null, recent: null, roleId: null, now: 0 };

/** Last load, shown instantly on the next open while a fresh copy loads. */
let cache: PaletteData = EMPTY;

function usePaletteData(owner: string | null): PaletteData {
  const [data, setData] = React.useState<PaletteData>(() => (cache.owner === owner ? cache : { ...EMPTY, owner }));
  React.useEffect(() => {
    let alive = true;
    void Promise.allSettled([
      api<{ interviews: InterviewSummary[] }>("/api/interviews"),
      api<{ profile: ProfileView }>("/api/profile"),
    ]).then(([sessions, profile]) => {
      const prev = cache.owner === owner ? cache : { ...EMPTY, owner };
      cache = {
        owner,
        recent: sessions.status === "fulfilled" ? sessions.value.interviews.slice(0, 5) : (prev.recent ?? []),
        roleId: profile.status === "fulfilled" ? profile.value.profile.roleId : prev.roleId,
        now: Date.now(),
      };
      if (alive) setData(cache);
    });
    return () => {
      alive = false;
    };
  }, [owner]);
  return data;
}

// ───────────────────────────── actions ─────────────────────────────

function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.status >= 500 ? "Something went wrong on our side. Please try again." : err.message;
  return "Check your connection and try again.";
}

type RunOptions = { newTab?: boolean };

/** Palette → shortcuts sheet, once the palette has let go of focus (two dialogs would fight over it). */
function showShortcuts() {
  closeCommandPalette();
  requestAnimationFrame(() => setShortcutsOpen(true));
}

function useRunner() {
  const router = useRouter();
  return React.useCallback(
    (command: Command, opts: RunOptions = {}) => {
      const { action } = command;
      switch (action.type) {
        case "navigate":
          closeCommandPalette();
          if (opts.newTab) window.open(action.href, "_blank", "noopener,noreferrer");
          else router.push(action.href);
          return;
        case "page":
          return; // handled inside the palette (it swaps the list)
        case "toggle-theme":
          toggleTheme();
          closeCommandPalette();
          return;
        case "shortcuts":
          showShortcuts();
          return;
        case "switch-role": {
          closeCommandPalette();
          const preset = rolePreset(action.roleId);
          if (cache.roleId === preset.id) {
            toast(`You’re already practicing as ${preset.label}`);
            return;
          }
          const id = toast.loading(`Switching to ${preset.label}…`);
          void api<{ profile: ProfileView }>("/api/profile", {
            method: "PUT",
            body: { roleId: preset.id, targetRole: preset.label },
          })
            .then(({ profile }) => {
              cache = { ...cache, roleId: profile.roleId };
              toast.success(`Practicing as ${profile.targetRole}`, {
                id,
                description: "Saved as your default. Questions and topics now fit this role.",
              });
              router.refresh();
            })
            .catch((err: unknown) => toast.error("Couldn’t switch your role", { id, description: errorText(err) }));
          return;
        }
        case "sign-out":
          closeCommandPalette();
          void api("/api/auth/logout", { method: "POST" })
            .then(() => {
              cache = EMPTY;
              router.replace("/");
              router.refresh();
            })
            .catch(() => toast.error("Couldn’t sign you out. Please try again."));
          return;
      }
    },
    [router],
  );
}

// ───────────────────────────── palette ─────────────────────────────

export function CommandPalette({ user }: { user?: { email: string; isAdmin?: boolean } | null }) {
  const open = useCommandPaletteOpen();
  const pathname = usePathname();
  const reduce = useReducedMotion();
  const run = useRunner();
  useHotkeys();

  // a navigation that didn't come from the palette (back button, a link) closes it
  React.useEffect(() => {
    closeCommandPalette();
  }, [pathname]);

  const fade = { duration: reduce ? 0.1 : 0.14, ease: [0.2, 0.7, 0.2, 1] as const };
  return (
    <>
      <D.Root open={open} onOpenChange={setCommandPaletteOpen}>
        <AnimatePresence>
          {open && (
            <D.Portal forceMount>
              <D.Overlay forceMount asChild>
                <motion.div
                  className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px]"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={fade}
                />
              </D.Overlay>
              <PaletteDialog
                pathname={pathname}
                owner={user?.email ?? null}
                admin={Boolean(user?.isAdmin)}
                run={run}
                reduce={Boolean(reduce)}
              />
            </D.Portal>
          )}
        </AnimatePresence>
      </D.Root>
      <ShortcutsSheet />
    </>
  );
}

function PaletteDialog({
  pathname,
  owner,
  admin,
  run,
  reduce,
}: {
  pathname: string;
  owner: string | null;
  admin: boolean;
  run: (command: Command, opts?: RunOptions) => void;
  reduce: boolean;
}) {
  const baseId = React.useId();
  const listId = `${baseId}-list`;
  const optionId = (c: Command) => `${baseId}-${c.id}`;
  const dark = useIsDark();
  const { recent, roleId, now } = usePaletteData(owner);
  const [page, setPage] = React.useState<CommandPageId | null>(null);
  const [query, setQuery] = React.useState("");
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const scrollToActive = React.useRef(false);
  const lastPointer = React.useRef<{ x: number; y: number } | null>(null);

  const commands = React.useMemo(
    () => (page === "roles" ? buildRoleCommands(roleId) : buildCommands({ roleId, dark, recent, now, pathname, admin })),
    [page, roleId, dark, recent, now, pathname, admin],
  );
  const sections = React.useMemo(() => searchCommands(query, commands), [query, commands]);
  const flat = React.useMemo(() => sections.flatMap((s) => s.items), [sections]);
  const found = flat.findIndex((it) => it.command.id === activeId);
  const active: ResultItem | undefined = flat[Math.max(0, found)];
  const activeIndex = active ? flat.indexOf(active) : -1;
  const searching = query.trim() !== "";
  const loadingRecent = !page && !searching && recent === null;

  React.useEffect(() => {
    if (!scrollToActive.current || !active) return;
    scrollToActive.current = false;
    document.getElementById(optionId(active.command))?.scrollIntoView({ block: "nearest" });
  });

  const resetTo = (q: string) => {
    setQuery(q);
    setActiveId(null);
    listRef.current?.scrollTo({ top: 0 });
  };

  const openPage = (next: CommandPageId | null) => {
    setPage(next);
    resetTo("");
    inputRef.current?.focus();
  };

  const choose = (item: ResultItem | undefined, opts: RunOptions = {}) => {
    if (!item) return;
    const { action } = item.command;
    if (action.type === "page") openPage(action.page);
    else run(item.command, opts);
  };

  const move = (delta: number) => {
    if (!flat.length) return;
    // wrap at the ends; page jumps stop there instead
    const next =
      Math.abs(delta) === 1
        ? (activeIndex + delta + flat.length) % flat.length
        : Math.min(flat.length - 1, Math.max(0, activeIndex + delta));
    scrollToActive.current = true;
    setActiveId(flat[next].command.id);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "PageDown" || e.key === "PageUp") {
      e.preventDefault();
      move(e.key === "PageDown" ? 5 : -5);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(active, { newTab: e.metaKey || e.ctrlKey });
    } else if (e.key === "Backspace" && page && query === "") {
      e.preventDefault();
      openPage(null);
    }
  };

  const pageMeta = page ? COMMAND_PAGES[page] : null;
  const resultCount = flat.length;
  const enterVerb = !active || active.command.action.type === "navigate" || active.command.action.type === "page" ? "Open" : "Run";
  const firstOfGroup = new Set(sections.map((s) => s.items[0]?.command.id));

  return (
    <D.Content
      forceMount
      asChild
      data-command-palette=""
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        inputRef.current?.focus();
      }}
      onEscapeKeyDown={(e) => {
        // Esc in a sub-list goes back first
        if (page) {
          e.preventDefault();
          openPage(null);
        }
      }}
    >
      <motion.div
        className={cn(
          "fixed inset-x-2 top-2 z-50 flex max-h-[calc(100dvh-1rem)] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-float outline-none",
          "sm:inset-x-auto sm:top-[12vh] sm:left-1/2 sm:max-h-[76vh] sm:w-[calc(100vw-2rem)] sm:max-w-[640px] sm:-translate-x-1/2",
        )}
        initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: -8 }}
        animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
        exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: -4 }}
        transition={{ duration: reduce ? 0.1 : 0.16, ease: [0.2, 0.7, 0.2, 1] }}
      >
        <D.Title className="sr-only">Command menu</D.Title>
        <D.Description className="sr-only">
          Search pages, practice topics and actions. Use the up and down arrows to move and Enter to choose.
        </D.Description>
        {/* search row */}
        <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 sm:px-4">
          {pageMeta ? (
            <button
              type="button"
              onClick={() => openPage(null)}
              aria-label="Back to all commands"
              className="-ml-1 inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
            >
              <ArrowLeft className="size-4" />
            </button>
          ) : (
            <Search className="size-[18px] shrink-0 text-fg-subtle" aria-hidden />
          )}
          {pageMeta && (
            <span className="shrink-0 rounded-md bg-surface-2 px-2 py-0.5 text-caption font-medium text-fg-muted">
              {pageMeta.title}
            </span>
          )}
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => resetTo(e.target.value)}
            onKeyDown={onKeyDown}
            type="text"
            role="combobox"
            aria-label={pageMeta ? pageMeta.title : "Search commands"}
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active ? optionId(active.command) : undefined}
            placeholder={pageMeta ? pageMeta.placeholder : "Search pages, topics and actions…"}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="go"
            maxLength={120}
            className="h-14 min-w-0 flex-1 bg-transparent text-body-lg text-fg outline-none placeholder:text-fg-subtle"
          />
          <Kbd className="hidden shrink-0 px-1.5 sm:inline-flex" aria-hidden>
            Esc
          </Kbd>
          <D.Close
            className="-mr-1 inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-fg-subtle transition-colors hover:bg-surface-2 hover:text-fg sm:hidden"
            aria-label="Close"
          >
            <X className="size-4" />
          </D.Close>
        </div>

        {/* results */}
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={pageMeta ? pageMeta.title : "Commands"}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5 sm:max-h-[min(440px,60vh)]"
        >
          {sections.map((section, si) => {
            const headId = `${baseId}-g-${section.group}`;
            return (
              <React.Fragment key={section.group}>
                {/* resting view: Recent slots in after Start while it loads */}
                {loadingRecent && si > 0 && sections[si - 1].group === "start" && <RecentSkeleton />}
                <div role="group" aria-labelledby={headId} className={cn(si > 0 && "mt-1")}>
                  <div id={headId} role="presentation" className="px-2.5 pt-2 pb-1.5 text-caption font-medium text-fg-subtle">
                    {section.label}
                  </div>
                  {section.items.map((item) => (
                    <Option
                      key={item.command.id}
                      id={optionId(item.command)}
                      item={item}
                      active={item === active}
                      first={firstOfGroup.has(item.command.id)}
                      onHover={(x, y) => {
                        const last = lastPointer.current;
                        // content scrolling under a still pointer also fires pointer events: ignore those
                        if (last && last.x === x && last.y === y) return;
                        lastPointer.current = { x, y };
                        if (item !== active) setActiveId(item.command.id);
                      }}
                      onChoose={(newTab) => choose(item, { newTab })}
                    />
                  ))}
                </div>
              </React.Fragment>
            );
          })}
          {loadingRecent && sections.length > 0 && sections[sections.length - 1].group === "start" && <RecentSkeleton />}
          {resultCount === 0 && <EmptyState query={query} rolePage={page === "roles"} />}
        </div>

        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {searching ? (resultCount === 0 ? "No results" : `${resultCount} ${resultCount === 1 ? "result" : "results"}`) : ""}
        </p>

        {/* key hints (keyboard devices) */}
        <div className="hidden shrink-0 items-center gap-4 border-t border-line bg-surface-2/50 px-4 py-2 text-caption text-fg-subtle sm:flex">
          <span className="flex items-center gap-1.5">
            <span className="flex gap-0.5" aria-hidden>
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
            </span>
            Move
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd aria-hidden>↵</Kbd>
            {enterVerb}
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd className="px-1.5" aria-hidden>
              Esc
            </Kbd>
            {page ? "Back" : "Close"}
          </span>
          <button
            type="button"
            onClick={showShortcuts}
            className="-mr-1 ml-auto flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 transition-colors hover:bg-surface-2 hover:text-fg"
          >
            <Keyboard className="size-3.5" aria-hidden />
            Keyboard shortcuts
          </button>
        </div>
      </motion.div>
    </D.Content>
  );
}

// ───────────────────────────── pieces ─────────────────────────────

const BADGE_TONES: Record<NonNullable<Command["badgeTone"]>, string> = {
  neutral: "bg-surface-2 text-fg-muted ring-1 ring-line ring-inset",
  accent: "bg-accent-soft text-accent",
  success: "bg-success-soft text-success-fg",
};

function Option({
  id,
  item,
  active,
  first,
  onHover,
  onChoose,
}: {
  id: string;
  item: ResultItem;
  active: boolean;
  first: boolean;
  onHover: (x: number, y: number) => void;
  onChoose: (newTab: boolean) => void;
}) {
  const c = item.command;
  const Icon = c.icon;
  return (
    <div
      id={id}
      role="option"
      aria-selected={active}
      data-active={active || undefined}
      onPointerMove={(e) => onHover(e.clientX, e.clientY)}
      // keep focus (and the caret) in the search box
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => onChoose(e.metaKey || e.ctrlKey)}
      className={cn(
        "group/option flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2.5 py-1.5 select-none",
        "data-active:bg-surface-2",
        // keep the group heading visible when moving up onto its first row
        first ? "scroll-mt-9" : "scroll-mt-1.5",
        "scroll-mb-1.5",
      )}
    >
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-lg",
          c.tile ?? "bg-surface text-fg-muted ring-1 ring-line ring-inset",
        )}
        aria-hidden
      >
        <Icon className="size-4" weight={active ? "fill" : "regular"} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-baseline sm:gap-2">
        <span className="truncate text-body text-fg">
          <Highlight text={c.label} ranges={item.ranges} />
        </span>
        {c.hint && <span className="truncate text-caption text-fg-subtle">{c.hint}</span>}
      </span>
      {c.badge && (
        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-micro font-medium whitespace-nowrap",
            BADGE_TONES[c.badgeTone ?? "neutral"],
          )}
        >
          {c.badge}
        </span>
      )}
      <CornerDownLeft
        className="hidden size-4 shrink-0 text-fg-subtle opacity-0 transition-opacity group-data-active/option:opacity-100 sm:block"
        aria-hidden
      />
    </div>
  );
}

/** The label with matched characters emphasised. */
function Highlight({ text, ranges }: { text: string; ranges: Range[] }) {
  if (ranges.length === 0) return <>{text}</>;
  const parts: React.ReactNode[] = [];
  let at = 0;
  ranges.forEach(([a, b], i) => {
    if (a > at) parts.push(<React.Fragment key={`t${i}`}>{text.slice(at, a)}</React.Fragment>);
    parts.push(
      <mark key={`m${i}`} className="bg-transparent font-semibold text-accent">
        {text.slice(a, b)}
      </mark>,
    );
    at = b;
  });
  if (at < text.length) parts.push(<React.Fragment key="end">{text.slice(at)}</React.Fragment>);
  return <>{parts}</>;
}

function RecentSkeleton() {
  return (
    <div role="presentation" aria-hidden className="mt-1">
      <div className="px-2.5 pt-2 pb-1.5 text-caption font-medium text-fg-subtle">Recent</div>
      {[0, 1].map((i) => (
        <div key={i} className="flex min-h-11 items-center gap-3 px-2.5 py-1.5">
          <span className="skeleton size-8 shrink-0 rounded-lg" />
          <span className={cn("skeleton h-3.5 rounded-md", i ? "w-32" : "w-44")} />
        </div>
      ))}
    </div>
  );
}

function EmptyState({ query, rolePage }: { query: string; rolePage: boolean }) {
  const q = query.trim();
  return (
    <div role="presentation" className="flex flex-col items-center px-6 py-12 text-center">
      <span className="flex size-10 items-center justify-center rounded-2xl bg-surface-2 text-fg-subtle" aria-hidden>
        <Search className="size-5" />
      </span>
      <p className="mt-3 text-body font-medium text-balance text-fg">
        {q ? `No results for “${q.length > 40 ? `${q.slice(0, 40)}…` : q}”` : "Nothing here yet"}
      </p>
      <p className="mt-1 max-w-xs text-small text-pretty text-fg-muted">
        {rolePage
          ? "Try a role like “ML” or “frontend”. For anything else, set your role on your profile."
          : "Try a page, a practice topic like “graphs hard”, or an action like “dark”."}
      </p>
    </div>
  );
}
