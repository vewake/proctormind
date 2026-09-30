"use client";
import * as React from "react";
import { Plus, TagIcon, X } from "@/components/icons";
import { api } from "@/lib/api";
import { SAVED_LABELS_MAX, SAVED_LABEL_MAX_LEN, SAVED_NOTE_MAX, normalizeLabels, type SavedItemView } from "@/lib/saved";
import { cn } from "@/lib/utils";
import { AutosaveStatus, useAutosave } from "./autosave";

/** PATCH one saved question (note and / or labels). */
export async function patchSaved(
  id: string,
  body: { note?: string; labels?: string[] },
  keepalive = false,
): Promise<SavedItemView> {
  const res = await api<{ saved: SavedItemView }>(`/api/saved/${encodeURIComponent(id)}`, { method: "PATCH", body, keepalive });
  return res.saved;
}

/**
 * The user's note on a saved question: a quiet textarea that autosaves (see autosave.tsx). `onPersist` does
 * the actual write; the field keeps its own text, so a slow response never overwrites what's being typed.
 */
export function NoteField({
  id,
  initial,
  onPersist,
  label,
  ariaLabel,
  placeholder = "What to remember — the key idea, the trap, what to try next time",
  className,
  textareaClassName,
}: {
  id: string;
  initial: string;
  onPersist: (note: string, opts: { keepalive: boolean }) => Promise<void>;
  /** visible label */
  label?: React.ReactNode;
  /** accessible name when there's no visible label */
  ariaLabel?: string;
  placeholder?: string;
  className?: string;
  textareaClassName?: string;
}) {
  const { value, onChange, state, flush } = useAutosave(initial, onPersist);
  const near = value.length > SAVED_NOTE_MAX - 300;
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      {label && (
        <label htmlFor={id} className="text-caption font-medium text-fg-muted">
          {label}
        </label>
      )}
      <textarea
        id={id}
        aria-label={label ? undefined : ariaLabel}
        value={value}
        maxLength={SAVED_NOTE_MAX}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => void flush()}
        rows={2}
        className={cn(
          "field-sizing-content min-h-16 w-full resize-none rounded-xl border border-transparent bg-surface-2/70 px-3 py-2 text-body leading-relaxed text-fg transition-[border-color,box-shadow,background] outline-none placeholder:text-fg-subtle hover:border-line focus:border-accent focus:bg-surface focus:ring-4 focus:ring-accent-soft",
          textareaClassName,
        )}
      />
      <div className="flex min-h-4 items-center justify-between gap-2">
        <AutosaveStatus state={state} onRetry={() => void flush()} />
        {near && (
          <span className={cn("text-caption tabular-nums", value.length >= SAVED_NOTE_MAX ? "text-warning-fg" : "text-fg-subtle")}>
            {value.length.toLocaleString("en-US")} / {SAVED_NOTE_MAX.toLocaleString("en-US")}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Label chips with remove buttons, an "Add label" field (Enter or comma adds; suggestions in a list) and,
 * optionally, one-tap suggestion chips. At most SAVED_LABELS_MAX labels of SAVED_LABEL_MAX_LEN characters.
 */
export function LabelEditor({
  labels,
  onChange,
  suggestions = [],
  quickSuggestions = 0,
  context,
  className,
}: {
  labels: string[];
  onChange: (labels: string[]) => void;
  suggestions?: readonly string[];
  /** how many suggestions to offer as one-tap chips (0 = only in the add field's list) */
  quickSuggestions?: number;
  /** what the labels belong to, for screen readers (e.g. the question title) */
  context?: string;
  className?: string;
}) {
  const [adding, setAdding] = React.useState(false);
  const [draft, setDraft] = React.useState("");
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listId = React.useId();
  const full = labels.length >= SAVED_LABELS_MAX;
  const have = new Set(labels.map((l) => l.toLowerCase()));
  const available = normalizeLabels(suggestions).filter((s) => !have.has(s.toLowerCase()));

  React.useEffect(() => {
    if (adding) inputRef.current?.focus();
  }, [adding]);

  const add = (raw: string) => {
    const label = raw.replace(/\s+/g, " ").trim().slice(0, SAVED_LABEL_MAX_LEN).trim();
    if (!label || full || have.has(label.toLowerCase())) return;
    onChange([...labels, label]);
  };

  return (
    <div
      role="group"
      aria-label={context ? `Labels for ${context}` : "Labels"}
      className={cn("flex flex-wrap items-center gap-1.5", className)}
    >
      {labels.map((l) => (
        <span
          key={l}
          className="inline-flex h-7 max-w-full items-center gap-1 rounded-full bg-accent-soft pr-0.5 pl-2.5 text-caption font-medium text-fg"
        >
          <TagIcon className="size-3 shrink-0 text-accent" aria-hidden />
          <span className="truncate">{l}</span>
          <button
            type="button"
            onClick={() => onChange(labels.filter((x) => x !== l))}
            aria-label={`Remove label ${l}`}
            className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-fg-muted transition-colors hover:bg-surface hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
          >
            <X className="size-3" aria-hidden />
          </button>
        </span>
      ))}

      {!full &&
        available.slice(0, quickSuggestions).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => add(s)}
            aria-label={`Add label ${s}`}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-dashed border-line-strong px-2.5 text-caption text-fg-muted transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <Plus className="size-3" aria-hidden />
            {s}
          </button>
        ))}

      {!full &&
        (adding ? (
          <>
            <input
              ref={inputRef}
              value={draft}
              list={listId}
              maxLength={SAVED_LABEL_MAX_LEN}
              placeholder="New label"
              aria-label="New label"
              enterKeyHint="done"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === ",") {
                  e.preventDefault();
                  add(draft);
                  setDraft("");
                } else if (e.key === "Escape") {
                  setDraft("");
                  setAdding(false);
                }
              }}
              onBlur={() => {
                if (draft.trim()) add(draft);
                setDraft("");
                setAdding(false);
              }}
              className="h-7 w-36 rounded-full border border-line-strong bg-surface px-3 text-caption text-fg outline-none placeholder:text-fg-subtle focus:border-accent focus:ring-2 focus:ring-accent-soft"
            />
            <datalist id={listId}>
              {available.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2 text-caption font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <Plus className="size-3" aria-hidden />
            {labels.length ? "Label" : "Add label"}
          </button>
        ))}
      {full && <span className="text-caption text-fg-subtle">Up to {SAVED_LABELS_MAX} labels</span>}
    </div>
  );
}
