import type { McqQuestion } from "@/lib/types";
import { quantitativeMcqs } from "./quantitative";
import { logicalMcqs } from "./logical";
import { verbalMcqs } from "./verbal";
import { dbmsMcqs, networkMcqs, osMcqs } from "./cs-core";
import { dsaMcqs, oopMcqs, webMcqs } from "./cs-software";
import { mlMcqs, statisticsMcqs } from "./ml-stats";
import { devopsMcqs, systemDesignMcqs } from "./design-ops";

export const mcqQuestions: McqQuestion[] = [
  ...quantitativeMcqs,
  ...logicalMcqs,
  ...verbalMcqs,
  ...dbmsMcqs,
  ...osMcqs,
  ...networkMcqs,
  ...oopMcqs,
  ...dsaMcqs,
  ...webMcqs,
  ...mlMcqs,
  ...statisticsMcqs,
  ...systemDesignMcqs,
  ...devopsMcqs,
];
