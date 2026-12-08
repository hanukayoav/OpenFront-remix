import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  Difficulty,
  GameMapSize,
  GameMapType,
  GameMode,
  GameType,
  PlayerType,
  UnitType,
} from "../src/core/game/Game";
import { createGameRunner, GameRunner } from "../src/core/GameRunner";
import { NationsDataLoader } from "../src/core/nations/NationsDataLoader";
import {
  decodeNationsOwnershipRle,
  filterNationsByQuery,
  getNationById,
  getPlayableNations,
  nationPlayerId,
  NATIONS_SCENARIO_ID,
  NATIONS_TICKS_PER_MINUTE,
  NationsDataset,
  sortNations,
} from "../src/core/nations/NationsTypes";
import { GameStartInfo } from "../src/core/Schemas";
import { NodeGameMapLoader } from "./perf/fullgame/NodeGameMapLoader";

const REPO_ROOT = path.resolve(__dirname, "..");
const MAPS_DIR = path.join(REPO_ROOT, "resources/maps");
const NATIONS_DIR = path.join(REPO_ROOT, "resources/nations");
const FLAGS_DIR = path.join(REPO_ROOT, "resources/flags");
const SOURCE_JSON_PATH = path.join(REPO_ROOT, "countries-2026-12.json");

const nodeMapLoader = new NodeGameMapLoader(MAPS_DIR);

const nodeNationsLoader: NationsDataLoader = {
  async loadDataset(): Promise<NationsDataset> {
    return JSON.parse(
      fs.readFileSync(path.join(NATIONS_DIR, "nations-2026-12.json"), "utf8"),
    ) as NationsDataset;
  },
  async loadOwnershipGrid() {
    const raw = new Uint8Array(
      fs.readFileSync(path.join(NATIONS_DIR, "ownership-world.rle")),
    );
    return decodeNationsOwnershipRle(raw);
  },
};

async function launchNationsMatch(
  countryId: string,
  gameID = "nations-test-game",
): Promise<GameRunner> {
  const dataset = await nodeNationsLoader.loadDataset();
  const entry = getNationById(dataset, countryId);
  if (!entry) {
    throw new Error(`Unknown test country ${countryId}`);
  }
  const gameStart: GameStartInfo = {
    gameID,
    lobbyCreatedAt: 1700000000000,
    players: [
      {
        clientID: "test-human-client",
        username: entry.name,
        clanTag: null,
        cosmetics: { flag: `/flags/${entry.flag}.svg` },
      },
    ],
    config: {
      gameMap: GameMapType.World,
      gameMapSize: GameMapSize.Normal,
      gameType: GameType.Singleplayer,
      gameMode: GameMode.FFA,
      difficulty: Difficulty.Medium,
      bots: 0,
      nations: "disabled",
      infiniteGold: false,
      donateGold: false,
      donateTroops: false,
      infiniteTroops: false,
      instantBuild: false,
      randomSpawn: false,
      nationsScenario: {
        scenarioId: NATIONS_SCENARIO_ID,
        playerCountryId: countryId,
      },
    },
  };

  const runner = await createGameRunner(
    gameStart,
    "test-human-client",
    nodeMapLoader,
    () => {},
    nodeNationsLoader,
  );

  // Tick 0 initializes NationsScenarioInitExecution; tick 1 executes it and ends spawn phase.
  runner.addTurn({ turnNumber: 0, intents: [] });
  runner.executeNextTick();
  runner.addTurn({ turnNumber: 1, intents: [] });
  runner.executeNextTick();

  return runner;
}

