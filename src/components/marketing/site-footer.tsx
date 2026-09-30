import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { MODE_META } from "@/components/interview/meta";
import { INTERVIEW_MODES, type InterviewMode } from "@/lib/types";
import { Container } from "./section";

export function SiteFooter({ signedIn }: { signedIn: boolean }) {
  const modes = Object.keys(MODE_META) as InterviewMode[];
  const columns = [
    {
      title: "Product",
      links: [
        { label: "Features", href: "#product" },
        { label: "How it works", href: "#how-it-works" },
        { label: "The report", href: "#report" },
        { label: "FAQ", href: "#faq" },
      ],
    },
    {
      title: "Practice",
      links: modes.map((m) => ({
        label: INTERVIEW_MODES[m].label,
        href: signedIn ? `/interview/new?mode=${m}` : "/signup",
      })),
    },
    {
      title: "Account",
      links: signedIn
        ? [
            { label: "Dashboard", href: "/dashboard" },
            { label: "Profile", href: "/profile" },
          ]
        : [
            { label: "Sign in", href: "/login" },
            { label: "Create account", href: "/signup" },
          ],
    },
  ];

  return (
    <footer className="border-t border-line">
      <Container className="grid gap-12 py-16 md:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
        <div className="max-w-xs">
          <Link href="/" aria-label="ProctorMind home" className="inline-flex rounded-lg">
            <Logo />
          </Link>
          <p className="mt-4 text-body leading-relaxed text-fg-muted">
            The assessment that listens. Voice-first interview practice for candidates, placement cells and bootcamps.
          </p>
        </div>
        {columns.map((c) => (
          <nav key={c.title} aria-label={c.title}>
            <p className="text-small font-semibold text-fg">{c.title}</p>
            <ul className="mt-4 space-y-2.5">
              {c.links.map((l) => (
                <li key={l.label}>
                  {l.href.startsWith("#") ? (
                    <a href={l.href} className="text-body text-fg-muted transition-colors hover:text-fg">
                      {l.label}
                    </a>
                  ) : (
                    <Link href={l.href} className="text-body text-fg-muted transition-colors hover:text-fg">
                      {l.label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </Container>
      <Container>
        {/* the rule lives inside the padded container so it lines up with the columns above */}
        <div className="flex flex-col gap-2 border-t border-line py-6 text-caption text-fg-subtle sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} ProctorMind</p>
          <p>Built for people who can explain their code.</p>
        </div>
      </Container>
    </footer>
  );
}
