"use client";
import * as React from "react";
import { ArrowsLeftRight, UserRound } from "@/components/icons";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { DrillAttemptView, PastAnswer } from "@/lib/coaching";
import { PitchTrainer } from "./pitch-trainer";
import { Rerecord } from "./rerecord";

export type DrillTab = "pitch" | "rerecord";

/** /drills body: the two communication drills as tabs (the tab lives in ?tab= so links can target it). */
export function DrillsView({
  deepgram,
  initialTab,
  pitchAttempts,
  answers,
}: {
  deepgram: boolean;
  initialTab: DrillTab;
  pitchAttempts: DrillAttemptView[];
  answers: PastAnswer[];
}) {
  const [tab, setTab] = React.useState<DrillTab>(initialTab);
  const change = (v: string) => {
    const next = v === "rerecord" ? "rerecord" : "pitch";
    setTab(next);
    const url = new URL(window.location.href);
    if (next === "pitch") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
  };
  return (
    <Tabs value={tab} onValueChange={change}>
      <TabsList className="mb-6 sm:mb-8">
        <TabsTrigger value="pitch" className="inline-flex items-center gap-2">
          <UserRound className="size-4" aria-hidden />
          Tell me about yourself
        </TabsTrigger>
        <TabsTrigger value="rerecord" className="inline-flex items-center gap-2">
          <ArrowsLeftRight className="size-4" aria-hidden />
          Re-record an answer
        </TabsTrigger>
      </TabsList>
      <TabsContent value="pitch">
        <PitchTrainer deepgram={deepgram} initialAttempts={pitchAttempts} />
      </TabsContent>
      <TabsContent value="rerecord">
        <Rerecord deepgram={deepgram} answers={answers} />
      </TabsContent>
    </Tabs>
  );
}