describe("FrontierX Nations — Data Integrity & Map Alignment", () => {
  it("matches countries-2026-12.json schema, unique IDs, all 207 entries, and core balance rules", async () => {
    const source = JSON.parse(fs.readFileSync(SOURCE_JSON_PATH, "utf8")) as {
      countries: Array<{
        id: string;
        name: string;
        overallScore: number;
        ratings: Record<string, number>;
        starting: {
          troops: number;
          gold: number;
          income: number;
          warships: number;
        };
        intelligenceTier: string;
      }>;
    };
    const dataset = await nodeNationsLoader.loadDataset();

    expect(dataset.label).toBe("FrontierX Nations · December 2026");
    expect(dataset.countries).toHaveLength(207);
    expect(dataset.totals.countries).toBe(207);
    expect(dataset.totals.playable + dataset.totals.unplayable).toBe(207);

    // Unique IDs and exact parity with source JSON
    const ids = new Set(dataset.countries.map((c) => c.id));
    expect(ids.size).toBe(207);

    for (let i = 0; i < 207; i++) {
      const src = source.countries[i];
      const rt = dataset.countries[i];
      expect(rt.rank).toBe(i + 1);
      expect(rt.index).toBe(i + 1);
      expect(rt.id).toBe(src.id);
      expect(rt.name).toBe(src.name);
      expect(rt.overallScore).toBe(src.overallScore);
      expect(rt.ratings).toEqual(src.ratings);
      expect(rt.starting).toEqual(src.starting);
      expect(rt.intelligenceTier).toBe(src.intelligenceTier);
      expect(fs.existsSync(path.join(FLAGS_DIR, `${rt.flag}.svg`))).toBe(true);
    }

    // Rule 1: United States is first overall
    expect(dataset.countries[0].id).toBe("USA");

    // Rule 2: China has the most starting troops (240,000, no tie)
    const maxTroops = Math.max(
      ...dataset.countries.map((c) => c.starting.troops),
    );
    const topTroops = dataset.countries
      .filter((c) => c.starting.troops === maxTroops)
      .map((c) => c.id);
    expect(maxTroops).toBe(240000);
    expect(topTroops).toEqual(["CHN"]);

    // Rule 3: US and Israel uniquely share top Intelligence tier (S / 100)
    const maxIntel = Math.max(
      ...dataset.countries.map((c) => c.ratings.intelligence),
    );
    const topIntel = dataset.countries
      .filter((c) => c.ratings.intelligence === maxIntel)
      .map((c) => c.id)
      .sort();
    expect(maxIntel).toBe(100);
    expect(topIntel).toEqual(["ISR", "USA"]);
    expect(
      dataset.countries
        .filter((c) => c.intelligenceTier === "S")
        .map((c) => c.id)
        .sort(),
    ).toEqual(["ISR", "USA"]);

    // Rule 4: Air Force & Intelligence proposed abilities remain inactive
    expect(dataset.proposedMechanics.airForce.defaultEnabled).toBe(false);
    expect(dataset.proposedMechanics.intelligence.defaultEnabled).toBe(false);
  });

  it("decodes ownership-world.rle cleanly with intact water/rivers and verified spawns & warships", async () => {
    const dataset = await nodeNationsLoader.loadDataset();
    const decoded = await nodeNationsLoader.loadOwnershipGrid();
    const worldBin = await nodeMapLoader.getMapData(GameMapType.World).mapBin();

    expect(decoded.width).toBe(2000);
    expect(decoded.height).toBe(1000);
    expect(decoded.grid.length).toBe(2_000_000);
    expect(worldBin.length).toBe(2_000_000);

    const tileCounts = new Uint32Array(208);
    let ownedLandTiles = 0;
    let invalidOwnedTiles = 0;

    for (let i = 0; i < decoded.grid.length; i++) {
      const ownerIdx = decoded.grid[i];
      const tByte = worldBin[i];
      const isLand = (tByte & 0x80) !== 0 && (tByte & 0x1f) !== 31;
      if (ownerIdx !== 0) {
        // Coastlines, rivers, canals, ocean, and impassable tiles must never be owned
        if (!isLand) {
          invalidOwnedTiles++;
        }
        tileCounts[ownerIdx]++;
        ownedLandTiles++;
      }
    }

    expect(invalidOwnedTiles).toBe(0);
    expect(ownedLandTiles).toBe(dataset.totals.ownedLandTiles);

    for (const c of dataset.countries) {
      expect(tileCounts[c.index]).toBe(c.tileCount);
      if (c.playable) {
        expect(c.tileCount).toBeGreaterThan(0);
        expect(c.spawn).not.toBeNull();
        const [sx, sy] = c.spawn!;
        expect(decoded.grid[sy * decoded.width + sx]).toBe(c.index);
        for (const [wx, wy] of c.warshipSpawns) {
          const wByte = worldBin[wy * decoded.width + wx];
          expect((wByte & 0x80) === 0).toBe(true); // valid water tile
        }
      } else {
        expect(c.tileCount).toBe(0);
        expect(c.spawn).toBeNull();
        expect(c.unplayableReason).toBeTruthy();
      }
    }

    expect(dataset.totals.playable).toBe(174);
    expect(dataset.totals.unplayable).toBe(33);

    // Sub-national states/regions belong to their parent country, not separate playable entries
    const usa = getNationById(dataset, "USA")!;
    const can = getNationById(dataset, "CAN")!;
    const rus = getNationById(dataset, "RUS")!;
    for (const [x, y] of [
      [371, 299], // Texas
      [264, 276], // California
      [95, 115], // Alaska
    ]) {
      expect(decoded.grid[y * decoded.width + x]).toBe(usa.index);
    }
    for (const [x, y] of [
      [532, 191], // Quebec
      [422, 95], // Nunavut
      [243, 131], // Yukon
    ]) {
      expect(decoded.grid[y * decoded.width + x]).toBe(can.index);
    }
    expect(decoded.grid[118 * decoded.width + 1626]).toBe(rus.index); // Siberia

    // Antarctica (y >= 880) is 100% unowned and full claimable land
    let antarcticaLand = 0;
    let antarcticaOwned = 0;
    let antarcticaImpassable = 0;
    for (let y = 880; y < decoded.height; y++) {
      for (let x = 0; x < decoded.width; x++) {
        const i = y * decoded.width + x;
        const tByte = worldBin[i];
        const isLand = (tByte & 0x80) !== 0;
        if (isLand) {
          antarcticaLand++;
          if ((tByte & 0x1f) === 31) antarcticaImpassable++;
          if (decoded.grid[i] !== 0) antarcticaOwned++;
        }
      }
    }
    expect(antarcticaLand).toBe(96534);
    expect(antarcticaImpassable).toBe(0);
    expect(antarcticaOwned).toBe(0);
  });
});

