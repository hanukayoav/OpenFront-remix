import { describe, expect, it } from "vitest";
import { Player, PlayerType, UnitType } from "../src/core/game/Game";
import { StatsImpl } from "../src/core/game/StatsImpl";
import {
  formatMatchTimestamp,
  TurningPointsTracker,
} from "../src/core/game/TurningPointsTracker";

function fakePlayer(
  clientID: string | null,
  type: PlayerType = PlayerType.Human,
): Player {
  return {
    type: () => type,
    clientID: () => clientID,
    isPlayer: () => true,
  } as unknown as Player;
}

describe("TurningPointsTracker", () => {
  it("formats match timestamps cleanly", () => {
    expect(formatMatchTimestamp(0)).toBe("00:00");
    expect(formatMatchTimestamp(65)).toBe("01:05");
    expect(formatMatchTimestamp(732)).toBe("12:12");
  });

  it("captures territory swings, troop collapses, lead changes, and decisive events", () => {
    const tracker = new TurningPointsTracker();
    const totalLand = 1000;

    // Early baseline snapshot.
    tracker.recordTickSnapshot(100, totalLand, [
      {
        id: "p1",
        clientID: "c1",
        name: "Alice",
        isAlive: true,
        tilesOwned: 150,
        troops: 40000,
      },
      {
        id: "p2",
        clientID: "c2",
        name: "Bob",
        isAlive: true,
        tilesOwned: 100,
        troops: 35000,
      },
    ]);

    // Bob surges by +12% of map land, takes the lead, and Alice loses 60% of her troops.
    tracker.recordTickSnapshot(250, totalLand, [
      {
        id: "p1",
        clientID: "c1",
        name: "Alice",
        isAlive: true,
        tilesOwned: 120,
        troops: 14000,
      },
      {
        id: "p2",
        clientID: "c2",
        name: "Bob",
        isAlive: true,
        tilesOwned: 220,
        troops: 36000,
      },
    ]);

    tracker.recordBetrayal({
      tick: 300,
      traitorName: "Bob",
      traitorClientID: "c2",
      betrayedName: "Alice",
      betrayedClientID: "c1",
      wasRival: true,
    });

    tracker.recordNukeStrike({
      tick: 400,
      launcherName: "Alice",
      launcherClientID: "c1",
      targetName: "Bob",
      targetClientID: "c2",
      nukeLabel: "Hydrogen Bomb",
      tilesAffected: 80,
      totalLandTiles: totalLand,
    });

    tracker.recordConquest({
      tick: 500,
      conquerorName: "Alice",
      conquerorClientID: "c1",
      conqueredName: "Bob",
      conqueredClientID: "c2",
      conqueredTilesBefore: 200,
      totalLandTiles: totalLand,
      wasRival: true,
      wasNemesis: true,
      wasRevenge: true,
    });

    const summary = tracker.summarize({
      winnerClientID: "c1",
      winnerName: "Alice",
      myClientID: "c1",
      myName: "Alice",
      maxItems: 4,
    });

    expect(summary.length).toBeGreaterThanOrEqual(3);
    expect(summary.length).toBeLessThanOrEqual(4);
    // Chronological order.
    for (let i = 1; i < summary.length; i++) {
      expect(summary[i].tick).toBeGreaterThanOrEqual(summary[i - 1].tick);
    }
    // Revenge elimination should definitely make the top 4.
    expect(summary.some((item) => item.category === "revenge")).toBe(true);
    expect(summary.some((item) => item.highlight)).toBe(true);
  });

  it("deduplicates repeated events for the same actor within the dedupe window", () => {
    const tracker = new TurningPointsTracker();
    tracker.recordBetrayal({
      tick: 100,
      traitorName: "Alice",
      traitorClientID: "c1",
      betrayedName: "Bob",
      betrayedClientID: "c2",
      wasRival: false,
    });
    tracker.recordBetrayal({
      tick: 150,
      traitorName: "Alice",
      traitorClientID: "c1",
      betrayedName: "Bob",
      betrayedClientID: "c2",
      wasRival: true,
    });

    const summary = tracker.summarize({ myClientID: "c1", maxItems: 5 });
    expect(summary).toHaveLength(1);
    expect(summary[0].descriptionKey).toBe(
      "turning_points.desc.rival_betrayal",
    );
  });
});

describe("StatsImpl head-to-head tracking", () => {
  it("tracks human eliminations, clashes, and betrayals deterministically", () => {
    const stats = new StatsImpl();
    const alice = fakePlayer("clientB", PlayerType.Human);
    const bob = fakePlayer("clientA", PlayerType.Human);
    const bot = fakePlayer(null, PlayerType.Bot);

    // Small attack under threshold does not count as a clash yet.
    stats.attack(alice, bob, 500);
    expect(stats.headToHeadSummary()).toEqual([]);

    // Crossing threshold triggers first clash; additional large wave adds another.
    stats.attack(alice, bob, 16000);
    stats.bombLand(bob, alice, UnitType.AtomBomb);
    stats.recordHeadToHeadBetrayal(bob, alice);
    stats.recordKill(alice, bob, 420);

    // Bot interactions must be ignored.
    stats.attack(alice, bot, 50000);
    stats.recordKill(alice, bot, 430);
    stats.recordHeadToHeadBetrayal(alice, bot);

    const summary = stats.headToHeadSummary();
    // Sorted lexicographically by actorClientID then targetClientID.
    expect(summary).toEqual([
      {
        actorClientID: "clientA",
        targetClientID: "clientB",
        eliminations: 0,
        clashes: 1,
        betrayals: 1,
      },
      {
        actorClientID: "clientB",
        targetClientID: "clientA",
        eliminations: 1,
        clashes: 2,
        betrayals: 0,
      },
    ]);
  });
});
