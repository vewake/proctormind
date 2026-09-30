"use client";
import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronDown, Clock } from "@/components/icons";
import { ToggleChip } from "@/components/ui/chip";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { PRACTICE_TOPICS, practiceTopic, rolePreset, type PracticeTopic, type PracticeTopicGroup } from "@/lib/roles";
import {
  INTERVIEW_MODES,
  LANGUAGES,
  LANGUAGE_LABELS,
  PRACTICE_DIFFICULTIES,
  type InterviewMode,
  type ItemKind,
  type Language,
  type PracticeDifficulty,
  type PracticeSettings,
  type RoleId,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { KIND_META, MODE_META } from "../meta";
import { ALL_KINDS, DURATIONS, MOCK_MODES } from "./setup-params";

const DIFFICULTIES = Object.keys(PRACTICE_DIFFICULTIES) as PracticeDifficulty[];
const GROUP_ORDER: PracticeTopicGroup[] = ["Algorithms", "CS fundamentals", "Machine learning", "Web & systems", "Aptitude"];
/** hint when a single question type is picked ("mix and match" would be wrong) */
const ONLY_KIND: Record<ItemKind, string> = {
  coding: "Coding problems only.",
  mcq: "Multiple choice only.",
  conceptual: "Explain-out-loud questions only.",
};

/** Labelled block of the setup form. The label is a real heading so screen readers can jump between blocks. */
export function OptionSection({
  id,
  label,
  aside,
  hint,
  children,
}: {
  id: string;
  label: string;
  aside?: React.ReactNode;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id={id} className="text-small font-semibold text-fg">
          {label}
        </h2>
        {aside}
      </div>
      {children}
      {hint && <div className="mt-2.5 text-caption text-fg-subtle">{hint}</div>}
    </section>
  );
}

export function LanguageSelect({ value, onChange }: { value: Language; onChange: (l: Language) => void }) {
  return (
    <OptionSection id="pm-language" label="Coding language">
      <Select
        value={value}
        onValueChange={onChange}
        options={LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_LABELS[l] }))}
        aria-label="Coding language"
        className="sm:max-w-xs"
      />
    </OptionSection>
  );
}

// ───────────────────────────── practice ─────────────────────────────

