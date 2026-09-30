import "server-only";

/** Resume intelligence: extraction, parsing (LLM / vision / heuristic), focus areas, profile storage. */
export { extractText, MAX_RESUME_BYTES, type ExtractedResume } from "./extract";
export { parseResume, parseResumeImage, type ParseOutcome } from "./parse";
export { heuristicParse } from "./heuristic";
export { normalizeProfile, profileToText, tagStrengths, SKILL_CATEGORIES, type RawResume } from "./normalize";
export { computeFocusAreas, explainFocusAreas, focusAreasFor, matchRoleTemplate, ROLE_TEMPLATES, type FocusArea } from "./focus";
export { tagsForSkill, tagsInText } from "./lexicon";
export { SAMPLE_RESUME_FILE_NAME, SAMPLE_RESUME_TEXT } from "./sample";
export {
  getProfileView,
  saveParsedResume,
  toProfileView,
  updateProfile,
  type ProfilePatch,
  type ProfileUpdateResult,
} from "./profile";
