import * as React from "react";
import { cn } from "@/lib/utils";
import { Reveal } from "./reveal";
import { Container, SectionHeading } from "./section";
import {
  ComplexityVignette,
  IntegrityVignette,
  ResumeVignette,
  VoiceVignette,
} from "./vignettes";

function Tile({
  title,
  body,
  children,
  className,
  vignetteClassName,
  delay = 0,
}: {
  title: string;
  body: string;
  children: React.ReactNode;
  className?: string;
  vignetteClassName?: string;
  delay?: number;
}) {
  return (
    <Reveal
      delay={delay}
      className={cn(
        "group flex flex-col overflow-hidden rounded-3xl border border-line bg-surface p-2 shadow-soft transition-shadow duration-300 hover:shadow-lift",
        className,
      )}
    >
      <div
        className={cn(
          "relative h-64 overflow-hidden rounded-[20px] bg-surface-2/70 ring-1 ring-line ring-inset",
          vignetteClassName,
        )}
      >
        <div
          aria-hidden
          className="absolute inset-0 bg-dots opacity-40 [mask-image:radial-gradient(ellipse_at_center,black,transparent_80%)]"
        />
        <div className="relative h-full">{children}</div>
      </div>
      <div className="px-4 pt-5 pb-4 md:px-5 md:pb-5">
        <h3 className="text-lead font-semibold tracking-[-0.02em]">{title}</h3>
        <p className="mt-2 text-body leading-relaxed text-pretty text-fg-muted">{body}</p>
      </div>
    </Reveal>
  );
}

export function Features() {
  return (
    <section id="product" aria-labelledby="product-title" className="scroll-mt-20 py-16 md:py-24">
      <Container>
        <SectionHeading
          id="product-title"
          eyebrow="Product"
          title={
            <>
              Everything a good interviewer notices. <span className="text-fg-subtle">Measured.</span>
            </>
          }
        />

        <div className="mt-16 grid grid-cols-1 gap-4 md:mt-20 md:grid-cols-2 lg:grid-cols-6">
          <Tile
            className="md:col-span-2 lg:col-span-4"
            vignetteClassName="h-80 sm:h-64"
            title="A live interviewer, not a timer"
            body="Mira talks with you in real time, follows up on vague answers and challenges reasoning that doesn’t match your code."
          >
            <VoiceVignette />
          </Tile>
          <Tile
            className="md:col-span-2 lg:col-span-2"
            delay={0.05}
            title="Built around your resume"
            body="Problems are picked for your skills and framed around your own projects."
          >
            <ResumeVignette />
          </Tile>
          <Tile
            className="md:col-span-2 lg:col-span-4"
            vignetteClassName="h-[27rem] sm:h-64"
            delay={0.05}
            title="Real execution, measured complexity"
            body="Your code runs against hidden tests and is timed on growing inputs, so “it’s O(n)” is a claim we can check."
          >
            <ComplexityVignette />
          </Tile>
          <Tile
            className="md:col-span-2 lg:col-span-2"
            delay={0.1}
            title="Integrity, in context"
            body="Tab switches, pastes and optional webcam checks are timestamped, so it’s clear what happened and when."
          >
            <IntegrityVignette />
          </Tile>
        </div>
      </Container>
    </section>
  );
}
