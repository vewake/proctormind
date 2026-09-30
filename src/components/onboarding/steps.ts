/** Onboarding steps, in order (plain module so server pages can read it too). */
export const STEPS = [
  { id: "about", label: "About you" },
  { id: "resume", label: "Resume" },
  { id: "review", label: "Review" },
  { id: "ready", label: "Ready" },
] as const;

export type StepId = (typeof STEPS)[number]["id"];
