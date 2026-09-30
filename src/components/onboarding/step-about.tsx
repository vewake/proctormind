"use client";
import * as React from "react";
import { ArrowRight } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/misc";
import { LanguageField, LevelField } from "@/components/profile/preference-fields";
import { RolePresetPicker, RoleTitleField, pickPreset, type RoleDraft } from "@/components/profile/role-picker";
import { rolePreset } from "@/lib/roles";
import type { ExperienceLevel, Language } from "@/lib/types";
import { StepActions, StepHeader } from "./step-shell";

export interface Prefs {
  role: RoleDraft;
  experienceLevel: ExperienceLevel;
  preferredLanguage: Language;
}

export function StepAbout({
  firstName,
  prefs,
  onChange,
  onContinue,
  saving,
  headingRef,
}: {
  firstName: string;
  prefs: Prefs;
  onChange: (p: Prefs) => void;
  onContinue: () => void;
  saving: boolean;
  headingRef: React.Ref<HTMLHeadingElement>;
}) {
  // until the candidate picks a language themselves, it follows the role's usual one
  const [languageTouched, setLanguageTouched] = React.useState(false);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onContinue();
      }}
      noValidate
    >
      <StepHeader
        index={0}
        headingRef={headingRef}
        title={firstName ? `Hi ${firstName}. What are you preparing for?` : "What are you preparing for?"}
        lead="Pick the closest role. It shapes your questions, topics and interviewer — and you can switch any time."
      />
      <div className="space-y-9">
        <RolePresetPicker
          legend="Role"
          name="onboarding-role"
          value={prefs.role.roleId}
          onChange={(roleId) =>
            onChange({
              ...prefs,
              role: pickPreset(prefs.role, roleId),
              preferredLanguage: languageTouched ? prefs.preferredLanguage : rolePreset(roleId).defaultLanguage,
            })
          }
        />
        <RoleTitleField
          id="onboarding-role-title"
          roleId={prefs.role.roleId}
          value={prefs.role.targetRole}
          onChange={(targetRole) => onChange({ ...prefs, role: { ...prefs.role, targetRole } })}
        />
        <LevelField value={prefs.experienceLevel} onChange={(experienceLevel) => onChange({ ...prefs, experienceLevel })} />
        <LanguageField
          value={prefs.preferredLanguage}
          onChange={(preferredLanguage) => {
            setLanguageTouched(true);
            onChange({ ...prefs, preferredLanguage });
          }}
        />
      </div>
      <StepActions>
        <p className="hidden items-center gap-1.5 text-caption text-fg-subtle sm:flex">
          Press <Kbd>Enter</Kbd> to continue
        </p>
        <Button type="submit" size="lg" variant="contrast" loading={saving} className="w-full sm:w-auto">
          Continue
          <ArrowRight aria-hidden />
        </Button>
      </StepActions>
    </form>
  );
}
