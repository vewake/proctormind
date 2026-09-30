"use client";
import * as React from "react";
import Link from "next/link";
import { FileText, Lightbulb, Target, Trash2 } from "@/components/icons";
import { DIFFICULTY_LABELS, KIND_META, MODE_META } from "@/components/interview/meta";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { shortDay } from "@/lib/progress";
import type { SavedItemView } from "@/lib/saved";
import { LabelEditor, NoteField, patchSaved } from "./fields";

/** Result chip text: "Solved · 92", "Partly · 55", "Correct", "Skipped". */
function resultText(item: SavedItemView): string {
  const withScore = item.score != null && item.kind !== "mcq" && item.status !== "skipped";
  return withScore ? `${item.result.label} · ${item.score}` : item.result.label;
}

/** One saved question: what it was, how it went, the user's note + labels (editable in place) and next steps. */
export function SavedCard({
  item,
  suggestions,
  onNoteSaved,
  onLabelsChange,
  onRemove,
}: {
  item: SavedItemView;
  /** label suggestions (the user's own labels first) */
  suggestions: readonly string[];
  onNoteSaved: (saved: SavedItemView) => void;
  onLabelsChange: (item: SavedItemView, labels: string[]) => void;
  onRemove: (item: SavedItemView) => void;
}) {
  const kind = KIND_META[item.kind];
  const titleId = React.useId();
  const noteId = React.useId();
  const meta = [
    kind.label,
    DIFFICULTY_LABELS[item.difficulty],
    item.topicLabel,
    MODE_META[item.mode]?.short,
  ].filter(Boolean);

  const persistNote = React.useCallback(
    async (note: string, { keepalive }: { keepalive: boolean }) => {
      onNoteSaved(await patchSaved(item.id, { note }, keepalive));
    },
    [item.id, onNoteSaved],
  );

  return (
    <article
      id={`saved-${item.itemId}`}
      aria-labelledby={titleId}
      className="flex h-full scroll-mt-24 flex-col gap-3.5 rounded-2xl border border-line bg-surface p-4 shadow-soft transition-shadow duration-500 data-[flash=true]:shadow-[0_0_0_2px_var(--accent)] sm:p-5"
    >
      <header className="flex items-start gap-3">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-fg-muted ring-1 ring-line">
          <kind.icon className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="text-body-lg font-semibold tracking-[-0.01em] text-pretty break-words text-fg">
            {item.title}
          </h2>
          <p className="mt-0.5 text-caption text-fg-muted">
            {meta.join(" · ")}
            {" · "}
            <time dateTime={item.answeredAt}>{shortDay(item.answeredAt.slice(0, 10))}</time>
          </p>
        </div>
        <Badge tone={item.result.tone} className="mt-0.5 shrink-0 tabular-nums">
          {resultText(item)}
        </Badge>
      </header>

      <NoteField
        id={noteId}
        ariaLabel={`Your note on ${item.title}`}
        initial={item.note}
        onPersist={persistNote}
        placeholder="Add a note — the key idea, the trap, what to try next time"
      />

      <LabelEditor
        labels={item.labels}
        onChange={(labels) => onLabelsChange(item, labels)}
        suggestions={suggestions}
        context={item.title}
      />

      <footer className="mt-auto flex flex-wrap items-center gap-1 border-t border-line pt-3">
        {item.links.review && (
          <Button asChild variant="secondary" size="sm">
            <Link href={item.links.review}>
              <Lightbulb aria-hidden />
              Review
              <span className="sr-only">: {item.title}</span>
            </Link>
          </Button>
        )}
        <Button asChild variant="ghost" size="sm">
          <Link href={item.links.practiceSimilar}>
            <Target aria-hidden />
            Practice similar
            <span className="sr-only"> to {item.title}</span>
          </Link>
        </Button>
        <Button asChild variant="ghost" size="sm">
          <Link href={item.links.report}>
            <FileText aria-hidden />
            Report
            <span className="sr-only"> for {item.title}</span>
          </Link>
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => onRemove(item)}
          aria-label={`Remove ${item.title} from saved`}
          className="ml-auto hover:text-danger-fg"
        >
          <Trash2 aria-hidden />
        </Button>
      </footer>
    </article>
  );
}
