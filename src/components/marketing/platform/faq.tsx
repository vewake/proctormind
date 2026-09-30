"use client";
import * as React from "react";
import { Accordion } from "radix-ui";
import { Plus } from "@/components/icons";
import { Eyebrow } from "@/components/ui/misc";
import styles from "../marketing.module.css";
import { Reveal } from "../reveal";
import { Container } from "../section";
import { PLATFORM_FAQS, type FaqEntry } from "./faq-data";

/**
 * Same look as ../faq.tsx, but the entries come in as data (defaults to PLATFORM_FAQS), so the landing can swap
 * the list without touching the component. Drop-in replacement for <Faq />: keeps the #faq anchor.
 */
export function PlatformFaq({ items = PLATFORM_FAQS, id = "faq" }: { items?: FaqEntry[]; id?: string }) {
  return (
    <section id={id} aria-labelledby="platform-faq-title" className="scroll-mt-20 py-16 md:py-24">
      <Container className="grid gap-12 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
        <Reveal>
          <Eyebrow>FAQ</Eyebrow>
          <h2
            id="platform-faq-title"
            className="mt-4 text-[2.25rem] leading-[1.05] font-semibold tracking-[-0.04em] text-balance sm:text-5xl"
          >
            Questions, answered.
          </h2>
        </Reveal>

        <Reveal delay={0.08}>
          <Accordion.Root type="single" collapsible defaultValue="item-0" className="border-t border-line">
            {items.map((f, i) => (
              <Accordion.Item key={f.q} value={`item-${i}`} className="border-b border-line">
                <Accordion.Header asChild>
                  <h3>
                    <Accordion.Trigger className="group flex w-full cursor-pointer items-center justify-between gap-6 rounded-lg py-5 text-left text-body-lg font-medium tracking-[-0.01em] text-fg transition-colors hover:text-accent">
                      {f.q}
                      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-line text-fg-muted transition-[transform,background-color] duration-300 group-hover:bg-surface-2 group-data-[state=open]:rotate-45">
                        <Plus weight="bold" className="size-3.5" aria-hidden />
                      </span>
                    </Accordion.Trigger>
                  </h3>
                </Accordion.Header>
                <Accordion.Content className={`${styles.accordionContent} text-body-lg leading-relaxed text-fg-muted`}>
                  <p className="max-w-xl pr-10 pb-6">{f.a}</p>
                </Accordion.Content>
              </Accordion.Item>
            ))}
          </Accordion.Root>
        </Reveal>
      </Container>
    </section>
  );
}
