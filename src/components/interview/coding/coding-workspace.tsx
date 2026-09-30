"use client";
import * as React from "react";
import { toast } from "sonner";
import { CloudOff, Lock, PaperPlaneRight, Play, RotateCcw } from "@/components/icons";
import {
  LANGUAGES,
  LANGUAGE_LABELS,
  type InterviewItemView,
  type Language,
  type PublicCodingContent,
  type RunResult,
} from "@/lib/types";
import { Button, Select, Tooltip } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { DraftStatus, SessionController } from "../session-controller";
import { useSession } from "../use-interview-session";
import { isTypingTarget, useIsMac } from "../hooks";
import { isPracticeSession, NextButton } from "../item-common";
import { ConfirmSheet } from "../confirm-sheet";
import { useRoomBus } from "../room-bus";
import { CodeEditor, type CodeEditorHandle } from "./code-editor";
import { ConsoleDrawer, type ConsoleTab } from "./console-drawer";
import { ProblemPanel } from "./problem-panel";

type Drafts = Record<Language, string>;

const localKey = (interviewId: string, itemId: string) => `pm-code:${interviewId}:${itemId}`;

function initialDrafts(
  interviewId: string,
  item: InterviewItemView,
  content: PublicCodingContent,
  preferred: Language,
  languages: Language[],
): { language: Language; drafts: Drafts } {
  const drafts = {} as Drafts;
  for (const l of LANGUAGES) drafts[l] = content.starterCode[l] ?? "";
  let language: Language = languages.includes(preferred) ? preferred : (languages[0] ?? "python");
  let serverLanguage: Language | null = null;
  if (item.draft?.kind === "coding" && languages.includes(item.draft.language)) {
    drafts[item.draft.language] = item.draft.code;
    serverLanguage = item.draft.language;
    language = item.draft.language;
  }
  // this browser's per-language drafts are at least as fresh as the (debounced) server draft
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(localKey(interviewId, item.id));
      if (raw) {
        const saved = JSON.parse(raw) as { language?: string; drafts?: Partial<Record<string, unknown>> };
        for (const l of languages) {
          const code = saved.drafts?.[l];
          if (typeof code === "string") drafts[l] = code;
        }
        if (!serverLanguage && saved.language && (languages as string[]).includes(saved.language)) {
          language = saved.language as Language;
        }
      }
    } catch {}
  }
  return { language, drafts };
}

/** Only speaks up when a draft couldn't be saved; saving itself is silent. */
function SaveIndicator({ status }: { status: DraftStatus }) {
  return (
    <span className="hidden items-center gap-1.5 text-caption text-warning-fg sm:inline-flex" aria-live="polite" role="status">
      {status === "error" && (
        <>
          <CloudOff className="size-4" /> Not saved
        </>
      )}
    </span>
  );
}

