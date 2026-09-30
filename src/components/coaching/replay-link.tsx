import Link from "next/link";
import { Play } from "@/components/icons";
import { Button } from "@/components/ui/button";

/**
 * "Watch replay" button for a session (report page, dashboard rows). Server- and client-safe.
 *   <ReplayLink interviewId={report.interviewId} />
 */
export function ReplayLink({
  interviewId,
  label = "Watch replay",
  variant = "secondary",
  size = "sm",
  className,
}: {
  interviewId: string;
  label?: string;
  variant?: "secondary" | "outline" | "ghost" | "primary";
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <Button asChild variant={variant} size={size} className={className}>
      <Link href={`/replay/${encodeURIComponent(interviewId)}`}>
        <Play weight="fill" aria-hidden />
        {label}
      </Link>
    </Button>
  );
}
