"use client";
import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, FlagCheckered, PaperPlaneRight } from "@/components/icons";
import type { InterviewItemView, PublicConceptualContent } from "@/lib/types";
import { Button, Kbd, Markdown } from "@/components/ui";
import type { SessionController } from "./session-controller";
import { useSession, useVoiceView } from "./use-interview-session";
import { useIsMac } from "./hooks";
import { ConceptualEvaluationPanel } from "./evaluation";
import { isPracticeSession, NextButton, QuestionHeader, SkipQuestionButton } from "./item-common";
import { ConceptualHelp } from "./assist";
import { useMicLive } from "./status";

/** A textarea that grows with its content (from `minPx`), so a long answer never scrolls inside a tiny box. */
function useAutoGrow(value: string, minPx: number) {
  const ref = React.useRef<HTMLTextAreaElement>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.max(minPx, el.scrollHeight)}px`;
  }, [value, minPx]);
  return ref;
}

/**
 * "Explain out loud" question. The answer card holds what they said (live) and a textarea — typing there IS the
 * answer (the rail's message box is only for talking to Mira). Mock: "Submit & next". Practice: "Submit", then
 * feedback inline with "Next question" as the primary action.
 */
export function ConceptualView({
  ctl,
  item,
  content,
}: {
  ctl: SessionController;
  item: InterviewItemView;
  content: PublicConceptualContent;
}) {
  const log = useSession(ctl, (s) => s.log);
  const submitting = useSession(ctl, (s) => s.submitting);
  const advancing = useSession(ctl, (s) => s.advancing);
  const begun = useSession(ctl, (s) => s.begun);
  const isLast = useSession(ctl, (s) => s.isLast);
  const evaluation = useSession(ctl, (s) => (s.evaluation?.kind === "conceptual" ? s.evaluation : null));
  const interim = useVoiceView(ctl, (v) => v.interim);
  const micLive = useMicLive(ctl);
  const isMac = useIsMac();
  const practice = isPracticeSession(ctl);
  /** closed for good; in practice an explained answer stays open after a submit (revise, re-submit, hints) */
  const open = item.status === "active" && !(evaluation !== null && !practice);
  const retry = practice && open && evaluation !== null;

  const [text, setText] = React.useState(() => (item.draft?.kind === "conceptual" ? item.draft.text : ""));
  const areaRef = useAutoGrow(text, 128);
  const spokenRef = React.useRef<HTMLDivElement>(null);

  // what they said out loud on this question (typed chat with Mira isn't part of the answer)
  const spoken = React.useMemo(
    () => log.filter((e) => e.role === "candidate" && e.itemId === item.id && !e.typed),
    [log, item.id],
  );
  const answer = [...spoken.map((e) => e.text), text.trim()].filter(Boolean).join("\n\n");
  const busy = submitting || advancing;

  React.useEffect(() => {
    const el = spokenRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [spoken.length, interim]);

  const submit = async () => {
    if (!answer.trim() || busy || !begun || !open) return;
    const response = { kind: "conceptual" as const, text: answer.slice(0, 8_000) };
    if (practice) {
      await ctl.submit(response);
      return;
    }
    // mock: no mid-interview verdict. /next grades what was said + typed (the draft is flushed first);
    // the last question is submitted explicitly before wrapping up.
    if (!isLast) {
      ctl.moveOn();
      return;
    }
    const res = await ctl.submit(response, { silent: true });
    if (res) void ctl.next();
  };

  const placeholder = !begun
    ? "Your answer goes here."
    : spoken.length > 0
      ? "Add to your answer…"
      : micLive
        ? "Say your answer out loud — or type it here…"
        : "Type your answer…";

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-[720px] flex-col gap-6 px-5 pt-8 pb-16 sm:px-6 sm:pt-12">
        <QuestionHeader ctl={ctl} item={item} />
        <Markdown className="text-title-sm font-medium tracking-[-0.018em] text-pretty [&_p]:text-fg">
          {content.prompt}
        </Markdown>

        {open && (
          <section
            aria-label="Your answer"
            className="overflow-hidden rounded-2xl border border-line bg-surface shadow-soft transition-[border-color,box-shadow] duration-200 focus-within:border-accent/60 focus-within:ring-4 focus-within:ring-accent-soft"
          >
            <div className="flex items-center justify-between gap-3 px-4 pt-3">
              <label htmlFor="pm-answer" className="text-caption font-semibold text-fg-muted">
                Your answer
              </label>
              {micLive && (
                <span className="inline-flex items-center gap-1.5 text-caption text-fg-subtle">
                  <span className="size-1.5 rounded-full bg-success" aria-hidden />
                  Speaking counts too
                </span>
              )}
            </div>

            <AnimatePresence initial={false}>
              {(spoken.length > 0 || interim) && (
                <motion.div
                  key="spoken"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div ref={spokenRef} className="flex max-h-[280px] flex-col gap-2.5 overflow-y-auto px-4 pt-2.5 text-body-lg text-fg">
                    {spoken.map((e) => (
                      <p key={e.key}>{e.text}</p>
                    ))}
                    {interim && (
                      <p className="text-fg-muted" aria-hidden>
                        {interim}
                        <span className="ml-0.5 inline-block h-4 w-[2px] translate-y-[3px] animate-pulse bg-accent" />
                      </p>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <textarea
              id="pm-answer"
              ref={areaRef}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                ctl.noteActivity();
                ctl.saveDraft(item.id, { kind: "conceptual", text: e.target.value });
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  void submit();
                }
              }}
              disabled={!begun}
              placeholder={placeholder}
              rows={4}
              className="block min-h-32 w-full resize-none bg-transparent px-4 py-3 text-body-lg text-fg outline-none placeholder:text-fg-subtle disabled:cursor-not-allowed"
            />

            <div className="flex items-center justify-between gap-3 border-t border-line bg-surface-2/40 py-2.5 pr-2.5 pl-2">
              <SkipQuestionButton ctl={ctl} />
              <div className="flex items-center gap-3">
                <span className="hidden items-center gap-1 text-caption text-fg-subtle sm:inline-flex" aria-hidden>
                  <Kbd>{isMac ? "⌘" : "Ctrl"}</Kbd>
                  <Kbd>↵</Kbd>
                </span>
                <Button
                  variant={retry ? "secondary" : "primary"}
                  onClick={() => void submit()}
                  disabled={!answer.trim() || !begun}
                  loading={busy}
                >
                  {practice ? (
                    <>
                      {!busy && <PaperPlaneRight weight="fill" />}
                      {retry ? "Submit again" : "Submit"}
                    </>
                  ) : isLast ? (
                    <>
                      {!busy && <FlagCheckered />}
                      Submit &amp; finish
                    </>
                  ) : (
                    <>
                      Submit &amp; next
                      {!busy && <ArrowRight />}
                    </>
                  )}
                </Button>
              </div>
            </div>
          </section>
        )}

        {evaluation ? (
          <ConceptualEvaluationPanel evaluation={evaluation} practice={practice} footer={<NextButton ctl={ctl} />} />
        ) : (
          !open && (
            <div className="flex justify-end">
              <NextButton ctl={ctl} />
            </div>
          )
        )}

        {practice && <ConceptualHelp ctl={ctl} itemId={item.id} />}
      </div>
    </div>
  );
}
