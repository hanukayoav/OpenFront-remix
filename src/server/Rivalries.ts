import { z } from "zod";
import { RivalryRecord, RivalryRecordSchema } from "../core/ApiSchemas";
import { logger } from "./Logger";
import { ServerEnv } from "./ServerEnv";

const log = logger.child({ component: "Rivalries" });

const RivalryMatchLookupResponseSchema = z.object({
  rivalriesByPublicId: z.record(z.string(), z.array(RivalryRecordSchema)),
});

export interface ReportMatchRivalriesPayload {
  gameId: string;
  participants: Array<{
    publicId: string;
    username: string;
  }>;
  pairs: Array<{
    actorPublicId: string;
    targetPublicId: string;
    eliminations: number;
    clashes: number;
    betrayals: number;
  }>;
}

/**
 * Fetch cross-match rivalry records for signed-in players in a starting lobby.
 * Uses a 1.5s timeout to fit inside the 2s prestart-to-start window.
 * Throws on timeout or invalid response so callers fail open.
 */
export async function fetchMatchRivalries(
  publicIds: string[],
): Promise<Record<string, RivalryRecord[]>> {
  const unique = Array.from(
    new Set(publicIds.map((id) => id.trim()).filter((id) => id.length > 0)),
  );
  if (unique.length < 2) {
    return {};
  }
  const response = await fetch(
    `${ServerEnv.internalApiBase()}/rivalries/match-lookup`,
    {
      method: "POST",
      signal: AbortSignal.timeout(1500),
      headers: {
        "Content-Type": "application/json",
        "x-api-key": ServerEnv.apiKey(),
      },
      body: JSON.stringify({ publicIds: unique.slice(0, 250) }),
    },
  );
  if (!response.ok) {
    throw new Error(`rivalries/match-lookup returned ${response.status}`);
  }
  const parsed = RivalryMatchLookupResponseSchema.safeParse(
    await response.json(),
  );
  if (!parsed.success) {
    throw new Error(
      `rivalries/match-lookup returned malformed response: ${parsed.error.message}`,
    );
  }
  return parsed.data.rivalriesByPublicId;
}

/**
 * Persist consensus head-to-head match outcomes for signed-in players.
 * Best effort: logs failures without interrupting match cleanup.
 */
export async function reportMatchRivalries(
  payload: ReportMatchRivalriesPayload,
): Promise<void> {
  if (payload.participants.length < 2 || payload.pairs.length === 0) {
    return;
  }
  try {
    const response = await fetch(
      `${ServerEnv.internalApiBase()}/rivalries/match-summary`,
      {
        method: "POST",
        signal: AbortSignal.timeout(4000),
        headers: {
          "Content-Type": "application/json",
          "x-api-key": ServerEnv.apiKey(),
        },
        body: JSON.stringify(payload),
      },
    );
    if (!response.ok) {
      log.warn("Failed to record match rivalries", {
        gameID: payload.gameId,
        status: response.status,
      });
    }
  } catch (error) {
    log.warn("Error reporting match rivalries", {
      gameID: payload.gameId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
