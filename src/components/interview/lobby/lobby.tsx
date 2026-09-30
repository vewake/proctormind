"use client";
import * as React from "react";
import { motion } from "motion/react";
import { ArrowRight } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Eyebrow } from "@/components/ui/misc";
import { PageTitle } from "@/components/ui/page-title";
import { Segmented } from "@/components/ui/segmented";
import { RoleChip, roleTitle, useProfileRole, type RoleValue } from "@/components/shell/role-chip";
import { api } from "@/lib/api";
import { practiceTopic } from "@/lib/roles";
import {
  INTERVIEW_MODES,
  type Capabilities,
  type CreateInterviewRequest,
  type InterviewMode,
  type Language,
  type PracticeSettings,
} from "@/lib/types";
import { DeviceCheck } from "./device-check";
import { MockOptions, PracticeOptions } from "./options";
import { useStartSession } from "./preparing";
import { nearestDuration, type SetupTrack } from "./setup-params";
import { MobileStartBar, SummaryCard, type SetupChoice } from "./summary";

export interface LobbyDefaults {
  firstName: string;
  /** "Practice · untimed" or "Mock interview · timed" */
  track: SetupTrack;
  /** selected format on the mock tab (a timed mode) */
  mockMode: InterviewMode;
  durationMin: number;
  language: Language;
  /** the profile's default role */
  role: RoleValue;
  /** a deep link asked for this role for this session only (not saved) */
  sessionRole: RoleValue | null;
  practice: PracticeSettings;
  /** e.g. "New graduate" */
  experience: string;
}

/** Used when the status check fails: browser voice, no code execution. */
const FALLBACK_CAPS: Capabilities = { llm: false, deepgram: false, runner: "unavailable" };

const TRACKS: { value: SetupTrack; title: string; sub: string }[] = [
  { value: "practice", title: "Practice", sub: "untimed" },
  { value: "mock", title: "Mock interview", sub: "timed" },
];

/**
 * The setup screen: practice (untimed; types, difficulty, topics) or a timed mock interview (format, duration),
 * the role it's for, a device check and one start button (sticky at the bottom on phones).
 */
export function Lobby({ defaults }: { defaults: LobbyDefaults }) {
  const [track, setTrack] = React.useState<SetupTrack>(defaults.track);
  const [mode, setMode] = React.useState<InterviewMode>(defaults.mockMode);
  const [duration, setDuration] = React.useState(defaults.durationMin);
  const [language, setLanguage] = React.useState<Language>(defaults.language);
  const [practice, setPractice] = React.useState<PracticeSettings>(defaults.practice);
  const profileRole = useProfileRole(defaults.role);
  const [sessionRole, setSessionRole] = React.useState<RoleValue | null>(defaults.sessionRole);
  const role = sessionRole ?? profileRole.role;
  const [camera, setCamera] = React.useState(false);
  const [caps, setCaps] = React.useState<Capabilities | null>(null);
  const cleanupRef = React.useRef<(() => void) | null>(null);
  const { start, starting, overlay } = useStartSession();

  React.useEffect(() => {
    let cancelled = false;
    api<Capabilities>("/api/system/status")
      .then((c) => {
        if (!cancelled) setCaps(c);
      })
      .catch(() => {
        if (!cancelled) setCaps(FALLBACK_CAPS);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const changeRole = (next: RoleValue) => {
    // an explicit switch here becomes the profile default (and applies to this session)
    setSessionRole(null);
    void profileRole.change(next);
  };

  const selectMode = (m: InterviewMode) => {
    setMode(m);
    setDuration(nearestDuration(INTERVIEW_MODES[m].defaultDurationMin));
  };

  const choice: SetupChoice = { track, practice, mode, duration, roleTitle: roleTitle(role) };
  const cta = track === "practice" ? "Start practice" : "Start interview";

  const go = () => {
    const roleBody = { roleId: role.roleId, targetRole: roleTitle(role) };
    const body: CreateInterviewRequest =
      track === "practice"
        ? {
            mode: "practice",
            language,
            ...roleBody,
            practice: {
              ...practice,
              topics: practice.topics.filter((t) => practiceTopic(t)?.kinds.some((k) => practice.kinds.includes(k))),
            },
          }
        : { mode, durationMin: duration, language, ...roleBody };
    void start(body, { camera, beforeNavigate: () => cleanupRef.current?.() });
  };

  return (
    <>
      <div className="pb-28 lg:pb-8">
        <motion.header
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.2, 0.7, 0.2, 1] }}
        >
          <Eyebrow>New session</Eyebrow>
          <PageTitle className="mt-2">What do you want to work on, {defaults.firstName}?</PageTitle>
          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-body text-fg-muted">
            <span>Practicing as</span>
            <RoleChip value={role} onChange={changeRole} />
            {defaults.experience && (
              // secondary detail: on phones it would wrap onto its own line with a dangling separator
              <span className="hidden items-center gap-2 whitespace-nowrap sm:inline-flex">
                <span aria-hidden className="text-fg-subtle">
                  ·
                </span>
                {defaults.experience}
              </span>
            )}
          </div>
        </motion.header>

        <div className="mt-8 grid items-start gap-8 sm:mt-10 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-12">
          <div className="flex min-w-0 flex-col gap-8">
            <Segmented
              aria-label="Session type"
              size="lg"
              fullWidth
              className="sm:inline-grid sm:w-auto sm:self-start"
              value={track}
              onChange={setTrack}
              options={TRACKS.map((t) => ({
                value: t.value,
                ariaLabel: `${t.title}, ${t.sub}`,
                label: (
                  <>
                    {t.title}
                    <span className="font-normal text-fg-subtle">· {t.sub}</span>
                  </>
                ),
              }))}
            />

            {track === "practice" ? (
              <PracticeOptions
                value={practice}
                onChange={setPractice}
                roleId={role.roleId}
                language={language}
                onLanguage={setLanguage}
              />
            ) : (
              <MockOptions
                mode={mode}
                onMode={selectMode}
                duration={duration}
                onDuration={setDuration}
                language={language}
                onLanguage={setLanguage}
              />
            )}
          </div>

          <aside aria-label="Summary and device check" className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-24">
            <SummaryCard
              choice={choice}
              className="hidden lg:block"
              action={
                <Button size="lg" className="w-full" onClick={go} loading={starting}>
                  {cta}
                  {!starting && <ArrowRight />}
                </Button>
              }
            />

            <section aria-labelledby="pm-devices">
              <h2 id="pm-devices" className="mb-3 text-small font-semibold text-fg">
                Device check
              </h2>
              {caps ? (
                <DeviceCheck caps={caps} camera={camera} onCamera={setCamera} cleanupRef={cleanupRef} />
              ) : (
                <Card className="flex flex-col gap-5 p-4" aria-busy aria-label="Loading device check">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="flex items-center gap-3">
                      <div className="skeleton size-9 rounded-xl" />
                      <div className="skeleton h-3.5 w-24 rounded-md" />
                      <div className="skeleton ml-auto h-8 w-14 rounded-full" />
                    </div>
                  ))}
                </Card>
              )}
            </section>

          </aside>
        </div>
      </div>

      <MobileStartBar choice={choice} label={cta} onStart={go} loading={starting} />
      {overlay}
    </>
  );
}
