"use client";
import * as React from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { CircleAlert, FileText, RefreshCw, RotateCcw } from "@/components/icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { PageHeader } from "@/components/ui/page-title";
import { Select } from "@/components/ui/select";
import { ApiError, api } from "@/lib/api";
import {
  EXPERIENCE_LEVELS,
  LANGUAGE_LABELS,
  LANGUAGES,
  type ExperienceLevel,
  type Language,
  type ProfileView,
  type ResumeProfile,
} from "@/lib/types";
import { cn, formatRelative } from "@/lib/utils";
import { FocusAreas } from "./focus-areas";
import { LEVEL_HINTS, formatBytes } from "./labels";
import {
  BasicsEditor,
  EducationEditor,
  ExperienceEditor,
  ProjectsEditor,
  SkillsEditor,
  cleanForSave,
} from "./resume-editor";
import { ResumeDropzone } from "./resume-dropzone";
import { ResumeParsing } from "./resume-parsing";
import { RolePresetPicker, RoleTitleField, pickPreset, roleBody, type RoleDraft } from "./role-picker";
import { useResumeUpload, type UploadState } from "./use-resume-upload";
import { UsageMeter } from "@/components/usage/usage-meter";

function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.status >= 500 ? "Something went wrong on our side. Please try again." : err.message;
  return "We couldn't reach ProctorMind. Check your connection and try again.";
}

const putProfile = (body: Record<string, unknown>) =>
  api<{ profile: ProfileView }>("/api/profile", { method: "PUT", body });

// ───────────────────────────── layout ─────────────────────────────

interface SectionDef {
  id: string;
  title: string;
  description: string;
}

const SECTIONS = {
  preferences: {
    id: "preferences",
    title: "Interview preferences",
    description: "Your role and level decide which questions you get and how your interviewer pitches them.",
  },
  resume: { id: "resume", title: "Resume", description: "Lets your interviewer ask about your own projects." },
  focus: { id: "focus", title: "Focus areas", description: "What we probe harder, from your resume and your role." },
  usage: { id: "usage", title: "Daily allowance", description: "What you can still use today. It refreshes every 24 hours." },
  basics: { id: "basics", title: "Basics", description: "How you're introduced at the start of a session." },
  skills: { id: "skills", title: "Skills", description: "Used to pick topics and follow-up questions." },
  projects: { id: "projects", title: "Projects", description: "The ones you'd happily talk about for ten minutes." },
  experience: { id: "experience", title: "Experience", description: "Roles, dates and what you shipped." },
  education: { id: "education", title: "Education", description: "Degree, field of study and year." },
} satisfies Record<string, SectionDef>;

