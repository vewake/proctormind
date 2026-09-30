import { cn } from "@/lib/utils";
import { tagLabel } from "./labels";

/**
 * The computed focus areas as plain chips. A tag found in the resume is something the candidate built;
 * anything else is a role expectation the resume doesn't show yet.
 */
export function FocusAreas({
  focusAreas,
  resumeTags,
  className,
}: {
  focusAreas: string[];
  resumeTags: string[];
  className?: string;
}) {
  const inResume = new Set(resumeTags);
  const fromResume = focusAreas.filter((t) => inResume.has(t));
  const forRole = focusAreas.filter((t) => !inResume.has(t));

  if (focusAreas.length === 0) {
    return <p className={cn("text-small text-fg-muted", className)}>Add a resume or a target role to see focus areas.</p>;
  }

  return (
    <div className={cn("flex flex-col gap-5", className)}>
      {fromResume.length > 0 && <FocusGroup tone="accent" title="From your resume" tags={fromResume} />}
      {forRole.length > 0 && <FocusGroup tone="orange" title="Also expected for your role" tags={forRole} />}
    </div>
  );
}

function FocusGroup({ tone, title, tags }: { tone: "accent" | "orange"; title: string; tags: string[] }) {
  return (
    <section aria-label={title}>
      <h4 className="text-caption font-medium text-fg-muted">{title}</h4>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {tags.map((t) => (
          <li
            key={t}
            className={cn(
              "rounded-full px-2.5 py-1 text-caption font-medium",
              tone === "accent" ? "bg-accent-soft text-accent" : "bg-orange-soft text-orange-fg",
            )}
          >
            {tagLabel(t)}
          </li>
        ))}
      </ul>
    </section>
  );
}
