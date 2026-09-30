import type { ConceptualQuestion } from "@/lib/types";
import { systemsConcepts } from "./systems";
import { backendWebConcepts } from "./backend-web";
import { frontendMobileConcepts } from "./frontend-mobile";
import { fundamentalsConcepts } from "./fundamentals";
import { behavioralConcepts, mlConcepts } from "./ml-behavioral";
import { mlCoreConcepts } from "./ml-core";

export const conceptualQuestions: ConceptualQuestion[] = [
  ...systemsConcepts,
  ...backendWebConcepts,
  ...frontendMobileConcepts,
  ...fundamentalsConcepts,
  ...mlConcepts,
  ...mlCoreConcepts,
  ...behavioralConcepts,
];
