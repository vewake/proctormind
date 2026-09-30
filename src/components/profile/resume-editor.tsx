"use client";
import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import { Briefcase, FolderSimple, GraduationCap, Plus, Trash2, UserRound, Wrench, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/input";
import type {
  ResumeEducation,
  ResumeExperience,
  ResumeProfile,
  ResumeProject,
  ResumeSkill,
  SkillCategory,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { CATEGORY_LABELS, CATEGORY_ORDER } from "./labels";

/**
 * Controlled editor for a parsed ResumeProfile. Each section is exported on its own (the profile
 * page lays them out as settings sections); `ResumeEditor` stacks them in cards (onboarding).
 * Tags are derived server-side on save, so edits only touch human-facing fields.
 */

type Change = (next: ResumeProfile) => void;

/** Inline-edit field: reads as text but always looks editable (hairline border + surface), firmer on hover. */
const inlineField =
  "-mx-2 w-[calc(100%+1rem)] rounded-lg border border-line bg-surface/80 px-2 py-1 outline-none transition-[border-color,box-shadow,background] duration-150 placeholder:text-fg-subtle hover:border-line-strong hover:bg-surface focus:border-accent focus:bg-surface focus:ring-4 focus:ring-accent-soft";

function splitList(text: string): string[] {
  return text
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// ───────────────────────────── small pieces ─────────────────────────────

/** "+ Add" pill that turns into an inline input. Enter adds (comma-separated OK), Esc cancels. */
function InlineAdd({ label, onAdd, placeholder }: { label: string; onAdd: (values: string[]) => void; placeholder?: string }) {
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState("");
  const commit = (keepOpen: boolean) => {
    const values = splitList(text);
    if (values.length) onAdd(values);
    setText("");
    if (!keepOpen) setOpen(false);
  };
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-dashed border-line-strong px-2.5 text-caption font-medium text-fg-muted transition-colors hover:border-accent hover:text-accent"
      >
        <Plus className="size-3.5" aria-hidden />
        {label}
      </button>
    );
  }
  return (
    <input
      autoFocus
      value={text}
      aria-label={label}
      placeholder={placeholder ?? "Type and press Enter"}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit(true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          setText("");
          setOpen(false);
        }
      }}
      onBlur={() => commit(false)}
      className="h-7 w-44 rounded-full border border-accent bg-surface px-3 text-caption text-fg ring-4 ring-accent-soft outline-none placeholder:text-fg-subtle"
    />
  );
}

function RemovableChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <motion.li
      layout
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.92 }}
      transition={{ duration: 0.16 }}
      className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface py-0.5 pr-0.5 pl-2.5 text-small text-fg shadow-[0_1px_1px_rgb(0_0_0/0.03)]"
    >
      <span className="max-w-[16rem] truncate">{label}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${label}`}
        className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-fg-subtle transition-colors hover:bg-surface-2 hover:text-fg"
      >
        <X className="size-3" />
      </button>
    </motion.li>
  );
}

function ChipList({
  items,
  onChange,
  addLabel,
  ariaLabel,
}: {
  items: string[];
  onChange: (next: string[]) => void;
  addLabel: string;
  ariaLabel: string;
}) {
  return (
    <ul className="flex flex-wrap items-center gap-1.5" aria-label={ariaLabel}>
      <AnimatePresence initial={false}>
        {items.map((t, i) => (
          <RemovableChip key={`${t}-${i}`} label={t} onRemove={() => onChange(items.filter((_, j) => j !== i))} />
        ))}
      </AnimatePresence>
      <li>
        <InlineAdd
          label={addLabel}
          onAdd={(vals) => {
            const seen = new Set(items.map((x) => x.toLowerCase()));
            onChange([...items, ...vals.filter((v) => !seen.has(v.toLowerCase()))]);
          }}
        />
      </li>
    </ul>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-fg-subtle transition-colors hover:bg-danger-soft hover:text-danger-fg"
    >
      <Trash2 className="size-4" />
    </button>
  );
}

function EmptyNote({ children }: { children: React.ReactNode }) {
  return <p className="rounded-2xl border border-dashed border-line px-4 py-5 text-center text-small text-fg-subtle">{children}</p>;
}

/** Focus the newest item's first field after "Add …". */
function useFocusNew(count: number) {
  const ref = React.useRef<HTMLInputElement | null>(null);
  const prev = React.useRef(count);
  React.useEffect(() => {
    if (count > prev.current) ref.current?.focus();
    prev.current = count;
  }, [count]);
  return ref;
}

// ───────────────────────────── sections ─────────────────────────────

export function BasicsEditor({ value, onChange }: { value: ResumeProfile; onChange: Change }) {
  const id = React.useId();
  const set = (k: "name" | "email" | "headline" | "summary", v: string) => onChange({ ...value, [k]: v });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Name" htmlFor={`${id}-name`}>
        <Input id={`${id}-name`} value={value.name ?? ""} onChange={(e) => set("name", e.target.value)} autoComplete="name" />
      </Field>
      <Field label="Email on resume" htmlFor={`${id}-email`}>
        <Input
          id={`${id}-email`}
          type="email"
          value={value.email ?? ""}
          onChange={(e) => set("email", e.target.value)}
          autoComplete="email"
        />
      </Field>
      <Field label="Headline" htmlFor={`${id}-headline`} className="sm:col-span-2">
        <Input
          id={`${id}-headline`}
          value={value.headline ?? ""}
          onChange={(e) => set("headline", e.target.value)}
          placeholder="e.g. Final-year CS student focused on backend systems"
          maxLength={120}
        />
      </Field>
      <Field label="Summary" htmlFor={`${id}-summary`} className="sm:col-span-2">
        <Textarea
          id={`${id}-summary`}
          value={value.summary ?? ""}
          onChange={(e) => set("summary", e.target.value)}
          rows={3}
          maxLength={600}
          className="field-sizing-content"
        />
      </Field>
    </div>
  );
}

export function SkillsEditor({ value, onChange }: { value: ResumeProfile; onChange: Change }) {
  const groups = new Map<SkillCategory, { skill: ResumeSkill; index: number }[]>();
  value.skills.forEach((skill, index) => {
    const list = groups.get(skill.category) ?? [];
    list.push({ skill, index });
    groups.set(skill.category, list);
  });
  const visible = CATEGORY_ORDER.filter((c) => c !== "other" || (groups.get("other")?.length ?? 0) > 0);

  const remove = (index: number) => onChange({ ...value, skills: value.skills.filter((_, i) => i !== index) });
  const add = (category: SkillCategory, names: string[]) => {
    const seen = new Set(value.skills.map((s) => s.name.toLowerCase()));
    const fresh = names
      .filter((n) => n.length <= 48 && !seen.has(n.toLowerCase()))
      .map((name) => ({ name, category, confidence: 0.6 }));
    if (fresh.length) onChange({ ...value, skills: [...value.skills, ...fresh] });
  };

  return (
    <div className="-my-3 divide-y divide-line">
      {visible.map((cat) => {
        const items = (groups.get(cat) ?? []).sort((a, b) => b.skill.confidence - a.skill.confidence);
        return (
          <div key={cat} className="grid gap-2 py-3.5 sm:grid-cols-[168px_minmax(0,1fr)] sm:gap-4">
            <p className="pt-1 text-caption font-medium text-fg-muted">
              {CATEGORY_LABELS[cat]}
              {items.length > 0 && <span className="ml-1.5 text-fg-subtle tabular-nums">{items.length}</span>}
            </p>
            <ul className="flex flex-wrap items-center gap-1.5" aria-label={CATEGORY_LABELS[cat]}>
              <AnimatePresence initial={false}>
                {items.map(({ skill, index }) => (
                  <RemovableChip key={skill.name} label={skill.name} onRemove={() => remove(index)} />
                ))}
              </AnimatePresence>
              <li>
                <InlineAdd
                  label={items.length ? "Add" : `Add ${CATEGORY_LABELS[cat].toLowerCase()}`}
                  placeholder="e.g. GraphQL, Kafka"
                  onAdd={(names) => add(cat, names)}
                />
              </li>
            </ul>
          </div>
        );
      })}
    </div>
  );
}

export function ProjectsEditor({ value, onChange }: { value: ResumeProfile; onChange: Change }) {
  const focusRef = useFocusNew(value.projects.length);
  const setProject = (i: number, patch: Partial<ResumeProject>) =>
    onChange({ ...value, projects: value.projects.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const remove = (i: number) => onChange({ ...value, projects: value.projects.filter((_, j) => j !== i) });
  const add = () =>
    onChange({ ...value, projects: [...value.projects, { name: "", description: "", tech: [], tags: [] }] });

  return (
    <div className="space-y-3">
      {value.projects.length === 0 && <EmptyNote>No projects yet. Add the ones you’d happily talk about for ten minutes.</EmptyNote>}
      <ul className="space-y-3">
        {value.projects.map((p, i) => (
          <li key={i} className="rounded-2xl border border-line bg-surface-2/50 p-4 sm:p-5">
            <div className="flex items-start gap-2">
              <input
                ref={i === value.projects.length - 1 ? focusRef : undefined}
                value={p.name}
                onChange={(e) => setProject(i, { name: e.target.value })}
                placeholder="Project name"
                aria-label="Project name"
                maxLength={80}
                className={cn(inlineField, "text-body-lg font-semibold tracking-[-0.01em]")}
              />
              <RemoveButton label={`Remove project ${p.name || i + 1}`} onClick={() => remove(i)} />
            </div>
            <textarea
              value={p.description}
              onChange={(e) => setProject(i, { description: e.target.value })}
              placeholder="What it does, and the most interesting technical decision"
              aria-label={`Description of ${p.name || "project"}`}
              rows={2}
              maxLength={600}
              className={cn(inlineField, "field-sizing-content mt-1 min-h-14 resize-none text-small leading-relaxed text-fg-muted focus:text-fg")}
            />
            <div className="mt-3">
              <ChipList
                items={p.tech}
                onChange={(tech) => setProject(i, { tech })}
                addLabel="Add tech"
                ariaLabel={`Technologies used in ${p.name || "project"}`}
              />
            </div>
          </li>
        ))}
      </ul>
      <Button type="button" variant="outline" size="sm" onClick={add}>
        <Plus aria-hidden />
        Add project
      </Button>
    </div>
  );
}

export function ExperienceEditor({ value, onChange }: { value: ResumeProfile; onChange: Change }) {
  const focusRef = useFocusNew(value.experience.length);
  const setItem = (i: number, patch: Partial<ResumeExperience>) =>
    onChange({ ...value, experience: value.experience.map((e, j) => (j === i ? { ...e, ...patch } : e)) });
  const remove = (i: number) => onChange({ ...value, experience: value.experience.filter((_, j) => j !== i) });
  const add = () =>
    onChange({ ...value, experience: [...value.experience, { company: "", role: "", highlights: [], tech: [] }] });

  return (
    <div className="space-y-3">
      {value.experience.length === 0 && <EmptyNote>No work experience listed — that’s fine for students and new grads.</EmptyNote>}
      <ul className="space-y-3">
        {value.experience.map((e, i) => (
          <li key={i} className="rounded-2xl border border-line bg-surface-2/50 p-4 sm:p-5">
            <div className="flex items-start gap-2">
              <div className="grid min-w-0 flex-1 gap-x-4 sm:grid-cols-2">
                <input
                  ref={i === value.experience.length - 1 ? focusRef : undefined}
                  value={e.role}
                  onChange={(ev) => setItem(i, { role: ev.target.value })}
                  placeholder="Role"
                  aria-label="Role"
                  maxLength={80}
                  className={cn(inlineField, "text-body-lg font-semibold tracking-[-0.01em]")}
                />
                <input
                  value={e.company}
                  onChange={(ev) => setItem(i, { company: ev.target.value })}
                  placeholder="Company"
                  aria-label={`Company for ${e.role || "role"}`}
                  maxLength={80}
                  className={cn(inlineField, "text-body text-fg-muted focus:text-fg")}
                />
              </div>
              <RemoveButton label={`Remove ${e.role || "role"} at ${e.company || "company"}`} onClick={() => remove(i)} />
            </div>
            <div className="mt-1 flex items-center gap-2 text-small text-fg-muted">
              <input
                value={e.start ?? ""}
                onChange={(ev) => setItem(i, { start: ev.target.value })}
                placeholder="Start"
                aria-label="Start date"
                maxLength={24}
                className={cn(inlineField, "mx-0 w-28 text-small")}
              />
              <span aria-hidden>–</span>
              <input
                value={e.end ?? ""}
                onChange={(ev) => setItem(i, { end: ev.target.value })}
                placeholder="End or Present"
                aria-label="End date"
                maxLength={24}
                className={cn(inlineField, "mx-0 w-32 text-small")}
              />
            </div>
            <textarea
              value={e.highlights.join("\n")}
              onChange={(ev) => setItem(i, { highlights: ev.target.value.split("\n") })}
              placeholder="Highlights — one per line"
              aria-label={`Highlights at ${e.company || "company"}, one per line`}
              rows={3}
              className={cn(inlineField, "field-sizing-content mt-2 min-h-16 resize-none text-small leading-relaxed text-fg-muted focus:text-fg")}
            />
            <div className="mt-3">
              <ChipList
                items={e.tech}
                onChange={(tech) => setItem(i, { tech })}
                addLabel="Add tech"
                ariaLabel={`Technologies used at ${e.company || "company"}`}
              />
            </div>
          </li>
        ))}
      </ul>
      <Button type="button" variant="outline" size="sm" onClick={add}>
        <Plus aria-hidden />
        Add experience
      </Button>
    </div>
  );
}

export function EducationEditor({ value, onChange }: { value: ResumeProfile; onChange: Change }) {
  const focusRef = useFocusNew(value.education.length);
  const setItem = (i: number, patch: Partial<ResumeEducation>) =>
    onChange({ ...value, education: value.education.map((e, j) => (j === i ? { ...e, ...patch } : e)) });
  const remove = (i: number) => onChange({ ...value, education: value.education.filter((_, j) => j !== i) });
  const add = () => onChange({ ...value, education: [...value.education, { institution: "" }] });

  return (
    <div className="space-y-3">
      {value.education.length === 0 && <EmptyNote>No education listed.</EmptyNote>}
      <ul className="space-y-3">
        {value.education.map((e, i) => (
          <li key={i} className="rounded-2xl border border-line bg-surface-2/50 p-4 sm:p-5">
            <div className="flex items-start gap-2">
              <input
                ref={i === value.education.length - 1 ? focusRef : undefined}
                value={e.institution}
                onChange={(ev) => setItem(i, { institution: ev.target.value })}
                placeholder="Institution"
                aria-label="Institution"
                maxLength={100}
                className={cn(inlineField, "text-body-lg font-semibold tracking-[-0.01em]")}
              />
              <RemoveButton label={`Remove ${e.institution || "education entry"}`} onClick={() => remove(i)} />
            </div>
            <div className="mt-1 grid gap-x-4 text-small text-fg-muted sm:grid-cols-[1fr_1.4fr_0.8fr]">
              <input
                value={e.degree ?? ""}
                onChange={(ev) => setItem(i, { degree: ev.target.value })}
                placeholder="Degree"
                aria-label="Degree"
                maxLength={80}
                className={cn(inlineField, "focus:text-fg")}
              />
              <input
                value={e.field ?? ""}
                onChange={(ev) => setItem(i, { field: ev.target.value })}
                placeholder="Field of study"
                aria-label="Field of study"
                maxLength={80}
                className={cn(inlineField, "focus:text-fg")}
              />
              <input
                value={e.year ?? ""}
                onChange={(ev) => setItem(i, { year: ev.target.value })}
                placeholder="Year"
                aria-label="Graduation year"
                maxLength={24}
                className={cn(inlineField, "focus:text-fg")}
              />
            </div>
          </li>
        ))}
      </ul>
      <Button type="button" variant="outline" size="sm" onClick={add}>
        <Plus aria-hidden />
        Add education
      </Button>
    </div>
  );
}

// ───────────────────────────── stacked editor (onboarding) ─────────────────────────────

export function EditorCard({
  icon,
  title,
  count,
  children,
  className,
}: {
  icon: React.ReactNode;
  title: string;
  count?: number;
  children: React.ReactNode;
  className?: string;
}) {
  const id = React.useId();
  return (
    <Card className={cn("p-5 sm:p-6", className)}>
      <section aria-labelledby={id}>
        <header className="mb-5 flex items-center gap-3">
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-fg-muted ring-1 ring-line">
            {icon}
          </span>
          <h3 id={id} className="flex items-center gap-2 text-body-lg font-semibold tracking-[-0.01em]">
            {title}
            {count !== undefined && (
              <span className="rounded-full bg-surface-2 px-2 text-caption font-medium text-fg-muted tabular-nums">{count}</span>
            )}
          </h3>
        </header>
        {children}
      </section>
    </Card>
  );
}

export function ResumeEditor({ value, onChange }: { value: ResumeProfile; onChange: Change }) {
  return (
    <div className="space-y-4">
      <EditorCard icon={<UserRound className="size-4" aria-hidden />} title="Basics">
        <BasicsEditor value={value} onChange={onChange} />
      </EditorCard>
      <EditorCard icon={<Wrench className="size-4" aria-hidden />} title="Skills" count={value.skills.length}>
        <SkillsEditor value={value} onChange={onChange} />
      </EditorCard>
      <EditorCard icon={<FolderSimple className="size-4" aria-hidden />} title="Projects" count={value.projects.length}>
        <ProjectsEditor value={value} onChange={onChange} />
      </EditorCard>
      <EditorCard icon={<Briefcase className="size-4" aria-hidden />} title="Experience" count={value.experience.length}>
        <ExperienceEditor value={value} onChange={onChange} />
      </EditorCard>
      <EditorCard icon={<GraduationCap className="size-4" aria-hidden />} title="Education" count={value.education.length}>
        <EducationEditor value={value} onChange={onChange} />
      </EditorCard>
    </div>
  );
}

/** Drop empty rows and blank highlight lines before saving. */
export function cleanForSave(r: ResumeProfile): ResumeProfile {
  return {
    ...r,
    projects: r.projects.filter((p) => p.name.trim() || p.description.trim()),
    experience: r.experience
      .map((e) => ({ ...e, highlights: e.highlights.map((h) => h.trim()).filter(Boolean) }))
      .filter((e) => e.company.trim() || e.role.trim()),
    education: r.education.filter((e) => e.institution.trim() || e.degree?.trim()),
  };
}
