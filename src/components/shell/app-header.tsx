"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { motion } from "motion/react";
import { toast } from "sonner";
import {
  CalendarDays,
  ChatCenteredText,
  Check,
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  Sun,
  UserRound,
  type IconType,
  ChartLineUp,
  Briefcase,
  AudioLines,
  FileUser,
  Flask,
  BookmarkSimple,
  ShieldCheck,
  Gauge,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownLabel,
  DropdownSeparator,
  DropdownTrigger,
} from "@/components/ui/dropdown";
import { Logo } from "@/components/ui/logo";
import { Avatar } from "@/components/ui/misc";
import { useTheme } from "@/components/ui/use-theme";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { CommandHint } from "@/components/command/command-hint";

interface NavItem {
  href: string;
  label: string;
  icon: IconType;
  /** path prefixes that light this item up */
  match: string[];
}

/** Main navigation (always visible on desktop). Starting a session is the one CTA on the right, not a nav item. */
const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, match: ["/dashboard", "/report", "/replay"] },
  { href: "/plan", label: "Plan", icon: CalendarDays, match: ["/plan", "/review"] },
  { href: "/progress", label: "Progress", icon: ChartLineUp, match: ["/progress"] },
  { href: "/stories", label: "Stories", icon: ChatCenteredText, match: ["/stories"] },
  { href: "/profile", label: "Profile", icon: UserRound, match: ["/profile"] },
];

/**
 * Secondary destinations: a "More" menu on desktop, listed after NAV in the mobile menu. Add new sections here
 * (e.g. Progress, Drills) rather than widening the main bar; the menu appears as soon as this has an entry.
 */
const MORE_NAV: NavItem[] = [
  { href: "/onsite", label: "Onsite loop", icon: Briefcase, match: ["/onsite"] },
  { href: "/labs", label: "Labs", icon: Flask, match: ["/labs"] },
  { href: "/saved", label: "Saved", icon: BookmarkSimple, match: ["/saved"] },
  { href: "/drills", label: "Drills", icon: AudioLines, match: ["/drills"] },
  { href: "/resume-coach", label: "Resume coach", icon: FileUser, match: ["/resume-coach"] },
];

const ALL_NAV = [...NAV, ...MORE_NAV];

const START_HREF = "/interview/new";

export interface ShellUser {
  name: string;
  email: string;
  /** owner accounts (ADMIN_EMAILS) see an Admin link */
  isAdmin?: boolean;
}

function useSignOut() {
  const router = useRouter();
  const [signingOut, setSigningOut] = React.useState(false);
  const signOut = async () => {
    setSigningOut(true);
    try {
      await api("/api/auth/logout", { method: "POST" });
      router.replace("/");
      router.refresh();
    } catch {
      setSigningOut(false);
      toast.error("Couldn’t sign you out. Please try again.");
    }
  };
  return { signingOut, signOut };
}

export function AppHeader({ user }: { user: ShellUser }) {
  const pathname = usePathname();
  const active = ALL_NAV.find((n) => n.match.some((m) => pathname === m || pathname.startsWith(`${m}/`)))?.href;
  const onSetup = pathname === START_HREF || pathname.startsWith(`${START_HREF}/`);

  return (
    <header className="glass sticky top-0 z-40 border-b border-line">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-2 px-4 sm:px-6">
        <Link href="/dashboard" aria-label="ProctorMind dashboard" className="mr-2 rounded-lg md:mr-6">
          <Logo />
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {NAV.map((n) => {
            const isActive = active === n.href;
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "relative rounded-full px-3.5 py-1.5 text-small font-medium transition-colors",
                  isActive ? "text-fg" : "text-fg-muted hover:text-fg",
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId="app-nav-active"
                    className="absolute inset-0 rounded-full bg-surface-2 ring-1 ring-line"
                    transition={{ type: "spring", bounce: 0.18, duration: 0.45 }}
                  />
                )}
                <span className="relative">{n.label}</span>
              </Link>
            );
          })}
          {MORE_NAV.length > 0 && <MoreMenu active={active} />}
        </nav>

        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          <CommandHint className="md:hidden lg:inline-flex" />
          {!onSetup && (
            <Button asChild size="sm">
              <Link href={START_HREF}>
                <Plus weight="bold" />
                <span className="sm:hidden">Start</span>
                <span className="hidden sm:inline">Start session</span>
              </Link>
            </Button>
          )}
          <UserMenu user={user} className="hidden md:inline-flex" />
          <MobileMenu user={user} active={active} />
        </div>
      </div>
    </header>
  );
}

