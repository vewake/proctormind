"use client";
import * as React from "react";
import { ArrowLeft, ArrowRight } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FocusAreas } from "@/components/profile/focus-areas";
import { ResumeEditor } from "@/components/profile/resume-editor";
import type { ProfileView, ResumeProfile } from "@/lib/types";
import { StepActions, StepHeader } from "./step-shell";

export function StepReview({
  profile,
  draft,
  onChange,
  onContinue,
  onBack,
  saving,
  headingRef,
}: {
  profile: ProfileView;
  draft: ResumeProfile;
  onChange: (r: ResumeProfile) => void;
  onContinue: () => void;
  onBack: () => void;
  saving: boolean;
  headingRef: React.Ref<HTMLHeadingElement>;
}) {
  return (
    <div>
      <StepHeader index={2} headingRef={headingRef} title="Here's what we found" lead="Check it over and fix anything we missed." />

      {profile.focusAreas.length > 0 && (
        <Card className="mb-4 p-5 sm:p-6">
          <h2 className="mb-4 text-body-lg font-semibold tracking-[-0.01em]">Focus areas</h2>
          <FocusAreas focusAreas={profile.focusAreas} resumeTags={profile.resume?.tags ?? []} />
        </Card>
      )}

      <ResumeEditor value={draft} onChange={onChange} />

      <StepActions>
        <Button variant="ghost" onClick={onBack} disabled={saving} className="w-full sm:w-auto">
          <ArrowLeft aria-hidden />
          Back
        </Button>
        <Button size="lg" variant="contrast" onClick={onContinue} loading={saving} className="w-full sm:w-auto">
          Looks good
          <ArrowRight aria-hidden />
        </Button>
      </StepActions>
    </div>
  );
}
