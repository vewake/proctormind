"use client";
import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, CircleAlert, FileText, LockKeyhole, RotateCcw } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { ParseResult, ResumeParsing } from "@/components/profile/resume-parsing";
import { ResumeDropzone } from "@/components/profile/resume-dropzone";
import { useResumeUpload } from "@/components/profile/use-resume-upload";
import type { ProfileView } from "@/lib/types";
import { StepActions, StepHeader } from "./step-shell";

const fade = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -8 },
  transition: { duration: 0.25, ease: [0.22, 1, 0.36, 1] as const },
};

export function StepResume({
  profile,
  aiParsing,
  onParsed,
  onReview,
  onSkip,
  onBack,
  headingRef,
}: {
  profile: ProfileView;
  aiParsing: boolean;
  onParsed: (p: ProfileView) => void;
  onReview: () => void;
  onSkip: () => void;
  onBack: () => void;
  headingRef: React.Ref<HTMLHeadingElement>;
}) {
  const { state, uploadFile, startSample, reset } = useResumeUpload({ onDone: onParsed });
  const reviewRef = React.useRef<HTMLButtonElement>(null);
  const busy = state.phase === "uploading" || state.phase === "reading";
  const done = state.phase === "done" && state.profile?.resume;
  const existing = state.phase === "idle" && profile.resume ? profile : null;

  React.useEffect(() => {
    if (done) reviewRef.current?.focus();
  }, [done]);

  return (
    <div>
      <StepHeader
        index={1}
        headingRef={headingRef}
        title="Add your resume"
        lead="Optional, but it lets your interviewer ask about your own projects."
      />

      <AnimatePresence mode="wait" initial={false}>
        {busy ? (
          <motion.div key="busy" {...fade}>
            <ResumeParsing
              phase={state.phase === "uploading" ? "uploading" : "reading"}
              progress={state.progress}
              fileName={state.fileName}
              fileSize={state.fileSize}
              sample={state.sample}
            />
          </motion.div>
        ) : done && state.profile?.resume ? (
          <motion.div key="done" {...fade}>
            <ParseResult
              resume={state.profile.resume}
              fileName={state.sample ? "Sample resume (fictional)" : state.fileName}
            >
              <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:items-center">
                <Button ref={reviewRef} size="lg" variant="contrast" onClick={onReview} className="w-full sm:w-auto">
                  Review what we found
                  <ArrowRight aria-hidden />
                </Button>
                <Button variant="ghost" onClick={reset} className="w-full sm:w-auto">
                  <RotateCcw aria-hidden />
                  Use a different file
                </Button>
              </div>
            </ParseResult>
          </motion.div>
        ) : (
          <motion.div key="pick" {...fade} className="space-y-4">
            {state.phase === "error" && state.error && (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-2xl bg-danger-soft px-4 py-3.5 text-small leading-snug text-danger-fg"
              >
                <CircleAlert className="mt-px size-4 shrink-0" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{state.fileName ? `Couldn't use “${state.fileName}”` : "Upload failed"}</p>
                  <p className="mt-0.5 opacity-90">{state.error}</p>
                </div>
              </div>
            )}

            {existing?.resume && (
              <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-soft sm:flex-row sm:items-center">
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                  <FileText weight="duotone" className="size-[22px]" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-caption text-fg-subtle">Resume on file</p>
                  <p className="truncate text-body font-medium">{existing.resumeFileName ?? "Your resume"}</p>
                </div>
                <Button variant="secondary" size="sm" onClick={onReview} className="self-start sm:self-auto">
                  Keep this one
                  <ArrowRight aria-hidden />
                </Button>
              </div>
            )}

            <ResumeDropzone onFile={uploadFile} acceptImages={aiParsing} />

            <div className="flex flex-col items-center gap-3 pt-2 sm:flex-row sm:justify-between">
              <p className="flex items-center gap-1.5 text-caption text-fg-subtle">
                <LockKeyhole className="size-3.5 shrink-0" aria-hidden />
                Saved to your profile. Replace or edit it any time.
              </p>
              <Button variant="secondary" size="sm" onClick={startSample}>
                <FileText aria-hidden />
                Try a sample resume
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <StepActions>
        <Button variant="ghost" onClick={onBack} disabled={busy} className="w-full sm:w-auto">
          <ArrowLeft aria-hidden />
          Back
        </Button>
        {!done && (
          <Button variant="link" onClick={onSkip} disabled={busy} className="self-center text-fg-muted hover:text-fg">
            Skip for now — I’ll add it later
          </Button>
        )}
      </StepActions>
    </div>
  );
}