/** Desktop overflow for MORE_NAV. */
function MoreMenu({ active }: { active: string | undefined }) {
  const inMore = MORE_NAV.some((n) => n.href === active);
  return (
    <Dropdown modal={false}>
      <DropdownTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex cursor-pointer items-center gap-1 rounded-full px-3.5 py-1.5 text-small font-medium transition-colors data-[state=open]:bg-surface-2",
            inMore ? "bg-surface-2 text-fg ring-1 ring-line" : "text-fg-muted hover:text-fg",
          )}
        >
          More
          <ChevronDown className="size-3.5" aria-hidden />
        </button>
      </DropdownTrigger>
      <DropdownContent align="start" className="w-56">
        {MORE_NAV.map((n) => (
          <DropdownItem key={n.href} asChild>
            <Link href={n.href} aria-current={active === n.href ? "page" : undefined}>
              <n.icon />
              <span className="flex-1">{n.label}</span>
              {active === n.href && <Check weight="bold" className="text-accent!" />}
            </Link>
          </DropdownItem>
        ))}
      </DropdownContent>
    </Dropdown>
  );
}

function ThemeItem() {
  const { dark, toggle } = useTheme();
  return (
    <DropdownItem
      onSelect={(e) => {
        // keep the menu open so the change is visible in place
        e.preventDefault();
        toggle();
      }}
    >
      {dark ? <Sun /> : <Moon />}
      {dark ? "Light mode" : "Dark mode"}
    </DropdownItem>
  );
}

function AccountLabel({ user }: { user: ShellUser }) {
  return (
    <DropdownLabel className="flex items-center gap-3 px-2.5 py-2.5">
      <Avatar name={user.name} className="size-9 text-small" />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-small font-medium text-fg">{user.name}</span>
        <span className="truncate text-caption text-fg-subtle">{user.email}</span>
      </span>
    </DropdownLabel>
  );
}

function SignOutItem() {
  const { signingOut, signOut } = useSignOut();
  return (
    <DropdownItem
      disabled={signingOut}
      onSelect={(e) => {
        e.preventDefault();
        void signOut();
      }}
      className="data-[disabled]:opacity-50"
    >
      <LogOut />
      {signingOut ? "Signing out…" : "Sign out"}
    </DropdownItem>
  );
}

/** Desktop: the avatar opens the account menu. */
function UserMenu({ user, className }: { user: ShellUser; className?: string }) {
  return (
    <Dropdown modal={false}>
      <DropdownTrigger asChild>
        <button
          type="button"
          aria-label={`Account menu for ${user.name}`}
          className={cn(
            "cursor-pointer rounded-full ring-2 ring-transparent transition-shadow hover:ring-line-strong data-[state=open]:ring-accent/40",
            className,
          )}
        >
          <Avatar name={user.name} />
        </button>
      </DropdownTrigger>
      <DropdownContent className="w-64">
        <AccountLabel user={user} />
        <DropdownSeparator />
        <DropdownItem asChild>
          <Link href="/profile">
            <UserRound />
            Profile
          </Link>
        </DropdownItem>
        <DropdownItem asChild>
          <Link href="/account">
            <ShieldCheck />
            Account & privacy
          </Link>
        </DropdownItem>
        {user.isAdmin && (
          <DropdownItem asChild>
            <Link href="/admin">
              <Gauge />
              Admin
            </Link>
          </DropdownItem>
        )}
        <ThemeItem />
        <DropdownSeparator />
        <SignOutItem />
      </DropdownContent>
    </Dropdown>
  );
}

/** Phones and tablets: one menu with the navigation and the account (no separate avatar button). */
function MobileMenu({ user, active }: { user: ShellUser; active: string | undefined }) {
  return (
    <Dropdown modal={false}>
      <DropdownTrigger asChild>
        <button
          type="button"
          aria-label="Open menu"
          className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg data-[state=open]:bg-surface-2 data-[state=open]:text-fg md:hidden"
        >
          <Menu className="size-[18px]" />
        </button>
      </DropdownTrigger>
      <DropdownContent className="w-[min(18rem,calc(100vw-1.5rem))]">
        <AccountLabel user={user} />
        <DropdownSeparator />
        {ALL_NAV.map((n) => (
          <DropdownItem key={n.href} asChild>
            <Link href={n.href} aria-current={active === n.href ? "page" : undefined}>
              <n.icon />
              <span className="flex-1">{n.label}</span>
              {active === n.href && <Check weight="bold" className="text-accent!" />}
            </Link>
          </DropdownItem>
        ))}
        <DropdownSeparator />
        <DropdownItem asChild>
          <Link href="/account">
            <ShieldCheck />
            Account & privacy
          </Link>
        </DropdownItem>
        {user.isAdmin && (
          <DropdownItem asChild>
            <Link href="/admin">
              <Gauge />
              Admin
            </Link>
          </DropdownItem>
        )}
        <ThemeItem />
        <SignOutItem />
      </DropdownContent>
    </Dropdown>
  );
}
