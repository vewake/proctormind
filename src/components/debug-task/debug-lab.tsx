"use client";
import * as React from "react";
import { MessageSquareText, Wrench } from "@/components/icons";
import { Segmented } from "@/components/ui/segmented";
import type { DebugTaskSummary, PublicDebugTask, PublicReviewTask, ReviewTaskSummary } from "@/lib/formats";
import { FixPanel } from "./fix-panel";
import { ReviewPanel } from "./review-panel";

export type DebugTab = "fix" | "review";

export interface DebugLabProps {
  tab: DebugTab;
  tasks: DebugTaskSummary[];
  task: PublicDebugTask | null;
  reviews: ReviewTaskSummary[];
  review: PublicReviewTask | null;
  runnerAvailable: boolean;
  canGenerateDebug: boolean;
  canGenerateReview: boolean;
}

/** /labs/debug: "Fix the bug" and "Review this change". Both panels stay mounted so switching keeps your work. */
export function DebugLab(props: DebugLabProps) {
  const [tab, setTab] = React.useState<DebugTab>(props.tab);

  const change = (t: DebugTab) => {
    setTab(t);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", t);
    window.history.replaceState(null, "", url);
  };

  return (
    <div className="flex flex-col gap-6">
      <Segmented
        value={tab}
        onChange={change}
        className="w-fit"
        options={[
          {
            value: "fix",
            label: (
              <>
                <Wrench className="size-4" /> Fix the bug
              </>
            ),
          },
          {
            value: "review",
            label: (
              <>
                <MessageSquareText className="size-4" /> Review this change
              </>
            ),
          },
        ]}
      />
      <div hidden={tab !== "fix"}>
        <FixPanel tasks={props.tasks} initial={props.task} runnerAvailable={props.runnerAvailable} canGenerate={props.canGenerateDebug} />
      </div>
      <div hidden={tab !== "review"}>
        <ReviewPanel reviews={props.reviews} initial={props.review} canGenerate={props.canGenerateReview} />
      </div>
    </div>
  );
}
