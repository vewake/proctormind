import { ArrowDown } from "@/components/icons";
import { Reveal } from "./reveal";
import { Container, SectionHeading } from "./section";

const CONTRASTS = [
  {
    before: "One-way form",
    after: "Two-way conversation",
    body: "A form waits for your submission. Mira asks you to narrate, follows up on vague answers, and challenges reasoning that doesn’t hold.",
  },
  {
    before: "Identical questions",
    after: "Built from your resume",
    body: "When everyone shares one bank, answers circulate. Your questions come from your skills and your own projects.",
  },
  {
    before: "A score",
    after: "Understanding",
    body: "Passing hidden tests says nothing about why. Your code and your explanation combine into one measure you can act on.",
  },
];

export function Problem() {
  return (
    <section aria-labelledby="problem-title" className="py-16 md:py-24">
      <Container>
        <SectionHeading
          id="problem-title"
          eyebrow="Why ProctorMind"
          title="Most assessments can’t hear you think."
          description="A silent form can tell that you reached an answer, not whether you understood it. So we turned the assessment into a conversation."
        />

        <div className="mt-16 grid gap-px overflow-hidden rounded-3xl border border-line bg-line md:mt-20 md:grid-cols-3">
          {CONTRASTS.map((c, i) => (
            <Reveal key={c.after} delay={i * 0.06} className="flex flex-col bg-surface p-7 md:p-9">
              <p className="text-body text-fg-subtle line-through decoration-fg-subtle/50">
                <span className="sr-only">Instead of </span>
                {c.before}
              </p>
              <ArrowDown className="my-3 size-4 text-fg-subtle" aria-hidden />
              <h3 className="text-2xl font-semibold tracking-[-0.03em]">{c.after}</h3>
              <p className="mt-3 text-body-lg leading-relaxed text-fg-muted">{c.body}</p>
            </Reveal>
          ))}
        </div>
      </Container>
    </section>
  );
}
