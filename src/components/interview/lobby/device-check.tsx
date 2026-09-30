"use client";
import * as React from "react";
import { toast } from "sonner";
import { Headphones, Keyboard, Mic, Stop, Video, VideoOff, Volume2 } from "@/components/icons";
import { useVoice } from "@/lib/voice";
import type { Capabilities } from "@/lib/types";
import { Button, Card } from "@/components/ui";
import { cn } from "@/lib/utils";
import { errorMessage } from "../hooks";
import { INTERVIEWER_NAME } from "../meta";

function LevelMeter({ level, active }: { level: number; active: boolean }) {
  const bars = 18;
  const lit = active ? Math.round(Math.min(1, level * 1.4) * bars) : 0;
  return (
    <div className="flex h-5 items-end gap-[3px]" aria-hidden>
      {Array.from({ length: bars }, (_, i) => (
        <span
          key={i}
          className={cn(
            "w-[4px] rounded-full transition-[background,height] duration-100",
            i < lit ? (i > bars * 0.8 ? "bg-orange" : "bg-accent") : "bg-surface-3",
          )}
          style={{ height: `${30 + (i / bars) * 70}%` }}
        />
      ))}
    </div>
  );
}

function Row({
  icon,
  title,
  status,
  children,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  status?: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 px-4 py-3.5">
      <div className="flex items-center gap-3">
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-fg-muted [&_svg]:size-[18px]">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-body font-medium tracking-[-0.01em]">{title}</p>
          {status && <div className="text-caption leading-snug text-fg-subtle">{status}</div>}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

/**
 * Compact mic + speaker test (the live transcript proves speech recognition works) and the optional camera
 * preview. Registers a cleanup the lobby calls before navigating.
 */
export function DeviceCheck({
  caps,
  camera,
  onCamera,
  cleanupRef,
}: {
  caps: Capabilities;
  camera: boolean;
  onCamera: (on: boolean) => void;
  cleanupRef: React.RefObject<(() => void) | null>;
}) {
  const [heard, setHeard] = React.useState("");
  const [testingSpeaker, setTestingSpeaker] = React.useState(false);
  const voice = useVoice({
    deepgram: caps.deepgram,
    onUtterance: (u) => setHeard(u.text),
  });
  const voiceRef = React.useRef(voice);
  React.useLayoutEffect(() => {
    voiceRef.current = voice;
  });

  // ── camera preview ──
  const [camStream, setCamStream] = React.useState<MediaStream | null>(null);
  const [camError, setCamError] = React.useState<string | null>(null);
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const camStreamRef = React.useRef<MediaStream | null>(null);

  React.useEffect(() => {
    camStreamRef.current = camStream;
    const el = videoRef.current;
    if (el) {
      el.srcObject = camStream;
      if (camStream) void el.play().catch(() => undefined);
    }
  }, [camStream]);

  const stopCamera = React.useCallback(() => {
    camStreamRef.current?.getTracks().forEach((t) => t.stop());
    camStreamRef.current = null;
  }, []);

  const toggleCamera = async () => {
    if (camera) {
      stopCamera();
      setCamStream(null);
      onCamera(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamError("Not supported in this browser");
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, facingMode: "user" } });
      setCamStream(s);
      setCamError(null);
      onCamera(true);
    } catch {
      setCamError("Permission denied — you can continue without it");
      onCamera(false);
    }
  };

  // lobby calls this right before navigating; also runs on unmount
  React.useEffect(() => {
    const cleanup = () => {
      try {
        voiceRef.current.cancelSpeech();
        voiceRef.current.stop();
      } catch {}
      stopCamera();
    };
    cleanupRef.current = cleanup;
    return () => {
      cleanup();
      cleanupRef.current = null;
    };
  }, [cleanupRef, stopCamera]);

  const micOn = voice.micState === "listening" || voice.micState === "muted";
  const micBusy = voice.micState === "requesting" || voice.micState === "connecting";
  const micError = voice.micState === "error";
  const unsupported = voice.engine === "none" && !micOn;

  const testMic = async () => {
    if (micOn) {
      voice.stop();
      setHeard("");
      return;
    }
    try {
      await voice.start();
    } catch (err) {
      toast.error("Microphone unavailable", { description: errorMessage(err) });
    }
  };

  const testSpeaker = async () => {
    setTestingSpeaker(true);
    try {
      await voice.speak(`Hi, I'm ${INTERVIEWER_NAME}. If you can hear me clearly, you're all set.`);
    } catch (err) {
      toast.error("Couldn't play audio", { description: errorMessage(err) });
    } finally {
      setTestingSpeaker(false);
    }
  };

  const micStatus = micError ? (
    <span className="text-warning-fg">{voice.error ?? "Blocked — allow microphone access in your browser settings"}</span>
  ) : micBusy ? (
    "Connecting…"
  ) : unsupported ? (
    "Not supported here — you'll type instead"
  ) : null;

  return (
    <Card className="overflow-hidden">
      <div className="divide-y divide-line">
        <Row
          icon={micError || unsupported ? <Keyboard /> : <Mic />}
          title="Microphone"
          status={micStatus}
          action={
            <Button
              size="sm"
              variant={micOn ? "outline" : "secondary"}
              onClick={() => void testMic()}
              loading={micBusy}
              disabled={unsupported}
            >
              {micOn ? (
                <>
                  <Stop weight="fill" />
                  Stop
                </>
              ) : (
                "Test"
              )}
            </Button>
          }
        >
          {micOn && (
            <div className="flex flex-col gap-2 rounded-xl bg-surface-2/70 px-3.5 py-3">
              <LevelMeter level={voice.inputLevel} active={voice.micState === "listening"} />
              <p className="min-h-5 text-small leading-snug" aria-live="polite">
                {voice.interim ? (
                  <span className="text-fg-muted italic">{voice.interim}</span>
                ) : heard ? (
                  <span>“{heard}”</span>
                ) : (
                  <span className="text-fg-subtle">Say something…</span>
                )}
              </p>
            </div>
          )}
        </Row>

        <Row
          icon={<Volume2 />}
          title="Speaker"
          status={testingSpeaker || voice.speaking ? "Playing…" : null}
          action={
            <Button size="sm" variant="secondary" onClick={() => void testSpeaker()} loading={testingSpeaker}>
              Test
            </Button>
          }
        />

        <Row
          icon={camera ? <Video /> : <VideoOff />}
          title="Camera"
          status={camError ? <span className="text-warning-fg">{camError}</span> : "Optional · never recorded"}
          action={
            <button
              type="button"
              role="switch"
              aria-checked={camera}
              aria-label="Camera"
              onClick={() => void toggleCamera()}
              className={cn(
                "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                camera ? "bg-accent-solid" : "bg-surface-3",
              )}
            >
              <span
                className={cn(
                  "inline-block size-5 rounded-full bg-white shadow-soft transition-transform duration-200",
                  camera ? "translate-x-[22px]" : "translate-x-0.5",
                )}
              />
            </button>
          }
        >
          {camera && camStream && (
            <div className="relative aspect-video overflow-hidden rounded-xl bg-surface-2 ring-1 ring-line">
              <video ref={videoRef} muted playsInline className="size-full -scale-x-100 object-cover" />
            </div>
          )}
        </Row>

        <p className="flex items-center gap-2 px-4 py-3 text-caption text-fg-subtle">
          <Headphones className="size-4 shrink-0" />
          Headphones recommended
        </p>
      </div>
    </Card>
  );
}
