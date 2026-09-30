import "server-only";
import { config } from "./config";
import { getRunnerMode } from "./runner";
import type { Capabilities } from "@/lib/types";

export async function getCapabilities(): Promise<Capabilities> {
  return {
    llm: config.llm.enabled,
    deepgram: config.deepgram.enabled,
    runner: await getRunnerMode(),
  };
}
