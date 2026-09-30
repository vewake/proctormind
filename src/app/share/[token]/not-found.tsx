import Link from "next/link";
import { Button } from "@/components/ui/button";
import { StatusPage } from "@/components/shell/status-page";

/** Unknown, expired or turned-off share links. Deliberately doesn't say which. */
export default function ShareNotFound() {
  return (
    <StatusPage
      code="404"
      title="This link isn’t available."
      description="It may have expired, or the person who shared it turned it off. Ask them for a new link."
      actions={
        <Button asChild variant="secondary" size="lg" className="w-full sm:w-auto">
          <Link href="/">Go to ProctorMind</Link>
        </Button>
      }
    />
  );
}
