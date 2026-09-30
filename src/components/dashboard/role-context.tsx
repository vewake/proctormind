"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { RoleChip, useProfileRole, type RoleValue } from "@/components/shell/role-chip";

type Ctx = { role: RoleValue; change: (next: RoleValue) => void };
const RoleContext = React.createContext<Ctx | null>(null);

/**
 * Holds the dashboard's role so the greeting chip and the quick-practice card stay in sync; a switch saves the
 * profile default optimistically. Server-rendered sections pass through as children and are refreshed once the switch
 * is saved (today's challenge is picked per role).
 */
export function DashboardRoleProvider({ initial, children }: { initial: RoleValue; children: React.ReactNode }) {
  const router = useRouter();
  const { role, change } = useProfileRole(initial, { onSaved: () => router.refresh() });
  const value = React.useMemo<Ctx>(() => ({ role, change: (next) => void change(next) }), [role, change]);
  return <RoleContext.Provider value={value}>{children}</RoleContext.Provider>;
}

export function useDashboardRole(): Ctx {
  const ctx = React.useContext(RoleContext);
  if (!ctx) throw new Error("useDashboardRole must be used inside DashboardRoleProvider");
  return ctx;
}

export function DashboardRoleChip() {
  const { role, change } = useDashboardRole();
  return <RoleChip value={role} onChange={change} />;
}
