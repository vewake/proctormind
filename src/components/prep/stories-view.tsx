"use client";
import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ToggleChip } from "@/components/ui/chip";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-title";
import { ArrowLeft, Books, Check, Mic, Plus, Sparkles, Trash2, Wand2 } from "@/components/icons";
import { api } from "@/lib/api";
import { COMPETENCIES, type CompetencyId, type StoryBankView, type StoryInput, type StoryView } from "@/lib/prep";
import { INTERVIEW_MODES, type InterviewMode } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ReadinessRing } from "./parts";

const PARTS: { key: keyof Pick<StoryInput, "situation" | "task" | "action" | "result" | "reflection">; label: string; hint: string; rows: number }[] = [
  { key: "situation", label: "Situation", hint: "Where and when, and what was at stake. One or two sentences.", rows: 3 },
  { key: "task", label: "Task", hint: "What you were responsible for, and what made it hard.", rows: 2 },
  { key: "action", label: "Action", hint: "What you did — two or three decisions, and why. Say “I”.", rows: 5 },
  { key: "result", label: "Result", hint: "The outcome, with a number if you can.", rows: 2 },
  { key: "reflection", label: "Reflection", hint: "What you learned, or would do differently.", rows: 2 },
];

const EMPTY: StoryInput = { title: "", competencies: [], situation: "", task: "", action: "", result: "", reflection: "" };

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