/** Question types, difficulty, topics (role topics first, "More topics" for the rest) and language. */
export function PracticeOptions({
  value,
  onChange,
  roleId,
  language,
  onLanguage,
}: {
  value: PracticeSettings;
  onChange: (next: PracticeSettings) => void;
  roleId: RoleId;
  language: Language;
  onLanguage: (l: Language) => void;
}) {
  const [more, setMore] = React.useState(false);
  const [needOne, setNeedOne] = React.useState(false);
  const { kinds, topics } = value;
  const fits = React.useCallback((t: PracticeTopic) => t.kinds.some((k) => kinds.includes(k)), [kinds]);

  const toggleKind = (k: ItemKind) => {
    const next = kinds.includes(k) ? kinds.filter((x) => x !== k) : ALL_KINDS.filter((x) => x === k || kinds.includes(x));
    if (next.length === 0) {
      setNeedOne(true);
      return;
    }
    setNeedOne(false);
    // topics that can't produce any of the chosen types drop out
    onChange({ ...value, kinds: next, topics: topics.filter((t) => practiceTopic(t)?.kinds.some((x) => next.includes(x))) });
  };

  const toggleTopic = (id: string) =>
    onChange({ ...value, topics: topics.includes(id) ? topics.filter((t) => t !== id) : [...topics, id] });

  // role topics first, then anything picked from "More topics" so a selection never hides when collapsed
  const roleTopics = rolePreset(roleId)
    .practiceTopics.map((id) => practiceTopic(id))
    .filter((t): t is PracticeTopic => t != null && fits(t));
  const shown = [
    ...roleTopics,
    ...topics
      .map((id) => practiceTopic(id))
      .filter((t): t is PracticeTopic => t != null && fits(t) && !roleTopics.includes(t)),
  ];
  const rest = PRACTICE_TOPICS.filter((t) => fits(t) && !shown.includes(t));
  const groups = GROUP_ORDER.map((g) => ({ group: g, topics: rest.filter((t) => t.group === g) })).filter((g) => g.topics.length);
  const picked = topics.filter((id) => {
    const t = practiceTopic(id);
    return t != null && fits(t);
  }).length;

  return (
    <>
      <OptionSection
        id="pm-kinds"
        label="Question types"
        hint={
          <span className={cn(needOne && "text-warning-fg")} aria-live="polite">
            {needOne
              ? "Keep at least one question type."
              : kinds.length === 1
                ? `${ONLY_KIND[kinds[0]]} Pick another type to mix them.`
                : "Mix and match — they rotate as you go."}
          </span>
        }
      >
        <div role="group" aria-labelledby="pm-kinds" className="flex flex-wrap gap-2">
          {ALL_KINDS.map((k) => {
            const meta = KIND_META[k];
            return (
              <ToggleChip
                key={k}
                pressed={kinds.includes(k)}
                onPressedChange={() => toggleKind(k)}
                icon={<meta.icon aria-hidden />}
              >
                {meta.label}
              </ToggleChip>
            );
          })}
        </div>
      </OptionSection>

      <OptionSection
        id="pm-difficulty"
        label="Difficulty"
        hint={PRACTICE_DIFFICULTIES[value.difficulty].blurb}
      >
        <Segmented
          aria-labelledby="pm-difficulty"
          fullWidth
          className="sm:max-w-md"
          value={value.difficulty}
          onChange={(difficulty) => onChange({ ...value, difficulty })}
          options={DIFFICULTIES.map((d) => ({ value: d, label: PRACTICE_DIFFICULTIES[d].label }))}
        />
      </OptionSection>

      <OptionSection
        id="pm-topics"
        label="Topics"
        aside={
          picked > 0 ? (
            <button
              type="button"
              onClick={() => onChange({ ...value, topics: [] })}
              className="cursor-pointer rounded-md text-caption font-medium text-accent underline-offset-4 hover:underline"
            >
              Clear {picked}
            </button>
          ) : (
            <span className="text-caption text-fg-subtle">Optional</span>
          )
        }
      >
        <div role="group" aria-labelledby="pm-topics" className="flex flex-wrap gap-2">
          <ToggleChip pressed={picked === 0} onPressedChange={() => onChange({ ...value, topics: [] })}>
            Mix for your role
          </ToggleChip>
          {shown.map((t) => (
            <ToggleChip key={t.id} pressed={topics.includes(t.id)} onPressedChange={() => toggleTopic(t.id)}>
              {t.label}
            </ToggleChip>
          ))}
        </div>

        {groups.length > 0 && (
          <>
            <button
              type="button"
              aria-expanded={more}
              aria-controls="pm-more-topics"
              onClick={() => setMore((m) => !m)}
              className="mt-3 inline-flex cursor-pointer items-center gap-1 rounded-full px-1 text-small font-medium text-fg-muted transition-colors hover:text-fg"
            >
              {more ? "Fewer topics" : "More topics"}
              <ChevronDown className={cn("size-3.5 transition-transform duration-200", more && "rotate-180")} aria-hidden />
            </button>
            <AnimatePresence initial={false}>
              {more && (
                <motion.div
                  id="pm-more-topics"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <div className="mt-3 flex flex-col gap-4 rounded-2xl border border-line bg-surface-2/50 p-4">
                    {groups.map((g) => (
                      <div key={g.group}>
                        <p id={`pm-group-${g.group}`} className="mb-2 text-caption font-medium text-fg-muted">
                          {g.group}
                        </p>
                        <div role="group" aria-labelledby={`pm-group-${g.group}`} className="flex flex-wrap gap-2">
                          {g.topics.map((t) => (
                            <ToggleChip
                              key={t.id}
                              size="sm"
                              pressed={topics.includes(t.id)}
                              onPressedChange={() => toggleTopic(t.id)}
                            >
                              {t.label}
                            </ToggleChip>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </>
        )}
      </OptionSection>

      {kinds.includes("coding") && <LanguageSelect value={language} onChange={onLanguage} />}
    </>
  );
}

// ───────────────────────────── mock interview ─────────────────────────────

function ModeCard({
  mode,
  selected,
  onSelect,
  onKeyNav,
  buttonRef,
}: {
  mode: InterviewMode;
  selected: boolean;
  onSelect: () => void;
  onKeyNav: (e: React.KeyboardEvent) => void;
  buttonRef: (el: HTMLButtonElement | null) => void;
}) {
  const meta = MODE_META[mode];
  const Icon = meta.icon;
  return (
    <button
      ref={buttonRef}
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={selected ? 0 : -1}
      onClick={onSelect}
      onKeyDown={onKeyNav}
      className={cn(
        "group relative flex h-full w-full cursor-pointer items-start gap-4 rounded-2xl border bg-surface p-4 text-left transition-[border-color,box-shadow,transform] duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:flex-col md:gap-0 md:p-5",
        selected
          ? "border-accent shadow-lift ring-4 ring-accent-soft"
          : "border-line shadow-soft hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift",
      )}
    >
      <span className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-xl", meta.tile)}>
        <Icon weight="duotone" className="size-5" aria-hidden />
      </span>
      <span
        aria-hidden
        className={cn(
          "absolute top-4 right-4 inline-flex size-5 items-center justify-center rounded-full border transition-colors md:top-5 md:right-5",
          selected ? "border-accent-solid bg-accent-solid text-white" : "border-line-strong",
        )}
      >
        {selected && <Check weight="bold" className="size-3" />}
      </span>
      <span className="min-w-0 flex-1 pr-7 md:mt-5 md:pr-0">
        <span className="block text-body-lg font-semibold tracking-[-0.02em] text-fg">{INTERVIEW_MODES[mode].label}</span>
        <span className="mt-1 block text-small text-fg-muted">{meta.blurb}</span>
        <span className="mt-3 flex items-center gap-1.5 text-caption font-medium text-fg-muted">
          <Clock className="size-3.5 shrink-0" aria-hidden />
          {meta.expect}
        </span>
      </span>
    </button>
  );
}

/** Timed formats (every timed mode in MODE_META), duration and language. */
export function MockOptions({
  mode,
  onMode,
  duration,
  onDuration,
  language,
  onLanguage,
}: {
  mode: InterviewMode;
  onMode: (m: InterviewMode) => void;
  duration: number;
  onDuration: (d: number) => void;
  language: Language;
  onLanguage: (l: Language) => void;
}) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const n = MOCK_MODES.length;
  const onKeyNav = (e: React.KeyboardEvent, idx: number) => {
    const delta = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const next = (idx + delta + n) % n;
    onMode(MOCK_MODES[next]);
    refs.current[next]?.focus();
  };

  return (
    <>
      <OptionSection id="pm-format" label="Format">
        <div
          role="radiogroup"
          aria-labelledby="pm-format"
          className={cn("grid gap-3", n % 2 === 1 && n > 1 ? "md:grid-cols-3" : "md:grid-cols-2")}
        >
          {MOCK_MODES.map((m, i) => (
            <ModeCard
              key={m}
              mode={m}
              selected={mode === m}
              onSelect={() => onMode(m)}
              onKeyNav={(e) => onKeyNav(e, i)}
              buttonRef={(el) => {
                refs.current[i] = el;
              }}
            />
          ))}
        </div>
      </OptionSection>

      <OptionSection id="pm-duration" label="Duration" hint="The clock starts when you press Begin in the room.">
        <Segmented
          aria-labelledby="pm-duration"
          fullWidth
          className="sm:max-w-sm"
          value={String(duration)}
          onChange={(v) => onDuration(Number(v))}
          options={DURATIONS.map((d) => ({ value: String(d), label: `${d} min` }))}
        />
      </OptionSection>

      {!MODE_META[mode].voiceOnly && <LanguageSelect value={language} onChange={onLanguage} />}
    </>
  );
}
