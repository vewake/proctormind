"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { useVoice } from "@/lib/voice";
import type { InterviewStateView } from "@/lib/types";
import { SessionController, type SessionSnapshot, type VoiceView } from "./session-controller";

/** Creates the session controller once and wires it to the router + page lifecycle. */
export function useInterviewSession(initial: InterviewStateView): SessionController {
  const router = useRouter();
  const [ctl] = React.useState(() => new SessionController(initial));
  React.useLayoutEffect(() => {
    ctl.attachNavigate((url) => router.push(url));
  }, [ctl, router]);
  React.useEffect(() => ctl.mount(), [ctl]);
  return ctl;
}

/** Subscribe to one slice of the session snapshot. The selector must return an existing reference or a primitive. */
export function useSession<T>(ctl: SessionController, selector: (s: SessionSnapshot) => T): T {
  return React.useSyncExternalStore(
    ctl.subscribe,
    () => selector(ctl.getSnapshot()),
    () => selector(ctl.getSnapshot()),
  );
}

/** Subscribe to one slice of the live voice state (levels, interim, mic state…). */
export function useVoiceView<T>(ctl: SessionController, selector: (v: VoiceView) => T): T {
  return React.useSyncExternalStore(
    ctl.subscribeVoice,
    () => selector(ctl.getVoiceView()),
    () => selector(ctl.getVoiceView()),
  );
}

/**
 * Owns `useVoice` in an isolated leaf so its frequent state updates (levels, interim text)
 * never re-render the editor or the problem panel. Publishes into the controller's voice store.
 */
export function VoiceBridge({ ctl, deepgram }: { ctl: SessionController; deepgram: boolean }) {
  const voice = useVoice({
    deepgram,
    onUtterance: ctl.onUtterance,
    onBargeIn: ctl.onBargeIn,
    onUserSpeechStart: ctl.onUserSpeechStart,
    onUserSpeechEnd: ctl.onUserSpeechEnd,
    onEagerUtterance: ctl.onEagerUtterance,
    onTurnResumed: ctl.onTurnResumed,
  });
  React.useLayoutEffect(() => {
    ctl.attachVoice(voice);
  });
  React.useEffect(() => () => ctl.stopVoice(), [ctl]);
  return null;
}