export function CodingWorkspace({
  ctl,
  item,
  content,
  mobilePane,
}: {
  ctl: SessionController;
  item: InterviewItemView;
  content: PublicCodingContent;
  /** below lg: which pane is visible */
  mobilePane: "problem" | "code";
}) {
  const running = useSession(ctl, (s) => s.running);
  const submitting = useSession(ctl, (s) => s.submitting);
  const evaluation = useSession(ctl, (s) => s.evaluation);
  const draftStatus = useSession(ctl, (s) => s.draftStatus);
  const begun = useSession(ctl, (s) => s.begun);
  const isMac = useIsMac();
  const mod = isMac ? "⌘" : "Ctrl";

  const runnerUnavailable = ctl.initial.capabilities.runner === "unavailable";
  const practice = isPracticeSession(ctl);
  /** locked for good (mock submit, or moved past); in practice the item stays open after a submit */
  const submitted = item.status !== "active";
  const codingEval = evaluation?.kind === "coding" ? evaluation : null;
  const retry = practice && !submitted && codingEval !== null;

  const languages = React.useMemo(
    () => LANGUAGES.filter((l) => typeof content.starterCode[l] === "string"),
    [content.starterCode],
  );
  const [init] = React.useState(() =>
    initialDrafts(ctl.id, item, content, ctl.initial.preferredLanguage, languages),
  );
  const draftsRef = React.useRef<Drafts>(init.drafts);
  const [language, setLanguage] = React.useState<Language>(init.language);
  const [seed, setSeed] = React.useState(init.drafts[init.language]);
  const [dirty, setDirty] = React.useState(init.drafts[init.language] !== (content.starterCode[init.language] ?? ""));
  const editorHandle = React.useRef<CodeEditorHandle>(null);
  const persistTimer = React.useRef<number | null>(null);

  const [runResult, setRunResult] = React.useState<RunResult | null>(null);
  const [runKey, setRunKey] = React.useState(0);
  const [customInput, setCustomInput] = React.useState(content.examples[0]?.input ?? "");
  const [customResult, setCustomResult] = React.useState<RunResult | null>(null);
  const showSubmission = submitted || codingEval !== null;
  const [drawerOpen, setDrawerOpen] = React.useState(showSubmission);
  const [tab, setTab] = React.useState<ConsoleTab>(showSubmission ? "submission" : "results");
  const [drawerHeight, setDrawerHeight] = React.useState(showSubmission ? 200 : 260);
  const [confirmSubmit, setConfirmSubmit] = React.useState(false);
  const [confirmReset, setConfirmReset] = React.useState(false);

  // tell the session which code is on screen (sent with every interviewer turn)
  React.useEffect(() => {
    ctl.setCode(language, draftsRef.current[language], false);
  }, [ctl, language]);

  React.useEffect(
    () => () => {
      if (persistTimer.current != null) window.clearTimeout(persistTimer.current);
    },
    [],
  );

  const persistLocal = React.useCallback(
    (lang: Language) => {
      if (persistTimer.current != null) window.clearTimeout(persistTimer.current);
      persistTimer.current = window.setTimeout(() => {
        try {
          window.localStorage.setItem(
            localKey(ctl.id, item.id),
            JSON.stringify({ language: lang, drafts: draftsRef.current }),
          );
        } catch {}
      }, 600);
    },
    [ctl.id, item.id],
  );

  // the confirm banner ("Skip this question?") can offer "Submit & move on" with what's in the editor
  const bus = useRoomBus();
  const languageRef = React.useRef(language);
  React.useLayoutEffect(() => {
    languageRef.current = language;
  }, [language]);
  const submitAndNext = React.useCallback(async () => {
    const lang = languageRef.current;
    const res = await ctl.submit({ kind: "coding", language: lang, code: draftsRef.current[lang] }, { silent: true });
    if (res) await ctl.next();
  }, [ctl]);
  React.useEffect(() => {
    bus?.setCoding({ itemId: item.id, edited: dirty && !submitted, submitAndNext });
  }, [bus, item.id, dirty, submitted, submitAndNext]);
  React.useEffect(() => () => bus?.setCoding(null), [bus]);

  const onChange = (value: string) => {
    draftsRef.current = { ...draftsRef.current, [language]: value };
    ctl.setCode(language, value, true);
    if (!submitted) ctl.saveDraft(item.id, { kind: "coding", language, code: value });
    setDirty(value !== (content.starterCode[language] ?? ""));
    persistLocal(language);
  };

  const switchLanguage = (next: Language) => {
    if (next === language || submitted) return;
    const wasDirty = dirty;
    const prev = language;
    const code = draftsRef.current[next];
    setLanguage(next);
    setSeed(code);
    setDirty(code !== (content.starterCode[next] ?? ""));
    ctl.saveDraft(item.id, { kind: "coding", language: next, code });
    persistLocal(next);
    if (wasDirty) {
      toast.message(`Switched to ${LANGUAGE_LABELS[next]}`, {
        description: `Your ${LANGUAGE_LABELS[prev]} draft is kept — switch back any time to restore it.`,
      });
    }
  };

  const doReset = () => {
    const starter = content.starterCode[language] ?? "";
    editorHandle.current?.replaceAll(starter);
  };

  const run = async () => {
    if (submitted || running || runnerUnavailable) return;
    setDrawerOpen(true);
    setTab("results");
    const result = await ctl.run({ language, code: draftsRef.current[language] });
    if (result) {
      setRunResult(result);
      setRunKey((k) => k + 1);
    }
  };

  const runCustom = async () => {
    if (submitted || running || runnerUnavailable) return;
    setDrawerOpen(true);
    setTab("custom");
    const result = await ctl.run({ language, code: draftsRef.current[language], customInput });
    if (result) setCustomResult(result);
  };

  const requestSubmit = () => {
    if (submitted || submitting || !begun) return;
    // practice keeps the question open after a submit (retry, hints), so there's nothing to confirm
    if (practice) return void doSubmit();
    setConfirmSubmit(true);
  };

  const doSubmit = async () => {
    const res = await ctl.submit({ kind: "coding", language, code: draftsRef.current[language] });
    if (res) {
      setDrawerOpen(true);
      setTab("submission");
      setDrawerHeight(200);
    }
  };

  const onLargePaste = (chars: number) => {
    ctl.reportProctor("paste", `${chars} characters pasted into the editor`);
  };

  // global shortcuts when focus is outside Monaco (Monaco registers its own commands)
  const shortcutRef = React.useRef({ run, requestSubmit });
  React.useLayoutEffect(() => {
    shortcutRef.current = { run, requestSubmit };
  });
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const target = e.target;
      if (target instanceof HTMLElement && target.closest(".monaco-editor")) return;
      if (target instanceof HTMLElement && target.closest("[role=dialog]")) return;
      if (e.key === "'") {
        e.preventDefault();
        void shortcutRef.current.run();
      } else if (e.key === "Enter" && !isTypingTarget(target)) {
        e.preventDefault();
        shortcutRef.current.requestSubmit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const langOptions = languages.map((l) => ({ value: l, label: LANGUAGE_LABELS[l] }));

  return (
    <div className="flex h-full min-h-0">
      <ProblemPanel
        ctl={ctl}
        item={item}
        content={content}
        className={cn(
          "border-line bg-canvas lg:block lg:w-[clamp(300px,31%,480px)] lg:shrink-0 lg:border-r",
          mobilePane === "problem" ? "block w-full" : "hidden",
        )}
      />

      <div className={cn("min-w-0 flex-1 flex-col lg:flex", mobilePane === "code" ? "flex" : "hidden")}>
        {/* toolbar */}
        <div className="flex h-12 shrink-0 items-center gap-1.5 border-b border-line bg-surface px-2.5">
          <Select
            size="sm"
            className="w-[132px] sm:w-[168px]"
            value={language}
            onValueChange={switchLanguage}
            options={langOptions}
            disabled={submitted}
            aria-label="Programming language"
          />
          <Tooltip content={dirty ? "Reset to starter code" : "Already at starter code"}>
            <span>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setConfirmReset(true)}
                disabled={!dirty || submitted}
                aria-label="Reset to starter code"
              >
                <RotateCcw />
              </Button>
            </span>
          </Tooltip>
          <SaveIndicator status={submitted ? "idle" : draftStatus} />
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            {submitted ? (
              <>
                <span className="hidden items-center gap-1.5 text-caption text-fg-muted md:inline-flex">
                  <Lock className="size-4" /> Submitted
                </span>
                <NextButton ctl={ctl} size="sm" />
              </>
            ) : (
              <>
                <Tooltip content={runnerUnavailable ? "Running code isn't available right now" : `Run (${mod} ')`}>
                  <span>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void run()}
                      loading={running}
                      disabled={runnerUnavailable || !begun}
                    >
                      {!running && <Play weight="fill" />}
                      Run
                    </Button>
                  </span>
                </Tooltip>
                <Tooltip content={`${retry ? "Submit again" : "Submit"} (${mod} ↵)`}>
                  <span>
                    <Button
                      size="sm"
                      variant={retry ? "secondary" : "primary"}
                      onClick={requestSubmit}
                      loading={submitting}
                      disabled={!begun}
                      aria-label={retry ? "Submit again" : "Submit"}
                    >
                      {!submitting && <PaperPlaneRight weight="fill" />}
                      {retry ? (
                        <>
                          <span className="hidden sm:inline">Submit again</span>
                          <span className="sm:hidden">Submit</span>
                        </>
                      ) : (
                        "Submit"
                      )}
                    </Button>
                  </span>
                </Tooltip>
                {retry && <NextButton ctl={ctl} size="sm" short />}
              </>
            )}
          </div>
        </div>

        {/* editor */}
        <div className="relative min-h-0 flex-1 bg-[var(--editor-bg)]">
          <CodeEditor
            path={`${item.id}/${language}`}
            language={language}
            defaultValue={seed}
            readOnly={submitted}
            onChange={onChange}
            onRun={() => void run()}
            onSubmit={requestSubmit}
            onLargePaste={onLargePaste}
            handleRef={editorHandle}
          />
        </div>

        <ConsoleDrawer
          open={drawerOpen}
          onOpenChange={setDrawerOpen}
          tab={tab}
          onTab={setTab}
          height={drawerHeight}
          onHeight={setDrawerHeight}
          runResult={runResult}
          runKey={runKey}
          running={running}
          runnerUnavailable={runnerUnavailable}
          customInput={customInput}
          onCustomInput={setCustomInput}
          customResult={customResult}
          onRunCustom={() => void runCustom()}
          evaluation={codingEval}
          practice={practice}
          submitFooter={codingEval ? <NextButton ctl={ctl} size="sm" /> : undefined}
        />
      </div>

      <ConfirmSheet
        open={confirmSubmit}
        onOpenChange={setConfirmSubmit}
        title="Submit your solution?"
        description="Hidden tests will run and your code will be locked."
        cancelLabel="Keep coding"
        confirmLabel="Submit"
        confirmIcon={<PaperPlaneRight weight="fill" />}
        focusConfirm
        onConfirm={() => void doSubmit()}
      />

      <ConfirmSheet
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title="Reset to starter code?"
        description={`Your ${LANGUAGE_LABELS[language]} changes will be replaced.`}
        confirmLabel="Reset"
        confirmIcon={<RotateCcw />}
        tone="danger"
        onConfirm={doReset}
      />
    </div>
  );
}