function SettingsSection({ def, children }: { def: SectionDef; children: React.ReactNode }) {
  const headingId = `${def.id}-title`;
  return (
    <section
      id={def.id}
      aria-labelledby={headingId}
      className="grid scroll-mt-32 gap-4 border-t border-line py-8 sm:py-10 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-12"
    >
      <div>
        <h2 id={headingId} className="text-body-lg font-semibold tracking-[-0.015em] text-fg">
          {def.title}
        </h2>
        <p className="mt-1 max-w-sm text-small text-pretty text-fg-muted">{def.description}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** Sticky in-page navigation; highlights the section in view. */
function SubNav({ sections }: { sections: SectionDef[] }) {
  const [active, setActive] = React.useState(sections[0]?.id);
  const ids = sections.map((s) => s.id).join(",");

  React.useEffect(() => {
    const els = ids
      .split(",")
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el != null);
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: "-128px 0px -55% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [ids]);

  return (
    <nav
      aria-label="Profile sections"
      className="glass-strong sticky top-16 z-30 -mx-4 border-b border-line px-4 sm:-mx-6 sm:px-6"
    >
      <ul className="no-scrollbar -mx-1 flex gap-1 overflow-x-auto py-2">
        {sections.map((s) => (
          <li key={s.id} className="shrink-0">
            <a
              href={`#${s.id}`}
              aria-current={active === s.id ? "location" : undefined}
              onClick={() => setActive(s.id)}
              className={cn(
                "inline-flex h-8 items-center rounded-full px-3 text-small font-medium whitespace-nowrap transition-colors",
                active === s.id ? "bg-surface-2 text-fg ring-1 ring-line" : "text-fg-muted hover:text-fg",
              )}
            >
              {s.title === "Interview preferences" ? "Preferences" : s.title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// ───────────────────────────── preferences ─────────────────────────────

interface Prefs {
  role: RoleDraft;
  experienceLevel: ExperienceLevel;
  preferredLanguage: Language;
}

const prefsOf = (p: ProfileView): Prefs => ({
  role: { roleId: p.roleId, targetRole: p.targetRole },
  experienceLevel: p.experienceLevel,
  preferredLanguage: p.preferredLanguage,
});

function PreferencesCard({ prefs, onChange }: { prefs: Prefs; onChange: (p: Prefs) => void }) {
  return (
    <Card className="space-y-7 p-5 sm:p-6">
      <RolePresetPicker
        legend="Role"
        description="Sets the mix of coding, multiple-choice and spoken questions, and the topics offered first."
        value={prefs.role.roleId}
        onChange={(roleId) => onChange({ ...prefs, role: pickPreset(prefs.role, roleId) })}
      />
      <RoleTitleField
        id="profile-role-title"
        roleId={prefs.role.roleId}
        value={prefs.role.targetRole}
        onChange={(targetRole) => onChange({ ...prefs, role: { ...prefs.role, targetRole } })}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <span className="text-small font-medium text-fg">Experience level</span>
          <Select<ExperienceLevel>
            aria-label="Experience level"
            value={prefs.experienceLevel}
            onValueChange={(experienceLevel) => onChange({ ...prefs, experienceLevel })}
            options={(Object.keys(EXPERIENCE_LEVELS) as ExperienceLevel[]).map((l) => ({
              value: l,
              label: EXPERIENCE_LEVELS[l],
              description: LEVEL_HINTS[l],
            }))}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-small font-medium text-fg">Preferred coding language</span>
          <Select<Language>
            aria-label="Preferred coding language"
            value={prefs.preferredLanguage}
            onValueChange={(preferredLanguage) => onChange({ ...prefs, preferredLanguage })}
            options={LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_LABELS[l] }))}
          />
        </div>
      </div>
    </Card>
  );
}

// ───────────────────────────── resume file ─────────────────────────────

function UploadError({ state }: { state: UploadState }) {
  if (state.phase !== "error" || !state.error) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-2xl bg-danger-soft px-4 py-3 text-small leading-snug text-danger-fg"
    >
      <CircleAlert className="mt-px size-4 shrink-0" aria-hidden />
      <div className="min-w-0">
        <p className="font-medium">{state.fileName ? `Couldn't use “${state.fileName}”` : "Upload failed"}</p>
        <p className="mt-0.5 opacity-90">{state.error}</p>
      </div>
    </div>
  );
}

function ResumeCard({
  profile,
  aiParsing,
  onReplaced,
}: {
  profile: ProfileView;
  aiParsing: boolean;
  onReplaced: (p: ProfileView) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [staged, setStaged] = React.useState<File | "sample" | null>(null);
  const { state, uploadFile, startSample, reset } = useResumeUpload({
    onDone: (p) => {
      onReplaced(p);
      setOpen(false);
      setStaged(null);
      const r = p.resume;
      toast.success("Resume updated", {
        description: r ? `Found ${r.skills.length} skills and ${r.projects.length} projects.` : undefined,
      });
    },
  });
  const busy = state.phase === "uploading" || state.phase === "reading";
  const resume = profile.resume;

  const start = (what: File | "sample") => (what === "sample" ? startSample() : uploadFile(what));

  // no resume yet: upload inline, no confirmation needed
  if (!resume) {
    return (
      <Card className="space-y-4 p-5 sm:p-6">
        {busy ? (
          <ResumeParsing
            phase={state.phase === "uploading" ? "uploading" : "reading"}
            progress={state.progress}
            fileName={state.fileName}
            fileSize={state.fileSize}
            sample={state.sample}
            className="border-0 p-0 shadow-none sm:p-0"
          />
        ) : (
          <>
            <UploadError state={state} />
            <ResumeDropzone onFile={(f) => start(f)} acceptImages={aiParsing} compact />
            <div className="flex justify-end">
              <Button variant="secondary" size="sm" onClick={() => start("sample")}>
                <FileText aria-hidden />
                Try a sample resume
              </Button>
            </div>
          </>
        )}
      </Card>
    );
  }

  return (
    <>
      <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:p-6">
        <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <FileText weight="duotone" className="size-6" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-body-lg font-medium text-fg">{profile.resumeFileName ?? "Your resume"}</p>
          <p className="mt-0.5 text-caption text-fg-subtle">Updated {formatRelative(profile.updatedAt)}</p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            reset();
            setStaged(null);
            setOpen(true);
          }}
        >
          <RefreshCw aria-hidden />
          Replace
        </Button>
      </Card>

      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent
          title="Replace your resume"
          description="This replaces your current resume details, including any edits."
          className="max-w-xl"
          hideClose={busy}
        >
          {busy ? (
            <ResumeParsing
              phase={state.phase === "uploading" ? "uploading" : "reading"}
              progress={state.progress}
              fileName={state.fileName}
              fileSize={state.fileSize}
              sample={state.sample}
              className="border-0 p-0 shadow-none sm:p-0"
            />
          ) : staged ? (
            <div className="space-y-5">
              <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface-2/60 p-3.5">
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface text-fg-muted ring-1 ring-line">
                  <FileText className="size-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body font-medium">
                    {staged === "sample" ? "Sample resume (fictional)" : staged.name}
                  </p>
                  {staged !== "sample" && <p className="text-caption text-fg-subtle">{formatBytes(staged.size)}</p>}
                </div>
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button variant="ghost" onClick={() => setStaged(null)}>
                  Choose another
                </Button>
                <Button variant="primary" onClick={() => start(staged)} autoFocus>
                  Replace profile
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <UploadError state={state} />
              <ResumeDropzone onFile={(f) => setStaged(f)} acceptImages={aiParsing} compact />
              <div className="flex justify-end">
                <Button variant="link" size="sm" onClick={() => setStaged("sample")}>
                  Use the sample resume instead
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

// ───────────────────────────── page ─────────────────────────────

function DetailsCard({ children }: { children: React.ReactNode }) {
  return <Card className="p-5 sm:p-6">{children}</Card>;
}

/**
 * Profile: preferences (role preset + title, level, language), resume, focus areas and the editable resume
 * details. Everything editable saves through ONE floating bar.
 */
export function ProfileSettings({ initialProfile, aiParsing }: { initialProfile: ProfileView; aiParsing: boolean }) {
  const [profile, setProfile] = React.useState(initialProfile);
  const [prefs, setPrefs] = React.useState<Prefs>(() => prefsOf(initialProfile));
  const [draft, setDraft] = React.useState<ResumeProfile | null>(initialProfile.resume);
  const [saving, setSaving] = React.useState(false);

  const saved = prefsOf(profile);
  const roleDirty =
    prefs.role.roleId !== saved.role.roleId || roleBody(prefs.role).targetRole !== saved.role.targetRole.trim();
  const prefsDirty =
    roleDirty ||
    prefs.experienceLevel !== saved.experienceLevel ||
    prefs.preferredLanguage !== saved.preferredLanguage;
  const resumeDirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(profile.resume);
  const dirty = prefsDirty || resumeDirty;

  React.useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const replaced = (p: ProfileView) => {
    setProfile(p);
    setDraft(p.resume);
  };

  const discard = () => {
    setPrefs(prefsOf(profile));
    setDraft(profile.resume);
  };

  const save = async () => {
    const body: Record<string, unknown> = {};
    if (roleDirty) Object.assign(body, roleBody(prefs.role));
    if (prefs.experienceLevel !== saved.experienceLevel) body.experienceLevel = prefs.experienceLevel;
    if (prefs.preferredLanguage !== saved.preferredLanguage) body.preferredLanguage = prefs.preferredLanguage;
    if (resumeDirty && draft) body.resume = cleanForSave(draft);
    setSaving(true);
    try {
      const { profile: next } = await putProfile(body);
      setProfile(next);
      setPrefs(prefsOf(next));
      setDraft(next.resume);
      toast.success("Profile saved", { description: "Changes apply to your next session." });
    } catch (err) {
      toast.error("Couldn't save your changes", { description: errorText(err) });
    } finally {
      setSaving(false);
    }
  };

  const sections: SectionDef[] = [
    SECTIONS.preferences,
    SECTIONS.resume,
    SECTIONS.focus,
    SECTIONS.usage,
    ...(draft ? [SECTIONS.basics, SECTIONS.skills, SECTIONS.projects, SECTIONS.experience, SECTIONS.education] : []),
  ];

  return (
    <div className="pb-28">
      <PageHeader
        className="pb-6 sm:pb-8"
        title="Profile"
        description="What you're preparing for and what you've built. Changes apply to your next session."
        actions={
          <Button asChild variant="secondary" size="sm">
            <Link href="/onboarding?redo=1">
              <RotateCcw aria-hidden />
              Redo setup
            </Link>
          </Button>
        }
      />

      <SubNav sections={sections} />

      <SettingsSection def={SECTIONS.preferences}>
        <PreferencesCard prefs={prefs} onChange={setPrefs} />
      </SettingsSection>

      <SettingsSection def={SECTIONS.resume}>
        <ResumeCard profile={profile} aiParsing={aiParsing} onReplaced={replaced} />
      </SettingsSection>

      <SettingsSection def={SECTIONS.focus}>
        <Card className="p-5 sm:p-6">
          <FocusAreas focusAreas={profile.focusAreas} resumeTags={profile.resume?.tags ?? []} />
        </Card>
      </SettingsSection>

      <SettingsSection def={SECTIONS.usage}>
        <UsageMeter headingAs="h3" />
      </SettingsSection>

      {draft && (
        <>
          <SettingsSection def={SECTIONS.basics}>
            <DetailsCard>
              <BasicsEditor value={draft} onChange={setDraft} />
            </DetailsCard>
          </SettingsSection>
          <SettingsSection def={SECTIONS.skills}>
            <DetailsCard>
              <SkillsEditor value={draft} onChange={setDraft} />
            </DetailsCard>
          </SettingsSection>
          <SettingsSection def={SECTIONS.projects}>
            <ProjectsEditor value={draft} onChange={setDraft} />
          </SettingsSection>
          <SettingsSection def={SECTIONS.experience}>
            <ExperienceEditor value={draft} onChange={setDraft} />
          </SettingsSection>
          <SettingsSection def={SECTIONS.education}>
            <EducationEditor value={draft} onChange={setDraft} />
          </SettingsSection>
        </>
      )}

      <AnimatePresence>
        {dirty && (
          <motion.div
            initial={{ y: 24, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 24, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 pb-[env(safe-area-inset-bottom)]"
          >
            <div
              role="region"
              aria-label="Unsaved changes"
              className="glass-strong pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-full border border-line py-1.5 pr-1.5 pl-5 shadow-float"
            >
              <p className="min-w-0 flex-1 truncate text-small font-medium text-fg">Unsaved changes</p>
              <Button variant="ghost" size="sm" onClick={discard} disabled={saving}>
                Discard
              </Button>
              <Button size="sm" onClick={() => void save()} loading={saving}>
                Save changes
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
