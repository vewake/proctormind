"use client";
import * as React from "react";
import { toast } from "sonner";
import { ApiError, api } from "@/lib/api";
import type { ProfileView } from "@/lib/types";
import { validateResumeFile } from "./labels";

export type UploadPhase = "idle" | "uploading" | "reading" | "done" | "error";

export interface UploadState {
  phase: UploadPhase;
  /** 0..1 upload progress (bytes sent) */
  progress: number;
  fileName: string | null;
  fileSize: number | null;
  sample: boolean;
  error: string | null;
  profile: ProfileView | null;
}

const INITIAL: UploadState = {
  phase: "idle",
  progress: 0,
  fileName: null,
  fileSize: null,
  sample: false,
  error: null,
  profile: null,
};

function messageFor(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return "Your session has expired. Sign in again to continue.";
    if (err.status >= 500) return "Something went wrong while reading your resume. Please try again.";
    return err.message;
  }
  return "We couldn't reach ProctorMind. Check your connection and try again.";
}

/** POST a file with upload progress (fetch can't report upload progress; XHR can). */
function postFile(
  file: File,
  onProgress: (p: number) => void,
  onSent: () => void,
  xhrRef: React.RefObject<XMLHttpRequest | null>,
): Promise<ProfileView> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;
    const form = new FormData();
    form.append("file", file);
    xhr.open("POST", "/api/resume");
    xhr.responseType = "text";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.upload.onload = () => onSent();
    xhr.onload = () => {
      let data: unknown = null;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        data = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && data && typeof data === "object" && "profile" in data) {
        resolve((data as { profile: ProfileView }).profile);
      } else {
        const msg =
          data && typeof data === "object" && "error" in data ? String((data as { error: unknown }).error) : "";
        reject(new ApiError(xhr.status || 500, msg || `Upload failed (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new TypeError("network"));
    xhr.onabort = () => reject(new DOMException("aborted", "AbortError"));
    xhr.send(form);
  });
}

/**
 * Upload + parse a resume (or the sample). Phases: uploading (with progress) → reading (server is
 * extracting and parsing) → done | error.
 */
export function useResumeUpload(opts: { onDone?: (profile: ProfileView) => void } = {}) {
  const [state, setState] = React.useState<UploadState>(INITIAL);
  const xhrRef = React.useRef<XMLHttpRequest | null>(null);
  const onDoneRef = React.useRef(opts.onDone);
  React.useEffect(() => {
    onDoneRef.current = opts.onDone;
  });
  React.useEffect(() => () => xhrRef.current?.abort(), []);

  const fail = React.useCallback((err: unknown) => {
    if (err instanceof DOMException && err.name === "AbortError") return;
    const message = messageFor(err);
    setState((s) => ({ ...s, phase: "error", error: message }));
    toast.error("Couldn't read that resume", { description: message });
  }, []);

  const uploadFile = React.useCallback(
    async (file: File) => {
      const invalid = validateResumeFile(file);
      const base = { ...INITIAL, fileName: file.name, fileSize: file.size };
      if (invalid) {
        setState({ ...base, phase: "error", error: invalid });
        return;
      }
      setState({ ...base, phase: "uploading" });
      try {
        const profile = await postFile(
          file,
          (p) => setState((s) => (s.phase === "uploading" ? { ...s, progress: p } : s)),
          () => setState((s) => ({ ...s, phase: "reading", progress: 1 })),
          xhrRef,
        );
        setState((s) => ({ ...s, phase: "done", progress: 1, profile }));
        onDoneRef.current?.(profile);
      } catch (err) {
        fail(err);
      }
    },
    [fail],
  );

  const startSample = React.useCallback(async () => {
    setState({ ...INITIAL, phase: "reading", progress: 1, sample: true, fileName: "Sample resume" });
    try {
      const { profile } = await api<{ profile: ProfileView }>("/api/resume", { body: { sample: true } });
      setState((s) => ({ ...s, phase: "done", profile }));
      onDoneRef.current?.(profile);
    } catch (err) {
      fail(err);
    }
  }, [fail]);

  const reset = React.useCallback(() => {
    xhrRef.current?.abort();
    xhrRef.current = null;
    setState(INITIAL);
  }, []);

  return { state, uploadFile, startSample, reset };
}
