import {
  formatMatchTimestamp,
  type TurningPointItem,
} from "../../core/game/TurningPointsTracker";
import { ClientEnv } from "../ClientEnv";
import { crazyGamesSDK } from "../CrazyGamesSDK";

export interface LobbyInviteUrlOptions {
  lobbyId: string;
  lobbySuffix?: string;
  includeLobbyQuery?: boolean;
  origin?: string;
  workerPath?: string;
}

export interface CopyResult {
  ok: boolean;
  method: "clipboard" | "execCommand" | "none";
}

export interface MatchRecapRivalItem {
  opponentName: string;
  eliminationsByMeBefore: number;
  eliminationsByThemBefore: number;
  eliminatedThemThisMatch: boolean;
  eliminatedByThemThisMatch: boolean;
  revengeThisMatch: boolean;
  betrayedThisMatch: boolean;
}

export interface MatchRecapInput {
  outcomeLine: string;
  mapName?: string | null;
  gameModeLabel?: string | null;
  durationSeconds?: number | null;
  territoryPercent?: number | null;
  eliminations?: number | null;
  betrayals?: number | null;
  turningPoints: readonly TurningPointItem[];
  rivalryRecap: readonly MatchRecapRivalItem[];
  translate: (key: string, params?: Record<string, string | number>) => string;
}

/**
 * Build a direct shareable invite URL for a lobby, preserving query parameters
 * when present.
 */
export function buildLobbyInviteUrl(options: LobbyInviteUrlOptions): string {
  const lobbyId = options.lobbyId.trim();
  if (!lobbyId) {
    return "";
  }
  if (crazyGamesSDK.isOnCrazyGames()) {
    const link = crazyGamesSDK.createInviteLink(lobbyId);
    if (link !== null) {
      return link;
    }
  }
  const origin =
    options.origin ??
    (typeof window !== "undefined" ? window.location.origin : "");
  const workerPath = options.workerPath ?? ClientEnv.workerPath(lobbyId);
  const normalizedWorker = workerPath.replace(/^\/+|\/+$/g, "");
  const basePath = normalizedWorker
    ? `${origin}/${normalizedWorker}/game/${encodeURIComponent(lobbyId)}`
    : `${origin}/game/${encodeURIComponent(lobbyId)}`;

  if (options.includeLobbyQuery) {
    const suffix = options.lobbySuffix?.trim();
    if (suffix) {
      return `${basePath}?lobby&s=${encodeURIComponent(suffix)}`;
    }
    return `${basePath}?lobby`;
  }
  return basePath;
}

/**
 * Copy text to the clipboard using the async Clipboard API with a hidden
 * textarea fallback when permissions or secure-context APIs are unavailable.
 */
export async function copyTextWithFallback(text: string): Promise<CopyResult> {
  if (!text) {
    return { ok: false, method: "none" };
  }

  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return { ok: true, method: "clipboard" };
    } catch {
      // Fall through to execCommand fallback.
    }
  }

  if (typeof document !== "undefined" && document.body) {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    try {
      textarea.focus();
      textarea.select();
      textarea.setSelectionRange(0, text.length);
      const copied =
        typeof document.execCommand === "function" &&
        document.execCommand("copy");
      if (copied) {
        return { ok: true, method: "execCommand" };
      }
    } catch {
      // Clipboard blocked; caller should show manual copy fallback.
    } finally {
      document.body.removeChild(textarea);
    }
  }

  return { ok: false, method: "none" };
}

/**
 * Format a concise plain-text match recap for sharing after a match.
 */
export function buildMatchRecapText(input: MatchRecapInput): string {
  const { translate } = input;
  const lines: string[] = [];

  lines.push(
    translate("share.recap_header", {
      outcome: input.outcomeLine,
    }),
  );

  const metaParts: string[] = [];
  if (input.mapName) {
    metaParts.push(translate("share.recap_map", { map: input.mapName }));
  }
  if (input.gameModeLabel) {
    metaParts.push(input.gameModeLabel);
  }
  if (
    typeof input.durationSeconds === "number" &&
    Number.isFinite(input.durationSeconds) &&
    input.durationSeconds >= 0
  ) {
    metaParts.push(
      translate("share.recap_duration", {
        time: formatMatchTimestamp(input.durationSeconds),
      }),
    );
  }
  if (metaParts.length > 0) {
    lines.push(metaParts.join(" | "));
  }

  const statParts: string[] = [];
  if (
    typeof input.territoryPercent === "number" &&
    Number.isFinite(input.territoryPercent)
  ) {
    statParts.push(
      translate("share.recap_territory", {
        percent: Math.max(0, Math.round(input.territoryPercent)),
      }),
    );
  }
  if (
    typeof input.eliminations === "number" &&
    Number.isFinite(input.eliminations) &&
    input.eliminations > 0
  ) {
    statParts.push(
      translate("share.recap_eliminations", {
        count: input.eliminations,
      }),
    );
  }
  if (
    typeof input.betrayals === "number" &&
    Number.isFinite(input.betrayals) &&
    input.betrayals > 0
  ) {
    statParts.push(
      translate("share.recap_betrayals", {
        count: input.betrayals,
      }),
    );
  }
  if (statParts.length > 0) {
    lines.push(statParts.join(" | "));
  }

  const topPoints = input.turningPoints.slice(0, 3);
  if (topPoints.length > 0) {
    lines.push(translate("share.recap_turning_points_heading"));
    for (const point of topPoints) {
      const time = formatMatchTimestamp(point.elapsedSeconds);
      const desc = translate(point.descriptionKey, point.params);
      lines.push(`- ${time} ${desc}`);
    }
  }

  if (input.rivalryRecap.length > 0) {
    const primary = input.rivalryRecap[0];
    const newMe =
      primary.eliminationsByMeBefore +
      (primary.eliminatedThemThisMatch ? 1 : 0);
    const newThem =
      primary.eliminationsByThemBefore +
      (primary.eliminatedByThemThisMatch ? 1 : 0);
    const statusKey = primary.revengeThisMatch
      ? "rivalries.recap.revenge"
      : primary.eliminatedThemThisMatch
        ? "rivalries.recap.eliminated_them"
        : primary.eliminatedByThemThisMatch
          ? "rivalries.recap.eliminated_by_them"
          : "rivalries.recap.betrayal";
    const statusText = translate(statusKey, { name: primary.opponentName });
    const scoreText = translate("rivalries.recap.score", {
      you: newMe,
      them: newThem,
    });
    lines.push(
      `${translate("share.recap_rivalry_prefix")} ${statusText} (${scoreText})`,
    );
  }

  return lines.join("\n");
}
