import {
  Browser,
  Cloud,
  Cpu,
  Database,
  FolderSimple,
  Globe,
  Lightning,
  NotebookPen,
  Shuffle,
  Stack,
  type IconType,
} from "@/components/icons";
import type { DiagramNodeKind } from "@/lib/diagram";

/** How each component kind looks: icon + tone (CSS variables, so both themes work). */

type Tone = "info" | "accent" | "success" | "orange" | "warning" | "neutral";

export const TONE_VARS: Record<Tone, { bg: string; fg: string }> = {
  info: { bg: "var(--info-soft)", fg: "var(--info-fg)" },
  accent: { bg: "var(--accent-soft)", fg: "var(--accent)" },
  success: { bg: "var(--success-soft)", fg: "var(--success-fg)" },
  orange: { bg: "var(--orange-soft)", fg: "var(--orange-fg)" },
  warning: { bg: "var(--warning-soft)", fg: "var(--warning-fg)" },
  neutral: { bg: "var(--surface-3)", fg: "var(--fg-muted)" },
};

/** Fixed light-theme colours for the PNG export (the image is always light). */
export const TONE_EXPORT: Record<Tone, { bg: string; fg: string }> = {
  info: { bg: "#e3f2fd", fg: "#0369a1" },
  accent: { bg: "#ecebff", fg: "#4f46e5" },
  success: { bg: "#e3f6ea", fg: "#0f7a3d" },
  orange: { bg: "#fdefe2", fg: "#c2410c" },
  warning: { bg: "#fdf1dc", fg: "#b45309" },
  neutral: { bg: "#eeeef2", fg: "#555563" },
};

export const KIND_STYLE: Record<DiagramNodeKind, { icon: IconType; tone: Tone }> = {
  client: { icon: Browser, tone: "info" },
  lb: { icon: Shuffle, tone: "neutral" },
  cdn: { icon: Globe, tone: "info" },
  service: { icon: Cpu, tone: "accent" },
  cache: { icon: Lightning, tone: "orange" },
  database: { icon: Database, tone: "success" },
  queue: { icon: Stack, tone: "warning" },
  storage: { icon: FolderSimple, tone: "success" },
  external: { icon: Cloud, tone: "neutral" },
  note: { icon: NotebookPen, tone: "warning" },
};
