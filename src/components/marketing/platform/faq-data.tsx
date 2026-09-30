import * as React from "react";
import { ROLE_PRESETS } from "@/lib/roles";
import { LANGUAGE_LABELS, LANGUAGES } from "@/lib/types";

/**
 * Landing FAQ for the platform (practice vs mock, roles, Labs, sharing and privacy), replacing the list in
 * ../faq.tsx. Kept in a server-safe module (no "use client") so a server component can import the array as data.
 * Lists that mirror product data (roles, languages) are derived from it, so they never drift.
 */

export interface FaqEntry {
  q: string;
  a: React.ReactNode;
}

function list(items: string[]) {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

const languages = list(LANGUAGES.map((l) => LANGUAGE_LABELS[l]));
const roles = list(ROLE_PRESETS.map((p) => p.label));

export const PLATFORM_FAQS: FaqEntry[] = [
  {
    q: "What’s the difference between practice and a mock interview?",
    a: "Practice has no clock. You pick the difficulty and topics (or let it adapt), get hints one at a time, and stop whenever you like. A mock interview is timed and runs like the real round: Mira asks, follows up and pushes back, and you get a full report at the end.",
  },
  {
    q: "Which roles can I prepare for?",
    a: `${roles}. Your role sets the topics, the mix of question types and how Mira interviews you. You can switch roles at any time.`,
  },
  {
    q: "What are Labs?",
    a: "Formats real interviews use beyond coding questions: system design on a whiteboard, SQL on a real database, debugging and code review, frontend build tasks and ML notebooks. Each one gives you feedback as you go. Labs are for practice, so they don’t count toward your interview reports.",
  },
  {
    q: "Do I need a microphone?",
    a: "No. Voice gives the richest feedback, but you can also type your explanations and Mira replies on screen.",
  },
  {
    q: "What happens to my voice?",
    a: "It’s turned into a live transcript so Mira can respond. We keep the transcript and delivery stats like pace and filler words with your report, not a recording of your voice.",
  },
  {
    q: "Who can see my reports?",
    a: (
      <>
        Only you, unless you share one. A shared report is a{" "}
        <strong className="font-medium text-fg">read-only link</strong>: you choose whether it shows your name, your
        code and what was said, you can set it to expire, and you can turn it off at any time. Your contact details,
        resume and session monitoring are never included.
      </>
    ),
  },
  {
    q: "Which programming languages are supported?",
    a: `${languages}. Your code runs against sample tests you can see and hidden tests you can't, on growing inputs so we can see how it scales.`,
  },
  {
    q: "How is “understanding” measured?",
    a: (
      <>
        From your <strong className="font-medium text-fg">code</strong> (does it pass, how does it scale), your{" "}
        <strong className="font-medium text-fg">explanation</strong> (does it match what you wrote) and your{" "}
        <strong className="font-medium text-fg">delivery</strong>. A correct solution you can&rsquo;t explain scores
        lower than one you can defend.
      </>
    ),
  },
  {
    q: "Will Mira give me the answer?",
    a: "Not in a mock interview. She asks, nudges and challenges, the way a good interviewer does, and never reveals hidden tests. In practice you can ask for hints one at a time, and a worked solution unlocks after a hint or a submit.",
  },
  {
    q: "Is it free for practice?",
    a: "Yes. Creating an account and running practice sessions is free for candidates. No credit card required.",
  },
];
