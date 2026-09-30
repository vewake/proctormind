"use client";
import * as React from "react";
import { toast } from "sonner";
import type { ProctorFrameResult } from "@/lib/types";
import type { SessionController } from "./session-controller";

const FRAME_EVERY_MS = 30_000;
const FIRST_FRAME_MS = 6_000;
const FRAME_WIDTH = 320;

export interface ProctorState {
  focusLosses: number;
  cameraRequested: boolean;
  cameraStream: MediaStream | null;
  cameraError: string | null;
  lastFrame: ProctorFrameResult | null;
  isFullscreen: boolean;
  startCamera: () => Promise<void>;
  toggleFullscreen: () => void;
}

/**
 * Integrity signals: tab switches, window blur, fullscreen exit, and an optional low-rate webcam check.
 * Every signal is posted to `/api/interviews/:id/proctor`; the candidate gets one gentle, non-accusatory note.
 */
export function useProctoring(
  ctl: SessionController,
  { cameraRequested, active, stopped }: { cameraRequested: boolean; active: boolean; stopped: boolean },
): ProctorState {
  const [focusLosses, setFocusLosses] = React.useState(0);
  const [cameraStream, setCameraStream] = React.useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = React.useState<string | null>(null);
  const [lastFrame, setLastFrame] = React.useState<ProctorFrameResult | null>(null);
  const [isFullscreen, setIsFullscreen] = React.useState(false);
  const toastedRef = React.useRef(false);
  const enteredFsRef = React.useRef(false);
  const startingCamRef = React.useRef(false);

  // focus / visibility / fullscreen
  React.useEffect(() => {
    if (!active) return;
    let blurTimer: number | null = null;
    const gentleNote = () => {
      if (toastedRef.current) return;
      toastedRef.current = true;
      toast.message("You stepped away from the interview tab", {
        description:
          "No problem — it's noted in your integrity summary. Staying on this page keeps your session clean.",
      });
    };
    const onVisibility = () => {
      if (document.visibilityState !== "hidden") return;
      if (blurTimer != null) window.clearTimeout(blurTimer);
      blurTimer = null;
      ctl.reportProctor("tab_hidden");
      setFocusLosses((n) => n + 1);
      gentleNote();
    };
    const onBlur = () => {
      if (blurTimer != null) window.clearTimeout(blurTimer);
      // a tab switch fires blur + visibilitychange — count it once, as tab_hidden
      blurTimer = window.setTimeout(() => {
        blurTimer = null;
        if (document.hidden) return;
        ctl.reportProctor("window_blur");
        setFocusLosses((n) => n + 1);
        gentleNote();
      }, 250);
    };
    const onFullscreen = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      if (!fs && enteredFsRef.current) {
        enteredFsRef.current = false;
        ctl.reportProctor("fullscreen_exit");
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      if (blurTimer != null) window.clearTimeout(blurTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("fullscreenchange", onFullscreen);
    };
  }, [active, ctl]);

  const startCamera = React.useCallback(async () => {
    if (!cameraRequested || startingCamRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera not supported in this browser");
      return;
    }
    startingCamRef.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
        audio: false,
      });
      setCameraStream(stream);
      setCameraError(null);
    } catch {
      setCameraError("Camera permission was denied");
      toast.message("Camera is off", {
        description: "That's fine — the interview works without it. Integrity checks will rely on focus signals only.",
      });
    } finally {
      startingCamRef.current = false;
    }
  }, [cameraRequested]);

  // periodic frame capture → proctor endpoint
  React.useEffect(() => {
    if (!cameraStream || !active) return;
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = cameraStream;
    void video.play().catch(() => undefined);
    const canvas = document.createElement("canvas");
    let cancelled = false;

    const capture = async () => {
      if (cancelled || !video.videoWidth) return;
      const scale = FRAME_WIDTH / video.videoWidth;
      canvas.width = FRAME_WIDTH;
      canvas.height = Math.round(video.videoHeight * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const frame = canvas.toDataURL("image/jpeg", 0.7);
      const result = await ctl.sendFrame(frame);
      if (!cancelled && result) setLastFrame(result);
    };

    const first = window.setTimeout(() => void capture(), FIRST_FRAME_MS);
    const every = window.setInterval(() => void capture(), FRAME_EVERY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(every);
      video.pause();
      video.srcObject = null;
    };
  }, [cameraStream, active, ctl]);

  // release the camera when the session ends or the room unmounts
  React.useEffect(() => {
    if (!cameraStream) return;
    if (stopped) {
      cameraStream.getTracks().forEach((t) => t.stop());
      return;
    }
    return () => cameraStream.getTracks().forEach((t) => t.stop());
  }, [cameraStream, stopped]);

  const toggleFullscreen = React.useCallback(() => {
    if (document.fullscreenElement) {
      enteredFsRef.current = false; // leaving via our own button is not an integrity event
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void document.documentElement
        .requestFullscreen()
        .then(() => {
          enteredFsRef.current = true;
        })
        .catch(() => toast.error("Fullscreen isn't available here"));
    }
  }, []);

  return {
    focusLosses,
    cameraRequested,
    cameraStream,
    cameraError,
    lastFrame,
    isFullscreen,
    startCamera,
    toggleFullscreen,
  };
}

/** Tiny mirrored self-view bound to a MediaStream. */
export function useVideoStream(stream: MediaStream | null) {
  const ref = React.useRef<HTMLVideoElement>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    if (stream) void el.play().catch(() => undefined);
  }, [stream]);
  return ref;
}
