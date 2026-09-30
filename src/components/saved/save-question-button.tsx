"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BookmarkSimple, Check, Trash2 } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { SUGGESTED_LABELS, type SaveItemResponse, type SavedMark } from "@/lib/saved";
import { cn } from "@/lib/utils";
import { LabelEditor, NoteField, patchSaved } from "./fields";
import { getMark, markOf, requestMark, setMark, useSavedMark } from "./store";

/**
 * Bookmark a finished question (report item cards, the review page header). The first tap saves it right
 * away (optimistic, with a toast) and opens a small panel to add a note and labels; tapping a saved bookmark
 * reopens that panel, where it can also be removed (with Undo). Only closed questions can be saved — the
 * server refuses anything still in progress.
 */
export function SaveQuestionButton({
  itemId,
  interviewId,
  initialSaved,
  size = "icon",
  align = "end",
  className,
}: {
  itemId: string;
  interviewId: string;
  /** known saved state from the server render (skips the loading flicker); fetched when omitted */
  initialSaved?: boolean;
  /** "icon" = compact bookmark (item cards); "sm" = labelled button (page headers) */
  size?: "icon" | "sm";
  align?: "start" | "center" | "end";
  className?: string;
}) {
  const router = useRouter();
  const mark = useSavedMark(itemId);
  const saved = mark === undefined ? Boolean(initialSaved) : mark !== null;
  const [open, setOpen] = React.useState(false);
  const pending = React.useRef<Promise<SavedMark | null> | null>(null);

  const save = React.useCallback(
    (body: { note?: string; labels?: string[] } = {}): Promise<SavedMark | null> => {
      const before = getMark(itemId);
      setMark(itemId, { id: "", note: body.note ?? "", labels: body.labels ?? [] }); // optimistic; id "" = on its way
      const p = api<SaveItemResponse>("/api/saved", { method: "POST", body: { itemId, interviewId, ...body } })
        .then((res) => {
          const m = markOf(res.saved);
          setMark(itemId, m);
          return m;
        })
        .catch((err: unknown) => {
          setMark(itemId, before ?? null);
          setOpen(false);
          toast.error(err instanceof Error ? err.message : "Couldn't save this question. Please try again.");
          return null;
        })
        .finally(() => {
          if (pending.current === p) pending.current = null;
        });
      pending.current = p;
      return p;
    },
    [itemId, interviewId],
  );

  /** The saved id, waiting for an in-flight save if needed. */
  const savedId = React.useCallback(async (): Promise<string | null> => {
    const m = getMark(itemId);
    if (m?.id) return m.id;
    return (await pending.current)?.id ?? null;
  }, [itemId]);

  const onOpenChange = (next: boolean) => {
    if (next && !saved) {
      void save().then((m) => {
        if (m) {
          toast.success("Saved to your questions", {
            action: { label: "View all", onClick: () => router.push("/saved") },
          });
        }
      });
    } else if (next && mark === undefined) {
      requestMark(itemId, true);
    }
    setOpen(next);
  };

  const remove = async () => {
    const m = getMark(itemId);
    const id = await savedId();
    if (!id) return;
    setOpen(false);
    setMark(itemId, null);
    try {
      await api(`/api/saved/${encodeURIComponent(id)}`, { method: "DELETE" });
      toast("Removed from saved", {
        action: {
          label: "Undo",
          onClick: () => void save({ note: m?.note ?? "", labels: m?.labels ?? [] }),
        },
      });
    } catch (err) {
      setMark(itemId, m ?? null);
      toast.error(err instanceof Error ? err.message : "Couldn't remove it. Please try again.");
    }
  };

  const label = saved ? "Saved — edit note or remove" : "Save question";
  const icon = (
    <BookmarkSimple weight={saved ? "fill" : "regular"} className={cn(saved && "text-accent")} aria-hidden />
  );

  const trigger =
    size === "icon" ? (
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} className={cn(saved && "text-accent", className)}>
          {icon}
        </Button>
      </PopoverTrigger>
    ) : (
      <PopoverTrigger asChild>
        <Button variant="secondary" size="sm" aria-label={label} className={className}>
          {icon}
          {saved ? "Saved" : "Save"}
        </Button>
      </PopoverTrigger>
    );

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      {size === "icon" ? <Tooltip content={saved ? "Saved — add a note" : "Save question"}>{trigger}</Tooltip> : trigger}
      <PopoverContent align={align} aria-label="Your note on this question" className="w-[min(21rem,calc(100vw-1.5rem))] p-0">
        {mark ? (
          <SavePanel
            key={itemId}
            itemId={itemId}
            mark={mark}
            savedId={savedId}
            onDone={() => setOpen(false)}
            onRemove={() => void remove()}
          />
        ) : (
          <div className="flex items-center justify-center gap-2 p-6 text-small text-fg-muted" role="status">
            <Spinner className="size-4" />
            Loading…
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function SavePanel({
  itemId,
  mark,
  savedId,
  onDone,
  onRemove,
}: {
  itemId: string;
  mark: SavedMark;
  savedId: () => Promise<string | null>;
  onDone: () => void;
  onRemove: () => void;
}) {
  const noteId = React.useId();

  const persistNote = React.useCallback(
    async (note: string, { keepalive }: { keepalive: boolean }) => {
      const id = await savedId();
      if (!id) throw new Error("not saved");
      const res = await patchSaved(id, { note }, keepalive);
      // keep the labels we have locally (a label change may still be on its way)
      const cur = getMark(itemId);
      if (cur) setMark(itemId, { ...cur, id: res.id, note: res.note });
    },
    [itemId, savedId],
  );

  const changeLabels = async (labels: string[]) => {
    const before = getMark(itemId);
    if (!before) return;
    setMark(itemId, { ...before, labels });
    try {
      const id = await savedId();
      if (!id) throw new Error("not saved");
      const res = await patchSaved(id, { labels });
      const cur = getMark(itemId);
      if (cur) setMark(itemId, { ...cur, labels: res.labels });
    } catch (err) {
      const cur = getMark(itemId);
      if (cur) setMark(itemId, { ...cur, labels: before.labels });
      toast.error(err instanceof Error && err.message !== "not saved" ? err.message : "Couldn't update the labels.");
    }
  };

  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex items-center gap-2.5">
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-success-soft text-success-fg">
          <Check weight="bold" className="size-3.5" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="text-small font-semibold text-fg">Saved to your questions</p>
          <p className="text-caption text-fg-muted">A short note makes it easier to pick up later.</p>
        </div>
      </div>

      <NoteField id={noteId} label="Note" initial={mark.note} onPersist={persistNote} />

      <div className="flex flex-col gap-1.5">
        <span className="text-caption font-medium text-fg-muted">Labels</span>
        <LabelEditor labels={mark.labels} onChange={(l) => void changeLabels(l)} suggestions={SUGGESTED_LABELS} quickSuggestions={3} />
      </div>

      <div className="-mx-4 -mb-4 flex items-center justify-between gap-2 border-t border-line px-3 py-2.5">
        <Button variant="ghost" size="sm" onClick={onRemove} className="hover:text-danger-fg">
          <Trash2 aria-hidden />
          Remove
        </Button>
        <div className="flex items-center gap-1">
          <Button asChild variant="ghost" size="sm">
            <Link href="/saved">All saved</Link>
          </Button>
          <Button size="sm" onClick={onDone}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}
