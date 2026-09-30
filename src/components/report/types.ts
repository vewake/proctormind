/** Client-safe view types for the report page (the stored `InterviewReport` lives in @/lib/types). */

/** Per-item details the report page shows next to the stored report (read fresh from the DB). */
export interface ReportItemExtras {
  itemId: string;
  prompt: string | null;
  options: string[] | null;
  /** MCQ answer revealed for skipped questions (the session is over) */
  answer: { index: number; explanation: string } | null;
  code: { language: string; code: string; isDraft: boolean } | null;
  answerText: string | null;
  /** interviewer-side analysis notes on the candidate's explanations for this item */
  notes: string[];
  claimedComplexity: string | null;
  generated: boolean;
  /** the candidate's most substantive spoken explanation on this item (clipped) */
  explanation: string | null;
  /** the interviewer's follow-up question to that explanation */
  followUp: string | null;
  /** practice: the topic this question was about (display label) */
  topic: string | null;
}
