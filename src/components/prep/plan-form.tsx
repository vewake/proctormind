"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { ChevronDown } from "@/components/icons";
import { api } from "@/lib/api";
import { HOURS_PER_WEEK_OPTIONS, type PrepPlanInput, type PrepPlanRecord } from "@/lib/prep";
import { ROLE_PRESETS } from "@/lib/roles";
import type { RoleId } from "@/lib/types";
import { cn } from "@/lib/utils";

function todayPlus(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Create / edit a prep plan. On save the page refreshes with the new schedule. */
export function PlanForm({
  initial,
  defaults,
  onDone,
  submitLabel = "Build my plan",
}: {
  initial?: PrepPlanRecord | null;
  defaults: { roleId: RoleId; targetRole: string };
  onDone?: () => void;
  submitLabel?: string;
}) {
  const router = useRouter();
  const [roleId, setRoleId] = React.useState<RoleId>(initial?.roleId ?? defaults.roleId);
  const [title, setTitle] = React.useState(initial?.targetRole ?? defaults.targetRole);
  const [hasDate, setHasDate] = React.useState(initial ? initial.interviewDate != null : true);
  const [date, setDate] = React.useState(initial?.interviewDate ?? todayPlus(21));
  const [hours, setHours] = React.useState(String(initial?.hoursPerWeek ?? 5));
  const [jd, setJd] = React.useState(initial?.jobDescription ?? "");
  const [showJd, setShowJd] = React.useState(Boolean(initial?.jobDescription));
  const [saving, setSaving] = React.useState(false);
  const min = todayPlus(1);

  const onRole = (id: RoleId) => {
    setRoleId(id);
    // keep a custom title; replace one that was just another preset's label
    if (!title.trim() || ROLE_PRESETS.some((p) => p.label === title.trim())) {
      setTitle(ROLE_PRESETS.find((p) => p.id === id)?.label ?? title);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hasDate && (!date || date < min)) {
      toast.error("Pick an interview date after today — or choose “No date yet”.");
      return;
    }
    setSaving(true);
    const body: PrepPlanInput = {
      roleId,
      targetRole: title.trim() || undefined,
      interviewDate: hasDate ? date : null,
      hoursPerWeek: Number(hours),
      jobDescription: jd.trim() || undefined,
    };
    try {
      await api("/api/prep/plan", { method: "PUT", body });
      toast.success(initial ? "Plan updated" : "Your plan is ready");
      onDone?.();
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save your plan");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Role" htmlFor="plan-role">
          <Select
            aria-label="Role"
            value={roleId}
            onValueChange={onRole}
            options={ROLE_PRESETS.map((p) => ({ value: p.id, label: p.label, description: p.blurb }))}
          />
        </Field>
        <Field label="Job title" htmlFor="plan-title" hint="As it appears on the posting (optional)">
          <Input id="plan-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. ML Engineer, Payments" />
        </Field>
      </div>

      <Field label="Interview date">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Segmented
            aria-label="Do you have a date?"
            value={hasDate ? "date" : "none"}
            onChange={(v) => setHasDate(v === "date")}
            options={[
              { value: "date", label: "I have a date" },
              { value: "none", label: "No date yet" },
            ]}
          />
          {hasDate && (
            <Input
              type="date"
              aria-label="Interview date"
              className="sm:w-48"
              value={date}
              min={min}
              onChange={(e) => setDate(e.target.value)}
            />
          )}
        </div>
        {!hasDate && <p className="text-caption text-fg-subtle">We&rsquo;ll plan four weeks and adjust as you go.</p>}
      </Field>

      <Field label="Time you can give it">
        <Segmented
          aria-label="Hours per week"
          fullWidth
          value={hours}
          onChange={setHours}
          options={HOURS_PER_WEEK_OPTIONS.map((h) => ({ value: String(h), label: `${h} h / week` }))}
        />
      </Field>

      <div>
        <button
          type="button"
          onClick={() => setShowJd((v) => !v)}
          aria-expanded={showJd}
          className="inline-flex cursor-pointer items-center gap-1.5 text-small font-medium text-fg-muted hover:text-fg"
        >
          <ChevronDown className={cn("size-4 transition-transform", showJd && "rotate-180")} aria-hidden />
          Paste the job description <span className="font-normal text-fg-subtle">— optional, sharpens your focus topics</span>
        </button>
        {showJd && (
          <Textarea
            aria-label="Job description"
            className="mt-2 min-h-36"
            value={jd}
            maxLength={20_000}
            onChange={(e) => setJd(e.target.value)}
            placeholder="Paste the responsibilities and requirements…"
          />
        )}
      </div>

      <div className="flex items-center justify-end gap-2">
        {onDone && (
          <Button type="button" variant="ghost" onClick={onDone} disabled={saving}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={saving}>
          {saving ? (jd.trim() && jd !== initial?.jobDescription ? "Reading the job description…" : "Saving…") : submitLabel}
        </Button>
      </div>
    </form>
  );
}