describe("FrontierX Nations — Rankings Search & Sort", () => {
  it("keeps all 207 entries, sorts by each rating, and preserves original overall rank", async () => {
    const dataset = await nodeNationsLoader.loadDataset();
    expect(dataset.countries).toHaveLength(207);

    // Search by name and ID
    expect(
      filterNationsByQuery(dataset.countries, "Israel").some(
        (c) => c.id === "ISR",
      ),
    ).toBe(true);
    expect(
      filterNationsByQuery(dataset.countries, "MLT").some(
        (c) => c.id === "MLT" && !c.playable,
      ),
    ).toBe(true);

    // Sort by groundForce desc -> China (#2 overall, ground 100) rises to top while keeping rank === 2
    const byGround = sortNations(dataset.countries, "groundForce", "desc");
    expect(byGround[0].id).toBe("CHN");
    expect(byGround[0].rank).toBe(2);

    // Sort by intelligence desc -> USA (#1) and ISR (#16) at top with original ranks intact
    const byIntel = sortNations(dataset.countries, "intelligence", "desc");
    expect(byIntel[0].id).toBe("USA");
    expect(byIntel[0].rank).toBe(1);
    expect(byIntel[1].id).toBe("ISR");
    expect(byIntel[1].rank).toBe(16);

    // Sort by navy desc -> preserves all 207 entries
    const byNavy = sortNations(dataset.countries, "navy", "desc");
    expect(byNavy).toHaveLength(207);
    expect(byNavy[0].ratings.navy).toBeGreaterThanOrEqual(
      byNavy[1].ratings.navy,
    );
  });
});

