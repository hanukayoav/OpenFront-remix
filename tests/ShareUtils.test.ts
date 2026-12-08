// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../resources/lang/en.json";
import {
  buildLobbyInviteUrl,
  buildMatchRecapText,
  copyTextWithFallback,
} from "../src/client/utilities/ShareUtils";

function translateEn(
  key: string,
  params?: Record<string, string | number>,
): string {
  const parts = key.split(".");
  let current: unknown = en;
  for (const part of parts) {
    if (current && typeof current === "object" && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return key;
    }
  }
  let text = typeof current === "string" ? current : key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.split(`{${k}}`).join(String(v));
    }
  }
  return text;
}

describe("ShareUtils", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("builds direct lobby invite URLs with and without lobby query parameters", () => {
    expect(
      buildLobbyInviteUrl({
        lobbyId: "abc12345",
        lobbySuffix: "xy9z1",
        includeLobbyQuery: true,
        origin: "https://frontierx.example",
        workerPath: "w0",
      }),
    ).toBe("https://frontierx.example/w0/game/abc12345?lobby&s=xy9z1");

    expect(
      buildLobbyInviteUrl({
        lobbyId: "abc12345",
        includeLobbyQuery: true,
        origin: "https://frontierx.example",
        workerPath: "w1",
      }),
    ).toBe("https://frontierx.example/w1/game/abc12345?lobby");

    expect(
      buildLobbyInviteUrl({
        lobbyId: "abc12345",
        includeLobbyQuery: false,
        origin: "https://frontierx.example",
        workerPath: "w2",
      }),
    ).toBe("https://frontierx.example/w2/game/abc12345");
  });

  it("formats a concise match recap with outcome, stats, turning points, and rivalry highlight", () => {
    const recap = buildMatchRecapText({
      outcomeLine: "You Won!",
      mapName: "Australia",
      gameModeLabel: "Free For All",
      durationSeconds: 325,
      territoryPercent: 81.4,
      eliminations: 3,
      betrayals: 1,
      turningPoints: [
        {
          id: "tp-1",
          tick: 1200,
          elapsedSeconds: 120,
          category: "territory_swing",
          badgeKey: "turning_points.badge.territory_swing",
          descriptionKey: "turning_points.desc.territory_surge",
          params: { player: "Alice", percent: 14 },
          highlight: true,
          score: 90,
        },
        {
          id: "tp-2",
          tick: 2800,
          elapsedSeconds: 280,
          category: "revenge",
          badgeKey: "turning_points.badge.revenge",
          descriptionKey: "turning_points.desc.revenge_elimination",
          params: { attacker: "Alice", victim: "Bob" },
          highlight: true,
          score: 110,
        },
      ],
      rivalryRecap: [
        {
          opponentName: "Bob",
          eliminationsByMeBefore: 1,
          eliminationsByThemBefore: 2,
          eliminatedThemThisMatch: true,
          eliminatedByThemThisMatch: false,
          revengeThisMatch: true,
          betrayedThisMatch: false,
        },
      ],
      translate: translateEn,
    });

    expect(recap).toContain("FrontierX Match Recap: You Won!");
    expect(recap).toContain("Map: Australia | Free For All | Duration: 05:25");
    expect(recap).toContain("Territory: 81% | Eliminations: 3 | Betrayals: 1");
    expect(recap).toContain("What Decided It:");
    expect(recap).toContain("02:00 Alice surged by +14%");
    expect(recap).toContain("04:40 Alice claimed revenge");
    expect(recap).toContain(
      "Rivalry: Revenge settled against nemesis Bob (2-2 all time)",
    );
    expect(recap).not.toContain("\u2014");
  });

  it("uses navigator.clipboard first, falls back to execCommand, and reports failure when blocked", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const first = await copyTextWithFallback("hello");
    expect(first).toEqual({ ok: true, method: "clipboard" });
    expect(writeText).toHaveBeenCalledWith("hello");

    // Simulate clipboard permission denied -> execCommand succeeds.
    writeText.mockRejectedValueOnce(new Error("Permission denied"));
    const execCommand = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, "execCommand", {
      value: execCommand,
      configurable: true,
    });

    const second = await copyTextWithFallback("fallback-text");
    expect(second).toEqual({ ok: true, method: "execCommand" });
    expect(execCommand).toHaveBeenCalledWith("copy");

    // Simulate both blocked -> returns ok: false so UI can show manual copy box.
    writeText.mockRejectedValueOnce(new Error("Permission denied"));
    execCommand.mockReturnValueOnce(false);
    const third = await copyTextWithFallback("blocked-text");
    expect(third).toEqual({ ok: false, method: "none" });
  });
});
