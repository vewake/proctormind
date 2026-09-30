/**
 * Landing sections that present ProctorMind as a whole interview-prep platform.
 * Server sections (PlatformJourney, LabsShowcase, CoachingRow) render their illustrations as client islands;
 * RolesStrip and PlatformFaq are client components. PLATFORM_FAQS is plain data (server-safe).
 */
export { PlatformJourney } from "./journey";
export { RolesStrip } from "./roles-strip";
export { LabsShowcase } from "./labs-showcase";
export { CoachingRow } from "./coaching-row";
export { PlatformFaq } from "./faq";
export { PLATFORM_FAQS, type FaqEntry } from "./faq-data";
