import Link from "next/link";
import { ArrowLeft, CodeXml, ListChecks, Mic } from "@/components/icons";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { Orb, Waveform } from "@/components/marketing/orb";

const CAPABILITIES = [
  { icon: Mic, text: "A live interviewer who asks you to explain your thinking." },
  { icon: CodeXml, text: "Real coding problems, checked against real tests." },
  { icon: ListChecks, text: "A clear report on what to practice next." },
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <BrandPanel />

      <div className="relative isolate flex min-h-dvh flex-col">
        {/* soft wash of the brand mesh on small screens, where the brand panel is hidden; cool-only in dark mode
            (the orange blob turns muddy brown on a dark canvas) */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-80 overflow-hidden [mask-image:linear-gradient(to_bottom,black,transparent)] lg:hidden"
        >
          <div className="mesh opacity-35 dark:hidden" />
          <div className="mesh-calm hidden opacity-25 dark:block" />
        </div>

        <header className="flex h-16 items-center justify-between px-4 sm:px-8">
          <Link href="/" aria-label="ProctorMind home" className="rounded-lg lg:hidden">
            <Logo />
          </Link>
          <Link
            href="/"
            className="hidden items-center gap-1.5 rounded-full px-3 py-1.5 text-small font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg lg:inline-flex"
          >
            <ArrowLeft className="size-3.5" aria-hidden />
            Back to home
          </Link>
          <ThemeToggle />
        </header>

        {/* top-anchored (not centred) so the card doesn't shift when validation messages appear */}
        <main id="main" className="flex flex-1 justify-center px-4 pt-[max(2rem,8vh)] pb-10 sm:px-8 lg:pt-[max(3rem,18vh)]">
          <div className="w-full max-w-[420px]">{children}</div>
        </main>

        <footer className="px-4 pb-6 text-center text-caption text-fg-subtle sm:px-8">
          © {new Date().getFullYear()} ProctorMind · The assessment that listens
        </footer>
      </div>
    </div>
  );
}

function BrandPanel() {
  return (
    <aside className="relative isolate hidden overflow-hidden bg-[#0a0a12] text-white lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:justify-between lg:p-12 xl:p-16">
      <div aria-hidden className="absolute inset-0 -z-10">
        <div className="mesh opacity-75" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,rgb(255_255_255/0.05)_1px,transparent_1px),linear-gradient(to_bottom,rgb(255_255_255/0.05)_1px,transparent_1px)] bg-[size:56px_56px] [mask-image:radial-gradient(ellipse_at_top_left,black,transparent_70%)]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_bottom_right,transparent_10%,#0a0a12_80%)]" />
      </div>

      <Link href="/" aria-label="ProctorMind home" className="self-start rounded-lg">
        <Logo />
      </Link>

      <div className="max-w-md">
        <p className="text-caption font-semibold tracking-[0.08em] text-white/55 uppercase">
          The assessment that listens
        </p>
        <p className="mt-4 text-4xl leading-[1.06] font-semibold tracking-[-0.04em] text-balance xl:text-5xl">
          Practice with an interviewer who asks why.
        </p>
        <p className="mt-5 text-body-lg leading-relaxed text-white/65">
          ProctorMind listens while you solve, follows up on your reasoning, and shows you what you really understand.
        </p>
        <ul className="mt-10 space-y-4">
          {CAPABILITIES.map((c) => (
            <li key={c.text} className="flex items-start gap-3.5 text-body leading-relaxed text-white/80">
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
                <c.icon className="size-4" aria-hidden />
              </span>
              <span className="pt-1">{c.text}</span>
            </li>
          ))}
        </ul>
      </div>

      <div
        aria-hidden
        className="flex max-w-md items-center gap-4 rounded-2xl bg-white/[0.06] p-4 ring-1 ring-white/10 backdrop-blur-md"
      >
        <Orb size={40} active />
        <div className="min-w-0 flex-1">
          <p className="text-micro font-medium tracking-wide text-white/50 uppercase">Mira · interviewer</p>
          <p className="mt-0.5 text-body leading-snug text-white/90">
            Walk me through why you reached for a hash map here.
          </p>
        </div>
        <Waveform bars={10} className="h-5 text-white/60" barClassName="w-[2px]" />
      </div>
    </aside>
  );
}
