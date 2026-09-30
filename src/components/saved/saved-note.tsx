"use client";
import Link from "next/link";
import { NotebookPen } from "@/components/icons";
import { cn } from "@/lib/utils";
import { useSavedMark } from "./store";

/**
 * Read-only "Your note" for a question on the report / review pages. Renders nothing unless the question is
 * saved with a note or labels. Stays in sync with the bookmark button's panel on the same page.
 */
export function SavedNote({ itemId, className }: { itemId: string; className?: string }) {
  const mark = useSavedMark(itemId);
  const note = mark?.note.trim() ?? "";
  if (!mark || (!note && mark.labels.length === 0)) return null;
  return (
    <aside aria-label="Your note" className={cn("rounded-xl bg-surface-2/60 p-4 ring-1 ring-line", className)}>
      <div className="flex items-center justify-between gap-3">
        <p className="inline-flex items-center gap-1.5 text-caption font-medium text-fg-muted">
          <NotebookPen className="size-3.5" aria-hidden />
          Your note
        </p>
        <Link
          href={`/saved#saved-${encodeURIComponent(itemId)}`}
          className="rounded-md text-caption font-medium text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Edit<span className="sr-only"> your note</span>
        </Link>
      </div>
      {note && <p className="mt-1.5 text-body whitespace-pre-wrap text-pretty text-fg">{note}</p>}
      {mark.labels.length > 0 && (
        <ul className="mt-2.5 flex flex-wrap gap-1" aria-label="Labels">
          {mark.labels.map((l) => (
            <li key={l} className="rounded-full bg-accent-soft px-2 py-0.5 text-caption font-medium text-fg">
              {l}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
