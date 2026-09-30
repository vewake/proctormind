"use client";
import * as React from "react";
import { MotionConfig, motion } from "motion/react";
import { cn } from "@/lib/utils";

/** Honor the OS "reduce motion" setting for every motion component below. */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

const spring = { type: "spring", stiffness: 110, damping: 22, mass: 0.7 } as const;

/** Fades + lifts its children into place the first time they scroll into view. */
export function Reveal({
  children,
  className,
  delay = 0,
  y = 18,
  immediate = false,
  as = "div",
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  y?: number;
  /** animate on mount instead of on scroll (above-the-fold content) */
  immediate?: boolean;
  /** render as a list item when used inside <ul>/<ol> */
  as?: "div" | "li";
}) {
  if (immediate) {
    // Above-the-fold content animates with CSS so the server-rendered HTML is visible
    // (and animating) before hydration, instead of sitting at opacity 0 until JS runs.
    const Tag = as;
    return (
      <Tag
        className={cn("pm-rise", className)}
        style={{ animationDelay: `${delay}s`, "--pm-rise-y": `${y}px` } as React.CSSProperties}
      >
        {children}
      </Tag>
    );
  }
  const target = { opacity: 1, y: 0 };
  const Comp = as === "li" ? motion.li : motion.div;
  return (
    <Comp
      className={className}
      initial={{ opacity: 0, y }}
      whileInView={target}
      viewport={{ once: true, margin: "0px 0px -72px 0px" }}
      transition={{ ...spring, delay }}
    >
      {children}
    </Comp>
  );
}
