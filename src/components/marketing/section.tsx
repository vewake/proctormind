import * as React from "react";
import { Eyebrow } from "@/components/ui/misc";
import { cn } from "@/lib/utils";
import { Reveal } from "./reveal";

export function Container({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("mx-auto w-full max-w-6xl px-4 sm:px-6", className)} {...props} />;
}

export function SectionHeading({
  eyebrow,
  title,
  description,
  align = "center",
  className,
  id,
}: {
  eyebrow: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  align?: "center" | "left";
  className?: string;
  /** id for the <h2>, so the section can be aria-labelledby it */
  id?: string;
}) {
  return (
    <Reveal className={cn("max-w-2xl", align === "center" && "mx-auto text-center", className)}>
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2
        id={id}
        className="mt-4 text-[2.25rem] leading-[1.05] font-semibold tracking-[-0.04em] text-balance sm:text-5xl"
      >
        {title}
      </h2>
      {description && (
        <p className="mt-5 text-lead leading-relaxed text-pretty text-fg-muted md:text-lg">{description}</p>
      )}
    </Reveal>
  );
}
