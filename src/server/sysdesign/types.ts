import "server-only";
import type { DiagramNodeKind, SysDesignLevel, SysDesignStageId } from "@/lib/diagram";
import type { RoleId } from "@/lib/types";

/** One gradeable point of the answer key. */
export interface RubricPoint {
  /** what a strong answer says, one sentence */
  text: string;
  /**
   * lowercase phrases that evidence the point in the notes or on the board (the quick check matches them at a
   * word start, so "shard" also matches "sharding")
   */
  keywords: string[];
  /** also counts as covered when the board has a component of one of these kinds */
  kinds?: DiagramNodeKind[];
}

export interface StageSpec {
  /** guiding question shown to the candidate */
  ask: string;
  /** the answer key (server-only) */
  points: RubricPoint[];
}

/** A full system-design question including its grading key. Never sent to the client as-is. */
export interface SysDesignSpec {
  id: string;
  title: string;
  brief: string;
  constraints: string[];
  level: SysDesignLevel;
  roleIds: RoleId[];
  source: "curated" | "generated";
  stages: Record<SysDesignStageId, StageSpec>;
  /** follow-ups an interviewer would dig into next */
  deepDives: string[];
}
