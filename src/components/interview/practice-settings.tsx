"use client";
import * as React from "react";
import { SlidersHorizontal } from "@/components/icons";
import {
  PRACTICE_DIFFICULTIES,
  type ItemKind,
  type PracticeDifficulty,
  type PracticeSettings,
} from "@/lib/types";
import { PRACTICE_TOPICS, rolePreset, type PracticeTopic, type PracticeTopicGroup } from "@/lib/roles";
import { Button, Popover, PopoverContent, PopoverTrigger, Segmented, ToggleChip, Tooltip } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { SessionController } from "./session-controller";
import { useSession } from "./use-interview-session";
import { KIND_META } from "./meta";

const DIFFICULTY_ORDER: PracticeDifficulty[] = ["easy", "medium", "hard", "adaptive"];
const KIND_ORDER: ItemKind[] = ["coding", "mcq", "conceptual"];
const GROUP_ORDER: PracticeTopicGroup[] = ["Algorithms", "CS fundamentals", "Web & systems", "Machine learning", "Aptitude"];
const DEFAULT_SETTINGS: PracticeSettings = { difficulty: "adaptive", kinds: ["coding", "mcq", "conceptual"], topics: [] };

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

function SettingsSection({ title, id, aside, children }: { title: string; id: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2" aria-labelledby={id}>
      <div className="flex items-center justify-between gap-2">
        <h3 id={id} className="text-caption font-semibold text-fg-muted">
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/**
 * Practice settings (difficulty, question types, topics) — changeable mid-session, applied from the next
 * question. Edits are a draft until "Apply", so Mira acknowledges one change, not every click.
 */
export function PracticeSettingsButton({ ctl, className }: { ctl: SessionController; className?: string }) {
  const current = useSession(ctl, (s) => s.practice) ?? DEFAULT_SETTINGS;
  const finishing = useSession(ctl, (s) => s.finish !== null);
  const role = rolePreset(ctl.initial.roleId);
  const [open, setOpen] = React.useState(false);
  const [draft, setDraft] = React.useState<PracticeSettings>(current);
  const [saving, setSaving] = React.useState(false);
  const uid = React.useId();

  const onOpenChange = (next: boolean) => {
    if (next) setDraft(current);
    setOpen(next);
  };

  const visibleTopics = React.useMemo(
    () => PRACTICE_TOPICS.filter((t) => t.kinds.some((k) => draft.kinds.includes(k))),
    [draft.kinds],
  );
  const groups = React.useMemo(() => {
    const byGroup = new Map<PracticeTopicGroup, PracticeTopic[]>();
    for (const t of visibleTopics) byGroup.set(t.group, [...(byGroup.get(t.group) ?? []), t]);
    const suggested = new Set(role.practiceTopics);
    // the role's own areas first (an ML engineer sees "Machine learning" at the top)
    const rank = (g: PracticeTopicGroup) =>
      (byGroup.get(g)?.some((t) => suggested.has(t.id)) ? 0 : 10) + GROUP_ORDER.indexOf(g);
    return [...byGroup.entries()].sort((a, b) => rank(a[0]) - rank(b[0]));
  }, [visibleTopics, role.practiceTopics]);

  const topics = draft.topics.filter((id) => visibleTopics.some((t) => t.id === id));
  const changed =
    draft.difficulty !== current.difficulty || !sameSet(draft.kinds, current.kinds) || !sameSet(topics, current.topics);

  const toggleKind = (kind: ItemKind) =>
    setDraft((d) => {
      const on = d.kinds.includes(kind);
      if (on && d.kinds.length === 1) return d; // at least one type
      return { ...d, kinds: on ? d.kinds.filter((k) => k !== kind) : KIND_ORDER.filter((k) => k === kind || d.kinds.includes(k)) };
    });
  const toggleTopic = (id: string) =>
    setDraft((d) => ({ ...d, topics: d.topics.includes(id) ? d.topics.filter((t) => t !== id) : [...d.topics, id] }));

  const apply = async () => {
    if (!changed || saving) return;
    const patch: Partial<PracticeSettings> = {};
    if (draft.difficulty !== current.difficulty) patch.difficulty = draft.difficulty;
    if (!sameSet(draft.kinds, current.kinds)) patch.kinds = draft.kinds;
    if (!sameSet(topics, current.topics)) patch.topics = topics;
    setSaving(true);
    try {
      await ctl.updatePracticeSettings(patch);
      setOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <Tooltip content="Practice settings" side="bottom">
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            disabled={finishing}
            aria-label={`Practice settings — ${PRACTICE_DIFFICULTIES[current.difficulty].label}`}
            className={cn("px-2 text-fg-muted sm:px-3", className)}
          >
            <SlidersHorizontal />
            <span className="hidden sm:inline">{PRACTICE_DIFFICULTIES[current.difficulty].label}</span>
          </Button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent align="end" className="w-[min(24rem,calc(100vw-1.5rem))] p-0">
        <div className="max-h-[min(36rem,calc(100dvh-8rem))] overflow-y-auto overscroll-contain px-4 pt-4 pb-5">
          <h2 className="text-body font-semibold tracking-[-0.01em]">Practice settings</h2>
          <p className="mt-0.5 text-caption text-fg-muted">Changes apply from the next question.</p>

          <div className="mt-4 flex flex-col gap-5">
            <SettingsSection title="Difficulty" id={`${uid}-difficulty`}>
              <Segmented
                size="sm"
                fullWidth
                aria-labelledby={`${uid}-difficulty`}
                value={draft.difficulty}
                onChange={(difficulty) => setDraft((d) => ({ ...d, difficulty }))}
                options={DIFFICULTY_ORDER.map((d) => ({ value: d, label: PRACTICE_DIFFICULTIES[d].label }))}
              />
              <p className="text-caption text-fg-subtle">{PRACTICE_DIFFICULTIES[draft.difficulty].blurb}</p>
            </SettingsSection>

            <SettingsSection title="Question types" id={`${uid}-kinds`}>
              <div role="group" aria-labelledby={`${uid}-kinds`} className="flex flex-wrap gap-1.5">
                {KIND_ORDER.map((k) => {
                  const Icon = KIND_META[k].icon;
                  const on = draft.kinds.includes(k);
                  return (
                    <ToggleChip
                      key={k}
                      size="sm"
                      pressed={on}
                      onPressedChange={() => toggleKind(k)}
                      disabled={on && draft.kinds.length === 1}
                      icon={<Icon />}
                    >
                      {KIND_META[k].label}
                    </ToggleChip>
                  );
                })}
              </div>
            </SettingsSection>

            <SettingsSection
              title="Topics"
              id={`${uid}-topics`}
              aside={
                topics.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setDraft((d) => ({ ...d, topics: [] }))}
                    className="cursor-pointer rounded-md text-caption font-medium text-accent hover:underline"
                  >
                    Clear
                  </button>
                ) : null
              }
            >
              <p className="-mt-1 text-caption text-fg-subtle">
                {topics.length === 0
                  ? `None picked — a mix suited to ${role.label}.`
                  : `${topics.length} picked`}
              </p>
              <div role="group" aria-labelledby={`${uid}-topics`} className="flex flex-col gap-3">
                {groups.map(([group, list]) => (
                  <div key={group} className="flex flex-col gap-1.5">
                    <span className="text-micro font-medium tracking-[0.06em] text-fg-subtle uppercase">{group}</span>
                    <div className="flex flex-wrap gap-1.5">
                      {list.map((t) => (
                        <ToggleChip key={t.id} size="sm" pressed={topics.includes(t.id)} onPressedChange={() => toggleTopic(t.id)}>
                          {t.label}
                        </ToggleChip>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </SettingsSection>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-3">
          <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button size="sm" onClick={() => void apply()} disabled={!changed} loading={saving}>
            Apply
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
