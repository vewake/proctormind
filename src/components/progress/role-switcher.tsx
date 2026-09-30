"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Select } from "@/components/ui/select";
import type { RoleId } from "@/lib/types";

/** Role filter for /progress (?role=). Roles you've practiced say how many sessions they have. */
export function RoleSwitcher({ value, roles }: { value: RoleId; roles: { id: RoleId; label: string; sessions: number }[] }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [role, setRole] = React.useOptimistic(value);
  const ordered = [...roles].sort((a, b) => Number(b.sessions > 0) - Number(a.sessions > 0));
  return (
    <div className="flex items-center gap-2.5" aria-busy={pending || undefined}>
      <span className="text-small text-fg-muted" aria-hidden>
        Role
      </span>
      <Select<RoleId>
        aria-label="Show progress for role"
        className="w-[15rem] max-w-[calc(100vw-6rem)]"
        disabled={pending}
        value={role}
        onValueChange={(v) =>
          start(() => {
            setRole(v);
            router.push(`/progress?role=${v}`, { scroll: false });
          })
        }
        options={ordered.map((r) => ({
          value: r.id,
          label: r.label,
          description: r.sessions ? `${r.sessions} session${r.sessions === 1 ? "" : "s"}` : "No sessions yet",
        }))}
      />
    </div>
  );
}
