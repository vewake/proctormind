import { Users, ChatCircleDots, ClipboardList, Code2, CodeXml, FileUser, ListChecks, Target, type IconType } from "@/components/icons";
import type { Difficulty, InterviewMode, ItemKind, Language } from "@/lib/types";

/** The interviewer's persona name, used across the lobby and the room. */
export const INTERVIEWER_NAME = "Mira";

export const KIND_META: Record<ItemKind, { label: string; short: string; icon: IconType }> = {
  coding: { label: "Coding", short: "Code", icon: Code2 },
  mcq: { label: "Multiple choice", short: "MCQ", icon: ListChecks },
  conceptual: { label: "Explain out loud", short: "Concept", icon: ChatCircleDots },
};

/**
 * The ONE source of truth for how a format looks and reads everywhere (setup, dashboard, report, marketing, room).
 * `short` = compact label; `expect` = what the session contains; `tile` = icon tile classes.
 */
export const MODE_META: Record<
  InterviewMode,
  { icon: IconType; short: string; blurb: string; expect: string; voiceOnly: boolean; timed: boolean; tile: string }
> = {
  oa: {
    icon: ClipboardList,
    short: "Online Assessment",
    blurb: "Aptitude, fundamentals and coding.",
    expect: "MCQs + 2 coding problems · ~60 min",
    voiceOnly: false,
    timed: true,
    tile: "bg-accent-soft text-accent",
  },
  technical: {
    icon: CodeXml,
    short: "Technical Interview",
    blurb: "Coding problems, talked through.",
    expect: "A warm-up + coding problems · ~45 min",
    voiceOnly: false,
    timed: true,
    tile: "bg-info-soft text-info-fg",
  },
  resume: {
    icon: FileUser,
    short: "Resume Deep-Dive",
    blurb: "A spoken chat about your projects.",
    expect: "5 spoken questions · ~25 min",
    voiceOnly: true,
    timed: true,
    tile: "bg-orange-soft text-orange-fg",
  },
  behavioral: {
    icon: Users,
    short: "Behavioral Interview",
    blurb: "Your stories, told with structure.",
    expect: "4–5 spoken STAR questions · ~30 min",
    voiceOnly: true,
    timed: true,
    tile: "bg-warning-soft text-warning-fg",
  },
  practice: {
    icon: Target,
    short: "Practice",
    blurb: "Untimed. Your level, your topics.",
    expect: "No timer · stop whenever you like",
    voiceOnly: false,
    timed: false,
    tile: "bg-success-soft text-success-fg",
  },
};

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  1: "Warm-up",
  2: "Easy",
  3: "Medium",
  4: "Hard",
  5: "Expert",
};

export const MONACO_LANGUAGE: Record<Language, string> = {
  python: "python",
  javascript: "javascript",
  cpp: "cpp",
  java: "java",
};

export const TAB_SIZE: Record<Language, number> = { python: 4, javascript: 2, cpp: 4, java: 4 };

export const LETTERS = ["A", "B", "C", "D", "E", "F"] as const;