function ownershipShare(s: StoryInput): number | null {
  const all = [s.situation, s.task, s.action, s.result, s.reflection].join(" ");
  const i = (all.match(/\b(i|i'm|i've|i'd|my|me)\b/gi) ?? []).length;
  const we = (all.match(/\b(we|we're|we've|our|us)\b/gi) ?? []).length;
  return i + we === 0 ? null : i / (i + we);
}

const hasBehavioralMode = "behavioral" in INTERVIEW_MODES;

function competencyLabel(id: string): string {
  return COMPETENCIES.find((c) => c.id === id)?.label ?? id;
}

function StoryCard({ story, selected, onSelect }: { story: StoryView; selected: boolean; onSelect: () => void }) {
  const preview = story.situation || story.action || story.result;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={selected ? "true" : undefined}
      className={cn(
        "w-full cursor-pointer rounded-2xl border p-4 text-left transition-[border-color,background,box-shadow]",
        selected ? "border-accent/50 bg-accent-soft shadow-[0_0_0_1px_var(--accent)_inset]" : "border-line bg-surface hover:border-line-strong",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-body font-medium text-fg">{story.title}</p>
        {story.feedback && (
          <Badge tone={story.feedback.score >= 75 ? "success" : story.feedback.score >= 50 ? "accent" : "warning"} className="shrink-0 tabular-nums">
            {story.feedback.score}
          </Badge>
        )}
      </div>
      {preview && <p className="mt-1 line-clamp-2 text-small text-fg-muted">{preview}</p>}
      {story.competencies.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1">
          {story.competencies.map((c) => (
            <span key={c} className="rounded-full bg-surface-2 px-2 py-0.5 text-micro font-medium text-fg-muted">
              {competencyLabel(c)}
            </span>
          ))}
        </div>
      )}
    </button>
  );
}

function FeedbackPanel({ story }: { story: StoryView }) {
  const fb = story.feedback;
  if (!fb) return null;
  return (
    <Card className="p-5">
      <div className="flex items-center gap-4">
        <ReadinessRing value={fb.score} size={64} />
        <div className="min-w-0">
          <p className="text-body font-semibold text-fg">Story strength</p>
          <p className="text-small text-fg-muted">
            About {Math.max(1, Math.round(fb.spokenSec / 60))} min spoken · {Math.round(fb.ownership * 100)}% “I” · {fb.quantified ? "result has a number" : "no number in the result"}
          </p>
        </div>
      </div>
      <ul className="mt-4 flex flex-col gap-2.5">
        {PARTS.map((p) => {
          const part = fb.parts[p.key];
          return (
            <li key={p.key} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-3 text-small">
              <span className="flex items-center gap-1.5 font-medium text-fg">
                <span
                  aria-hidden
                  className={cn("size-2 rounded-full", part.score >= 0.8 ? "bg-success" : part.score >= 0.5 ? "bg-warning" : "bg-danger")}
                />
                {p.label}
              </span>
              <span className="text-pretty text-fg-muted">{part.note}</span>
            </li>
          );
        })}
      </ul>
      {fb.suggestions.length > 0 && (
        <div className="mt-4 border-t border-line pt-4">
          <p className="text-small font-semibold text-fg">Make it stronger</p>
          <ul className="mt-2 flex flex-col gap-1.5">
            {fb.suggestions.map((s, i) => (
              <li key={i} className="flex gap-2 text-small text-pretty text-fg-muted">
                <Check className="mt-0.5 size-3.5 shrink-0 text-accent" aria-hidden />
                {s}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function Editor({
  story,
  draft,
  onSaved,
  onDeleted,
  onBack,
}: {
  story: StoryView | null;
  draft: StoryInput & { anchor?: string };
  onSaved: (s: StoryView) => void;
  onDeleted: (id: string) => void;
  onBack: () => void;
}) {
  const [form, setForm] = React.useState<StoryInput>(draft);
  const [saving, setSaving] = React.useState(false);
  const [reviewing, setReviewing] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const dirty = JSON.stringify(form) !== JSON.stringify(draft);
  const total = PARTS.reduce((s, p) => s + words(form[p.key]), 0);
  const own = ownershipShare(form);
  const titleRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!story) titleRef.current?.focus();
  }, [story]);

  const set = <K extends keyof StoryInput>(k: K, v: StoryInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = async (): Promise<StoryView | null> => {
    if (!form.title.trim()) {
      toast.error("Give the story a short title first.");
      titleRef.current?.focus();
      return null;
    }
    setSaving(true);
    try {
      const res = story
        ? await api<{ story: StoryView }>(`/api/prep/stories/${story.id}`, { method: "PUT", body: form })
        : await api<{ story: StoryView }>("/api/prep/stories", { method: "POST", body: { ...form, anchor: draft.anchor } });
      onSaved(res.story);
      return res.story;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save the story");
      return null;
    } finally {
      setSaving(false);
    }
  };

  const feedback = async () => {
    const saved = dirty || !story ? await save() : story;
    if (!saved) return;
    setReviewing(true);
    try {
      const res = await api<{ story: StoryView }>(`/api/prep/stories/${saved.id}/feedback`, { method: "POST" });
      onSaved(res.story);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't review the story");
    } finally {
      setReviewing(false);
    }
  };

  const remove = async () => {
    if (!story) return onBack();
    try {
      await api(`/api/prep/stories/${story.id}`, { method: "DELETE" });
      onDeleted(story.id);
      toast.success("Story deleted");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't delete the story");
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Button variant="ghost" size="sm" className="-ml-3 self-start lg:hidden" onClick={onBack}>
        <ArrowLeft aria-hidden />
        All stories
      </Button>
      <Card className="flex flex-col gap-5 p-5 sm:p-6">
        <Field label="Title" htmlFor="story-title">
          <Input
            id="story-title"
            ref={titleRef}
            value={form.title}
            maxLength={140}
            onChange={(e) => set("title", e.target.value)}
            placeholder="e.g. Cutting checkout latency in half"
          />
        </Field>
        <fieldset>
          <legend className="text-small font-medium text-fg">Good for</legend>
          <div role="group" aria-label="Competencies" className="mt-2 flex flex-wrap gap-1.5">
            {COMPETENCIES.map((c) => {
              const on = form.competencies.includes(c.id);
              return (
                <ToggleChip
                  key={c.id}
                  size="sm"
                  pressed={on}
                  onPressedChange={(p) =>
                    set("competencies", p ? [...form.competencies, c.id].slice(-4) : form.competencies.filter((x) => x !== c.id))
                  }
                >
                  {c.label}
                </ToggleChip>
              );
            })}
          </div>
        </fieldset>
        {PARTS.map((p) => (
          <Field key={p.key} label={p.label} htmlFor={`story-${p.key}`} hint={p.hint}>
            <Textarea
              id={`story-${p.key}`}
              rows={p.rows}
              className="min-h-0"
              value={form[p.key]}
              maxLength={p.key === "action" ? 4000 : 2500}
              onChange={(e) => set(p.key, e.target.value)}
            />
          </Field>
        ))}
        <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center">
          <p className="flex-1 text-caption text-fg-subtle">
            ~{Math.max(0, Math.round((total / 150) * 60))} s spoken
            {own != null && ` · ${Math.round(own * 100)}% “I”`}
            {dirty && " · unsaved changes"}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)}>
              <Trash2 aria-hidden />
              {story ? "Delete" : "Discard"}
            </Button>
            <Button variant="secondary" size="sm" loading={reviewing} disabled={saving} onClick={() => void feedback()}>
              <Sparkles aria-hidden />
              Get feedback
            </Button>
            <Button size="sm" loading={saving} disabled={!dirty && Boolean(story)} onClick={() => void save()}>
              {story && !dirty ? "Saved" : "Save"}
            </Button>
          </div>
        </div>
      </Card>
      {story && <FeedbackPanel story={story} />}
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent title={story ? "Delete this story?" : "Discard this draft?"} description="This can't be undone.">
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Keep it
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirmDelete(false);
                void remove();
              }}
            >
              {story ? "Delete" : "Discard"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function StoriesView({ initial }: { initial: StoryBankView }) {
  const router = useRouter();
  const params = useSearchParams();
  const [stories, setStories] = React.useState(initial.stories);
  // deep link: /stories?new=1&title=…&anchor=…&competency=… opens a prefilled new story
  const deepLink = params.get("new") === "1";
  const [selected, setSelected] = React.useState<string | "new" | null>(deepLink ? "new" : null);
  const [draft, setDraft] = React.useState<StoryInput & { anchor?: string }>(() => {
    if (!deepLink) return EMPTY;
    const comp = params.get("competency");
    return {
      ...EMPTY,
      title: (params.get("title") ?? "").slice(0, 140),
      anchor: params.get("anchor")?.slice(0, 120) || undefined,
      competencies: COMPETENCIES.some((c) => c.id === comp) ? [comp as CompetencyId] : [],
    };
  });
  const [drafting, setDrafting] = React.useState(false);
  const [starting, setStarting] = React.useState(false);


  const coverage = COMPETENCIES.map((c) => ({ ...c, count: stories.filter((s) => s.competencies.includes(c.id)).length }));
  const covered = coverage.filter((c) => c.count > 0).length;
  const current = selected && selected !== "new" ? (stories.find((s) => s.id === selected) ?? null) : null;

  const startNew = (preset?: Partial<StoryInput>) => {
    setDraft({ ...EMPTY, ...preset });
    setSelected("new");
  };

  const draftFromResume = async () => {
    setDrafting(true);
    try {
      const res = await api<{ stories: StoryView[] }>("/api/prep/stories/draft", { method: "POST", body: { count: 3 } });
      setStories((s) => [...res.stories, ...s]);
      setSelected(res.stories[0]?.id ?? null);
      toast.success(`Drafted ${res.stories.length} stories — fill in the bracketed bits with your real details.`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't draft stories");
    } finally {
      setDrafting(false);
    }
  };

  const practice = async () => {
    setStarting(true);
    try {
      const { id } = await api<{ id: string }>("/api/interviews", { method: "POST", body: { mode: "behavioral" as InterviewMode } });
      router.push(`/interview/${id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't start the session");
      setStarting(false);
    }
  };

  const editorDraft: StoryInput & { anchor?: string } = current
    ? {
        title: current.title,
        competencies: current.competencies,
        situation: current.situation,
        task: current.task,
        action: current.action,
        result: current.result,
        reflection: current.reflection,
      }
    : draft;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Behavioral"
        title="Your stories"
        description="Behavioral rounds reuse the same handful of stories. Build five or six strong ones and you can answer almost anything."
        actions={
          <>
            {hasBehavioralMode && stories.length > 0 && (
              <Button variant="secondary" loading={starting} onClick={() => void practice()}>
                <Mic aria-hidden />
                Practice out loud
              </Button>
            )}
            {initial.hasResume && (
              <Button variant="secondary" loading={drafting} onClick={() => void draftFromResume()}>
                <Wand2 aria-hidden />
                Draft from resume
              </Button>
            )}
            <Button onClick={() => startNew()}>
              <Plus aria-hidden />
              New story
            </Button>
          </>
        }
      />

      <section aria-labelledby="coverage-title">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 id="coverage-title" className="text-body-lg font-semibold tracking-[-0.01em] text-fg">
            Coverage
          </h2>
          <span className="text-small text-fg-subtle tabular-nums">
            {covered} of {COMPETENCIES.length} themes
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {coverage.map((c) =>
            c.count > 0 ? (
              <span key={c.id} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-success-soft px-3 text-small font-medium text-success-fg">
                <Check className="size-3.5" aria-hidden />
                {c.label}
                {c.count > 1 && <span className="tabular-nums opacity-70">×{c.count}</span>}
              </span>
            ) : (
              <button
                key={c.id}
                type="button"
                onClick={() => startNew({ competencies: [c.id] })}
                title={`Write a story about ${c.prompt}`}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-dashed border-line-strong px-3 text-small text-fg-muted transition-colors hover:border-accent hover:text-fg"
              >
                <Plus className="size-3.5" aria-hidden />
                {c.label}
              </button>
            ),
          )}
        </div>
      </section>

      {stories.length === 0 && selected == null ? (
        <Card className="flex flex-col items-center px-6 py-14 text-center">
          <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            <Books className="size-6" aria-hidden />
          </span>
          <p className="mt-4 text-title-sm font-semibold tracking-[-0.02em] text-fg">Start your story bank</p>
          <p className="mt-1 max-w-md text-body text-pretty text-fg-muted">
            {initial.hasResume
              ? "We can draft three stories from your resume for you to polish — or write one from scratch."
              : "Write one story in Situation, Task, Action, Result form. Add your resume to get drafts written for you."}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {initial.hasResume && (
              <Button loading={drafting} onClick={() => void draftFromResume()}>
                <Wand2 aria-hidden />
                Draft from resume
              </Button>
            )}
            <Button variant={initial.hasResume ? "secondary" : "primary"} onClick={() => startNew()}>
              Write one
            </Button>
          </div>
        </Card>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)]">
          <ul className={cn("flex flex-col gap-2", selected != null && "hidden lg:flex")}>
            {stories.map((s) => (
              <li key={s.id}>
                <StoryCard story={s} selected={s.id === selected} onSelect={() => setSelected(s.id)} />
              </li>
            ))}
          </ul>
          {selected != null ? (
            <Editor
              key={selected === "new" ? `new:${JSON.stringify(draft)}` : selected}
              story={current}
              draft={editorDraft}
              onBack={() => setSelected(null)}
              onSaved={(s) => {
                setStories((list) => (list.some((x) => x.id === s.id) ? list.map((x) => (x.id === s.id ? s : x)) : [s, ...list]));
                setSelected(s.id);
              }}
              onDeleted={(id) => {
                setStories((list) => list.filter((x) => x.id !== id));
                setSelected(null);
              }}
            />
          ) : (
            <Card className="hidden flex-col items-center justify-center px-6 py-16 text-center lg:flex">
              <p className="text-body font-medium text-fg">Pick a story to edit</p>
              <p className="mt-1 text-small text-fg-muted">Or start a new one for a theme you haven&rsquo;t covered.</p>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