describe("FrontierX Nations — Simulation Integration", () => {
  it("launches US, China, Israel, small state (Singapore), and island (Fiji) with exact borders, resources, and warships", async () => {
    const dataset = await nodeNationsLoader.loadDataset();
    const decoded = await nodeNationsLoader.loadOwnershipGrid();
    const playableCount = getPlayableNations(dataset).length;

    for (const countryId of ["USA", "CHN", "ISR", "SGP", "FJI"]) {
      const entry = getNationById(dataset, countryId)!;
      const runner = await launchNationsMatch(
        countryId,
        `nations-test-${countryId}`,
      );
      const game = runner.game;

      expect(game.inSpawnPhase()).toBe(false);
      expect(game.allPlayers()).toHaveLength(playableCount);

      const human = game.player(nationPlayerId(countryId));
      expect(human.type()).toBe(PlayerType.Human);
      expect(human.name()).toBe(entry.name);
      expect(human.numTilesOwned()).toBe(entry.tileCount);
      expect(human.troops()).toBe(entry.starting.troops);
      expect(human.gold()).toBe(BigInt(entry.starting.gold));

      const spawnTile = human.spawnTile()!;
      expect([game.x(spawnTile), game.y(spawnTile)]).toEqual(entry.spawn);

      // Verify starting warships placed on exact water tiles
      const warships = human.units(UnitType.Warship);
      expect(warships).toHaveLength(entry.warshipSpawns.length);
      expect(warships.map((w) => [game.x(w.tile()), game.y(w.tile())])).toEqual(
        entry.warshipSpawns,
      );

      // Verify AI countries (e.g., China when playing USA, USA when playing China)
      const rivalId = countryId === "USA" ? "CHN" : "USA";
      const rivalEntry = getNationById(dataset, rivalId)!;
      const rival = game.player(nationPlayerId(rivalId));
      expect(rival.type()).toBe(PlayerType.Nation);
      expect(rival.numTilesOwned()).toBe(rivalEntry.tileCount);
      expect(rival.troops()).toBe(rivalEntry.starting.troops);
      expect(rival.gold()).toBe(BigInt(rivalEntry.starting.gold));

      // Verify exact tile-by-tile agreement between displayed RLE grid and live game map
      if (countryId === "USA") {
        const indexToSmallID = new Uint16Array(208);
        for (const c of getPlayableNations(dataset)) {
          indexToSmallID[c.index] = game.player(nationPlayerId(c.id)).smallID();
        }
        let mismatches = 0;
        for (let t = 0; t < decoded.grid.length; t++) {
          const expectedSmallID = indexToSmallID[decoded.grid[t]];
          if (game.map().ownerID(t) !== expectedSmallID) {
            mismatches++;
          }
        }
        expect(mismatches).toBe(0);

        // Verify consolidated states belong to parent countries and Antarctica is claimable
        expect(game.hasPlayer(nationPlayerId("MAP-USA-TX"))).toBe(false);
        expect(game.hasPlayer(nationPlayerId("MAP-AQ-CENTRAL"))).toBe(false);
        const txTile = game.ref(371, 299);
        expect(game.owner(txTile).id()).toBe(human.id());

        const aqTile = game.ref(1280, 975);
        expect(game.hasOwner(aqTile)).toBe(false);
        expect(game.isLand(aqTile)).toBe(true);
        expect(game.isImpassable(aqTile)).toBe(false);
        human.conquer(aqTile);
        expect(game.owner(aqTile).id()).toBe(human.id());
      }
    }
  }, 60_000);

  it("produces identical starting state across repeated launches", async () => {
    const r1 = await launchNationsMatch("ISR", "repeat-launch-a");
    const r2 = await launchNationsMatch("ISR", "repeat-launch-b");

    const p1 = r1.game.allPlayers();
    const p2 = r2.game.allPlayers();
    expect(p1.length).toBe(p2.length);

    for (let i = 0; i < p1.length; i++) {
      expect(p1[i].id()).toBe(p2[i].id());
      expect(p1[i].smallID()).toBe(p2[i].smallID());
      expect(p1[i].numTilesOwned()).toBe(p2[i].numTilesOwned());
      expect(p1[i].troops()).toBe(p2[i].troops());
      expect(p1[i].gold()).toBe(p2[i].gold());
      expect(p1[i].spawnTile()).toBe(p2[i].spawnTile());
      expect(p1[i].units(UnitType.Warship).map((w) => w.tile())).toEqual(
        p2[i].units(UnitType.Warship).map((w) => w.tile()),
      );
    }

    const buf1 = r1.game.map().tileStateBuffer();
    const buf2 = r2.game.map().tileStateBuffer();
    expect(buf1.length).toBe(buf2.length);
    let tileDiffs = 0;
    for (let i = 0; i < buf1.length; i++) {
      if (buf1[i] !== buf2[i]) tileDiffs++;
    }
    expect(tileDiffs).toBe(0);
  }, 30_000);

  it("preserves enclaves and small-country starting troops, and awards scenario income per game minute", async () => {
    const dataset = await nodeNationsLoader.loadDataset();
    const sgpEntry = getNationById(dataset, "SGP")!;
    const runner = await launchNationsMatch("SGP", "nations-income-test");
    const game = runner.game;
    const sgp = game.player(nationPlayerId("SGP"));
    const smr = game.player(nationPlayerId("SMR"));

    const initialGold = sgp.gold();
    const initialTroops = sgp.troops();

    // Advance 30 ticks (3 seconds): untouched enclave SMR must not auto-collapse and SGP must not decay below starting troops
    for (let t = 2; t <= 31; t++) {
      runner.addTurn({ turnNumber: t, intents: [] });
      runner.executeNextTick();
    }
    expect(smr.isAlive()).toBe(true);
    expect(sgp.troops()).toBeGreaterThanOrEqual(initialTroops);

    // Advance to exactly 1 elapsed game minute (600 ticks since startTick=1 -> tick 601)
    // Track gold right before and right after tick 601 to verify additive income award.
    for (let t = 32; t < 1 + NATIONS_TICKS_PER_MINUTE; t++) {
      runner.addTurn({ turnNumber: t, intents: [] });
      runner.executeNextTick();
    }
    const goldBeforeMinute = sgp.gold();
    runner.addTurn({ turnNumber: 1 + NATIONS_TICKS_PER_MINUTE, intents: [] });
    runner.executeNextTick();
    const goldAfterMinute = sgp.gold();

    const baseTickGold = game.config().goldAdditionRate(sgp);
    // At the minute boundary, SGP receives standard tick gold + exact documented scenario income (734)
    expect(goldAfterMinute - goldBeforeMinute).toBeGreaterThanOrEqual(
      baseTickGold + BigInt(sgpEntry.starting.income),
    );
    expect(goldAfterMinute).toBeGreaterThan(initialGold);
  }, 60_000);

  it("keeps standard World Solo mode untouched when nationsScenario is omitted", async () => {
    const gameStart: GameStartInfo = {
      gameID: "standard-solo-check",
      lobbyCreatedAt: 1700000000000,
      players: [
        {
          clientID: "std-human",
          username: "Player",
          clanTag: null,
        },
      ],
      config: {
        gameMap: GameMapType.World,
        gameMapSize: GameMapSize.Normal,
        gameType: GameType.Singleplayer,
        gameMode: GameMode.FFA,
        difficulty: Difficulty.Easy,
        bots: 0,
        nations: "default",
        infiniteGold: false,
        donateGold: false,
        donateTroops: false,
        infiniteTroops: false,
        instantBuild: false,
        randomSpawn: false,
      },
    };
    const runner = await createGameRunner(
      gameStart,
      "std-human",
      nodeMapLoader,
      () => {},
    );
    runner.addTurn({ turnNumber: 0, intents: [] });
    runner.executeNextTick();

    expect(runner.game.config().isNationsScenario()).toBe(false);
    expect(runner.game.inSpawnPhase()).toBe(true);
    expect(runner.game.playerByClientID("std-human")?.numTilesOwned()).toBe(0);
  }, 20_000);
});
