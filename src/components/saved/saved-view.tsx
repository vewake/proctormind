"use client";
import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { BookmarkSimple, FileText, NotebookPen, Search, Target, X } from "@/components/icons";
import { KIND_META } from "@/components/interview/meta";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ToggleChip } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-title";
import { api } from "@/lib/api";
import {
  SUGGESTED_LABELS,
  filterSaved,
  hasActiveFilters,
  normalizeLabels,
  savedFacets,
  type SaveItemResponse,
  type SavedFilters,
  type SavedItemView,
} from "@/lib/saved";
import { patchSaved } from "./fields";
import { SavedCard } from "./saved-card";
import { markOf, setMark } from "./store";

const FILTER_KEYS = ["kind", "topic", "label", "q"] as const;

function insertAt<T>(list: T[], item: T, index: number): T[] {
  const i = Math.max(0, Math.min(index, list.length));
  return [...list.slice(0, i), item, ...list.slice(i)];
}

/** The /saved page: filter chips + search over the user's saved questions, each card editable in place. */
export function SavedView({
  initial,
  initialFilters,
  latestReportId,
}: {
  /** every saved question, newest first (unfiltered) */
  initial: SavedItemView[];
  initialFilters: SavedFilters;
  /** most recent finished session (the empty state links to its report) */
  latestReportId: string | null;
}) {
  const [items, setItems] = React.useState(initial);
  const [filters, setFilters] = React.useState<SavedFilters>(initialFilters);
  const statusRef = React.useRef<HTMLParagraphElement>(null);
  const visible = React.useMemo(() => filterSaved(items, filters), [items, filters]);
  const facets = React.useMemo(() => savedFacets(items), [items]);
  const suggestions = React.useMemo(
    () => normalizeLabels([...facets.labels.map((l) => l.label), ...SUGGESTED_LABELS]),
    [facets.labels],
  );
  const active = hasActiveFilters(filters);

  // bookmark buttons elsewhere in this tab read the same cache
  React.useEffect(() => {
    for (const it of initial) setMark(it.itemId, markOf(it));
  }, [initial]);

  // shareable / reload-safe filters in the address bar
  React.useEffect(() => {
    const url = new URL(window.location.href);
    for (const k of FILTER_KEYS) {
      const v = filters[k]?.trim();
      if (v) url.searchParams.set(k, v);
      else url.searchParams.delete(k);
    }
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [filters]);

  // arriving from "Edit" on a report / review note: bring that card into view with its note focused
  React.useEffect(() => {
    const hash = decodeURIComponent(window.location.hash.slice(1));
    if (!hash.startsWith("saved-")) return;
    const el = document.getElementById(hash);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.querySelector("textarea")?.focus({ preventScroll: true });
    el.dataset.flash = "true";
    const t = setTimeout(() => delete el.dataset.flash, 1800);
    return () => clearTimeout(t);
  }, []);

  const set = (patch: SavedFilters) => setFilters((f) => ({ ...f, ...patch }));

  const onNoteSaved = React.useCallback((saved: SavedItemView) => {
    setItems((list) => list.map((it) => (it.id === saved.id ? { ...it, note: saved.note, updatedAt: saved.updatedAt } : it)));
    setMark(saved.itemId, markOf(saved));
  }, []);

  const onLabelsChange = async (item: SavedItemView, labels: string[]) => {
    const apply = (next: string[]) => {
      setItems((list) => list.map((it) => (it.id === item.id ? { ...it, labels: next } : it)));
      setMark(item.itemId, { id: item.id, note: item.note, labels: next });
    };
    apply(labels);
    try {
      const saved = await patchSaved(item.id, { labels });
      apply(saved.labels);
    } catch (err) {
      apply(item.labels);
      toast.error(err instanceof Error ? err.message : "Couldn't update the labels.");
    }
  };

  const restore = async (item: SavedItemView, index: number, deleting: Promise<boolean>) => {
    if (!(await deleting)) return; // the delete failed, so it's still there
    try {
      const res = await api<SaveItemResponse>("/api/saved", {
        method: "POST",
        body: { itemId: item.itemId, interviewId: item.interviewId, note: item.note, labels: item.labels },
      });
      setItems((list) => (list.some((it) => it.itemId === item.itemId) ? list : insertAt(list, res.saved, index)));
      setMark(item.itemId, markOf(res.saved));
      toast.success("Back in your saved questions");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't put it back. Please save it again from the report.");
    }
  };

  const remove = (item: SavedItemView) => {
    const index = items.findIndex((it) => it.id === item.id);
    setItems((list) => list.filter((it) => it.id !== item.id));
    setMark(item.itemId, null);
    statusRef.current?.focus();
    const deleting = api(`/api/saved/${encodeURIComponent(item.id)}`, { method: "DELETE" }).then(
      () => true,
      (err: unknown) => {
        setItems((list) => (list.some((it) => it.id === item.id) ? list : insertAt(list, item, index)));
        setMark(item.itemId, markOf(item));
        toast.error(err instanceof Error ? err.message : "Couldn't remove it. Please try again.");
        return false;
      },
    );
    toast("Removed from saved", {
      description: item.title,
      action: { label: "Undo", onClick: () => void restore(item, index, deleting) },
    });
  };

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Your library"
        title="Saved questions"
        description="Questions you bookmarked, with your own notes. Worth another look before the real thing."
      />

      {items.length === 0 ? (
        <EmptyState latestReportId={latestReportId} />
      ) : (
        <>
          <section aria-label="Filter saved questions" className="flex flex-col gap-3">
            <div className="relative w-full max-w-md">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
              <Input
                type="search"
                value={filters.q ?? ""}
                onChange={(e) => set({ q: e.target.value })}
                placeholder="Search titles, notes and labels"
                aria-label="Search saved questions"
                maxLength={100}
                className="pl-10"
              />
            </div>

            {(facets.kinds.length > 1 || filters.kind) && (
              <FilterRow label="Type">
                {facets.kinds.map(({ kind, count }) => {
                  const Icon = KIND_META[kind].icon;
                  return (
                    <ToggleChip
                      key={kind}
                      size="sm"
                      pressed={filters.kind === kind}
                      onPressedChange={(p) => set({ kind: p ? kind : null })}
                      icon={<Icon aria-hidden />}
                    >
                      {KIND_META[kind].label} <Count n={count} />
                    </ToggleChip>
                  );
                })}
              </FilterRow>
            )}

            {(facets.topics.length > 1 || filters.topic) && (
              <FilterRow label="Topic">
                {facets.topics.map((t) => (
                  <ToggleChip
                    key={t.id}
                    size="sm"
                    pressed={filters.topic === t.id}
                    onPressedChange={(p) => set({ topic: p ? t.id : null })}
                  >
                    {t.label} <Count n={t.count} />
                  </ToggleChip>
                ))}
              </FilterRow>
            )}

            {(facets.labels.length > 0 || filters.label) && (
              <FilterRow label="Label">
                {facets.labels.map((l) => (
                  <ToggleChip
                    key={l.label.toLowerCase()}
                    size="sm"
                    pressed={filters.label?.toLowerCase() === l.label.toLowerCase()}
                    onPressedChange={(p) => set({ label: p ? l.label : null })}
                  >
                    {l.label} <Count n={l.count} />
                  </ToggleChip>
                ))}
              </FilterRow>
            )}
          </section>

          <div className="-mt-3 flex min-h-8 items-center justify-between gap-3">
            <p ref={statusRef} tabIndex={-1} role="status" className="text-small text-fg-muted tabular-nums outline-none">
              {active
                ? `${visible.length} of ${items.length} ${items.length === 1 ? "question matches" : "questions match"}`
                : `${items.length} saved ${items.length === 1 ? "question" : "questions"}`}
            </p>
            {active && (
              <Button variant="ghost" size="sm" onClick={() => setFilters({})}>
                <X aria-hidden />
                Clear filters
              </Button>
            )}
          </div>

          {visible.length > 0 ? (
            <ul className="-mt-4 grid items-stretch gap-4 lg:grid-cols-2">
              {visible.map((it) => (
                <li key={it.id} className="min-w-0">
                  <SavedCard
                    item={it}
                    suggestions={suggestions}
                    onNoteSaved={onNoteSaved}
                    onLabelsChange={(item, labels) => void onLabelsChange(item, labels)}
                    onRemove={remove}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <Card className="-mt-4 flex flex-col items-center px-6 py-12 text-center">
              <p className="text-body-lg font-semibold text-fg">Nothing matches those filters</p>
              <p className="mt-1 max-w-sm text-body text-pretty text-fg-muted">
                Try a different word, or clear the filters to see everything you&rsquo;ve saved.
              </p>
              <Button variant="secondary" size="sm" className="mt-4" onClick={() => setFilters({})}>
                Clear filters
              </Button>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function Count({ n }: { n: number }) {
  return <span className="text-fg-subtle tabular-nums">{n}</span>;
}

function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
  const id = React.useId();
  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-3">
      <span id={id} className="shrink-0 text-caption font-medium text-fg-muted sm:w-12 sm:pt-1.5">
        {label}
      </span>
      <div role="group" aria-labelledby={id} className="flex min-w-0 flex-wrap gap-1.5">
        {children}
      </div>
    </div>
  );
}

const STEPS = [
  { icon: FileText, title: "Open a report", body: "Any finished session — practice or a mock interview." },
  { icon: BookmarkSimple, title: "Tap the bookmark", body: "It's next to each question, and on the “Learn from this” page." },
  { icon: NotebookPen, title: "Add a note", body: "The key idea, the trap, what to try next time. Add a label like “tricky”." },
];

function EmptyState({ latestReportId }: { latestReportId: string | null }) {
  return (
    <Card className="flex flex-col items-center px-5 py-12 text-center sm:px-10 sm:py-14">
      <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
        <BookmarkSimple className="size-6" aria-hidden />
      </span>
      <h2 className="mt-4 text-title-sm font-semibold tracking-[-0.02em] text-fg">Nothing saved yet</h2>
      <p className="mt-1 max-w-md text-body text-pretty text-fg-muted">
        Save the questions worth coming back to — the ones that tripped you up, or a pattern you want to remember.
        They&rsquo;ll wait here with your notes.
      </p>

      <ol className="mt-8 grid w-full max-w-2xl gap-3 text-left sm:grid-cols-3">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-3 rounded-2xl bg-surface-2/60 p-4 ring-1 ring-line sm:flex-col sm:gap-2">
            <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-surface text-fg-muted ring-1 ring-line">
              <s.icon className="size-4" aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block text-small font-semibold text-fg">
                <span className="sr-only">Step {i + 1}: </span>
                {s.title}
              </span>
              <span className="mt-0.5 block text-small text-pretty text-fg-muted">{s.body}</span>
            </span>
          </li>
        ))}
      </ol>

      <div className="mt-8 flex flex-wrap justify-center gap-2">
        {latestReportId ? (
          <>
            <Button asChild>
              <Link href={`/report/${encodeURIComponent(latestReportId)}`}>
                <FileText aria-hidden />
                Open your latest report
              </Link>
            </Button>
            <Button asChild variant="secondary">
              <Link href="/dashboard">All sessions</Link>
            </Button>
          </>
        ) : (
          <Button asChild>
            <Link href="/interview/new?mode=practice">
              <Target aria-hidden />
              Start a practice session
            </Link>
          </Button>
        )}
      </div>
    </Card>
  );
}
