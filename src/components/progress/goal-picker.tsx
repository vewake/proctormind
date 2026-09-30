"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Select } from "@/components/ui/select";
import { WEEK_GOALS, WEEK_GOAL_COOKIE } from "@/lib/progress";

/** "5 days a week" picker. Stored in a cookie (per browser) and read on the server. */
export function GoalPicker({ value }: { value: number }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [goal, setGoal] = React.useOptimistic(String(value));
  return (
    <Select
      size="sm"
      aria-label="Weekly goal"
      className="w-auto min-w-[9.5rem]"
      disabled={pending}
      value={goal}
      onValueChange={(v) => {
        document.cookie = `${WEEK_GOAL_COOKIE}=${v}; path=/; max-age=31536000; samesite=lax`;
        start(() => {
          setGoal(v);
          router.refresh();
        });
      }}
      options={WEEK_GOALS.map((n) => ({ value: String(n), label: n === 7 ? "Every day" : `${n} days a week` }))}
    />
  );
}
