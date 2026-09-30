"use client";
import { useReducedMotion, type Transition } from "motion/react";

/** Illustrations animate once, as they scroll into view. */
export const inView = { once: true, margin: "0px 0px -60px 0px" } as const;
export const ease = [0.2, 0.7, 0.2, 1] as const;

/**
 * MotionConfig (reducedMotion="user") already skips transform animations; this also makes the non-transform
 * ones (stroke draws, widths) land instantly when the OS asks for reduced motion.
 */
export function useCalmTransition() {
  const reduce = useReducedMotion();
  return (t: Transition): Transition => (reduce ? { duration: 0 } : t);
}
