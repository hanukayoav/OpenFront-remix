import fs from "fs";
import path from "path";
import { describe, expect, it, vi } from "vitest";
import { AttackExecution } from "../src/core/execution/AttackExecution";
import { Executor } from "../src/core/execution/ExecutionManager";
import {
  Difficulty,
  Game,
  GameMapSize,
  GameMapType,
  GameMode,
  GameType,
  Player,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "../src/core/game/Game";
import {
  GameUpdateType,
  GameUpdateViewData,
} from "../src/core/game/GameUpdates";
import { createGameRunner, GameRunner } from "../src/core/GameRunner";
import { NationsDataLoader } from "../src/core/nations/NationsDataLoader";
import { NationsIncomeExecution } from "../src/core/nations/NationsIncomeExecution";
import {
  countryObjective,
  objectiveProgress,
} from "../src/core/nations/NationsObjectives";
import {
  airStrikeStats,
  NationsScenario,
  reconPulseStats,
} from "../src/core/nations/NationsScenario";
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
import {
  NationsWorldEvents,
  WORLD_EVENT_FIRST_TICK,
  WORLD_EVENT_INTERVAL,
  WORLD_EVENT_NOTICE_TICKS,
} from "../src/core/nations/NationsWorldEvents";
import { GameStartInfo, StampedIntent } from "../src/core/Schemas";
import { NodeGameMapLoader } from "./perf/fullgame/NodeGameMapLoader";
import { setup } from "./util/Setup";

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
  onUpdate: (update: GameUpdateViewData) => void = () => {},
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
    (update) => {
      if (!("errMsg" in update)) onUpdate(update);
    },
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

    // Keep the original dataset's proposal metadata as source provenance.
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

  it.each([GameType.Singleplayer, GameType.Private, GameType.Public])(
    "keeps standard World mode untouched in %s",
    async (gameType) => {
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
          gameType,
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
          ...(gameType === GameType.Singleplayer
            ? {}
            : {
                nationsScenario: {
                  scenarioId: NATIONS_SCENARIO_ID,
                  playerCountryId: "USA",
                },
              }),
        },
      };
      const runner = await createGameRunner(
        gameStart,
        "std-human",
        nodeMapLoader,
        () => {},
      );
      runner.addTurn({
        turnNumber: 0,
        intents: [
          {
            clientID: "std-human",
            type: "nations_tactic",
            tile: 0,
            tactic: "recon_pulse",
          },
          { clientID: "std-human", type: "nations_objective", claim: true },
        ],
      });
      runner.executeNextTick();

      expect(runner.game.config().isNationsScenario()).toBe(false);
      expect(runner.game.nationsRuntime).toBeUndefined();
      expect(runner.game.inSpawnPhase()).toBe(true);
      expect(runner.game.playerByClientID("std-human")?.numTilesOwned()).toBe(
        0,
      );
    },
    20_000,
  );
});

describe("Active Nations gameplay", () => {
  const clientID = "test-human-client";
  const turn = (runner: GameRunner, ...intents: StampedIntent[]) => {
    runner.addTurn({ turnNumber: runner.game.ticks(), intents });
    expect(runner.executeNextTick()).toBe(true);
  };

  async function tacticalGame(countryId: string) {
    const dataset = await nodeNationsLoader.loadDataset();
    const country = getNationById(dataset, countryId)!;
    const stronger = getNationById(
      dataset,
      countryId === "ISR" ? "USA" : "ISR",
    )!;
    const weaker = getNationById(dataset, "LBR")!;
    const countries = [country, stronger, weaker].map((entry, index) => ({
      ...entry,
      spawn: [8 + index * 4, 8] as [number, number],
    }));
    const game = await setup(
      "big_plains",
      {
        nationsScenario: {
          scenarioId: NATIONS_SCENARIO_ID,
          playerCountryId: countryId,
        },
      },
      countries.map(
        (entry, index) =>
          new PlayerInfo(
            entry.name,
            PlayerType.Human,
            index === 0 ? clientID : null,
            nationPlayerId(entry.id),
          ),
      ),
      path.join(REPO_ROOT, "tests/util"),
    );
    const [player, defender, weakDefender] = countries.map((entry) =>
      game.player(nationPlayerId(entry.id)),
    );
    for (const [index, entry] of countries.entries()) {
      const p = [player, defender, weakDefender][index];
      const tile = game.ref(...entry.spawn);
      p.conquer(tile);
      p.setSpawnTile(tile);
      p.setGold(100000n);
      p.setTroops(200000);
    }
    const scenario = new NationsScenario(
      game,
      player,
      countries[0],
      countries,
      867,
    );
    game.nationsRuntime = scenario;
    let latest: GameUpdateViewData | undefined;
    const runner = new GameRunner(
      game,
      new Executor(game, "tactical-test", clientID),
      (update) => {
        if (!("errMsg" in update)) latest = update;
      },
    );
    return {
      game,
      scenario,
      runner,
      player,
      defender,
      weakDefender,
      update: () => latest,
    };
  }

  it("scales Recon Pulse by rating and tier and expires an expanded USA scan on its simulation tick", async () => {
    const dataset = await nodeNationsLoader.loadDataset();
    const high = reconPulseStats(getNationById(dataset, "USA")!);
    const sameTier = reconPulseStats(getNationById(dataset, "ISR")!);
    const low = reconPulseStats(getNationById(dataset, "BTN")!);
    expect(high.radius).toBeGreaterThan(sameTier.radius + 30);
    expect(high.cooldown).toBeLessThan(low.cooldown);
    expect(high.duration).toBeGreaterThan(low.duration);

    const { game, runner, player, defender, update } =
      await tacticalGame("USA");
    const intent = {
      clientID,
      type: "nations_tactic",
      tactic: "recon_pulse",
      tile: player.spawnTile()!,
    } as const;
    turn(runner, intent);
    expect(update()?.nations?.recon).toMatchObject({
      center: intent.tile,
      until: high.duration,
      targets: expect.arrayContaining([
        expect.objectContaining({
          name: defender.displayName(),
          troops: 200000,
          estimatedGold: 100000,
        }),
      ]),
    });
    turn(runner, intent);
    expect(update()?.nations).toMatchObject({
      reconReady: high.cooldown,
      tacticsUsed: 1,
      notice: { kind: "rejected", reason: "cooldown" },
    });
    while (game.ticks() <= high.duration) turn(runner);
    expect(update()?.nations?.recon).toBeNull();
    while (game.ticks() < high.cooldown) turn(runner);
    turn(runner, intent);
    expect(update()?.nations?.tacticsUsed).toBe(2);
  });

  it("marks the actual first land breach tile in Israel and rate-limits a naval alert", async () => {
    let view: GameUpdateViewData["nations"];
    const runner = await launchNationsMatch("ISR", "precise-test", (update) => {
      view = update.nations ?? view;
    });
    const { game } = runner;
    const israel = game.player(nationPlayerId("ISR"));
    const tile = [...israel.borderTiles()].find((border) =>
      game
        .neighbors(border)
        .some(
          (neighbor) =>
            game.hasOwner(neighbor) &&
            game.ownerID(neighbor) !== israel.smallID(),
        ),
    )!;
    const attacker = game
      .neighbors(tile)
      .map((neighbor) => game.owner(neighbor))
      .find((owner): owner is Player => owner.isPlayer() && owner !== israel)!;
    const attackLogic = vi.spyOn(game.config(), "attackLogic");
    game.addExecution(
      new AttackExecution(1000, attacker, israel.id(), null, true, tile),
    );
    turn(runner);
    turn(runner);
    const actualTile = attackLogic.mock.calls.find(
      ([, , source, target]) => source === attacker && target === israel,
    )?.[4];
    expect(actualTile).toBeDefined();
    expect(view?.breach).toMatchObject({
      attacker: attacker.displayName(),
      naval: false,
      tile: actualTile,
    });
    attackLogic.mockRestore();
    const otherTile = [...israel.borderTiles()].find(
      (border) => border !== actualTile,
    )!;
    game.nationsRuntime!.reportBreach(attacker, otherTile, true);
    while (game.ticksSinceStart() <= 10) turn(runner);
    expect(view?.breach?.tile).toBe(actualTile);

    const naval = await tacticalGame("ISR");
    const landing = naval.player.spawnTile()!;
    naval.scenario.reportBreach(naval.defender, landing, true);
    turn(naval.runner);
    expect(naval.update()?.nations?.breach).toMatchObject({
      naval: true,
      tile: landing,
    });
  });

  it("checks Air Strike range and budget, bounds damage, and scales interception by the defender rating", async () => {
    const { game, runner, player, defender, weakDefender, update } =
      await tacticalGame("USA");
    const stats = airStrikeStats(99);
    const outside = game.ref(game.width() - 2, game.height() - 2);
    weakDefender.conquer(outside);
    const strike = (tile: number) =>
      turn(runner, {
        clientID,
        type: "nations_tactic",
        tactic: "air_strike",
        tile,
      });
    strike(outside);
    expect(update()?.nations?.notice).toMatchObject({ reason: "out_of_range" });
    player.setGold(BigInt(stats.cost - 1));
    strike(defender.spawnTile()!);
    expect(update()?.nations?.notice).toMatchObject({
      reason: "insufficient_gold",
    });
    expect(defender.troops()).toBe(200000);
    player.setGold(100000n);
    strike(defender.spawnTile()!);
    const intercepted = update()?.nations?.notice;
    expect(intercepted).toMatchObject({
      kind: "strike",
      interception: 26,
      damage: Math.floor(stats.maxDamage * 0.74),
    });
    expect(player.gold()).toBe(100000n - BigInt(stats.cost));
    if (intercepted?.kind !== "strike")
      throw new Error("Expected a strike result");
    expect(defender.troops()).toBe(200000 - intercepted.damage);
    strike(weakDefender.spawnTile()!);
    expect(update()?.nations?.notice).toMatchObject({ reason: "cooldown" });
    const ready = update()!.nations!.strike!.ready;
    while (game.ticks() < ready) turn(runner);
    strike(weakDefender.spawnTile()!);
    const landed = update()?.nations?.notice;
    expect(landed).toMatchObject({
      kind: "strike",
      interception: 0,
      damage: stats.maxDamage,
    });
  });

  it.each(["BTN", "ISL"])(
    "handles low and zero Air Force for %s",
    async (id) => {
      const { runner, player, defender, update } = await tacticalGame(id);
      turn(runner, {
        clientID,
        type: "nations_tactic",
        tactic: "air_strike",
        tile: defender.spawnTile()!,
      });
      if (id === "ISL") {
        expect(update()?.nations).toMatchObject({
          strike: null,
          notice: { reason: "unavailable" },
        });
        expect(player.gold()).toBe(100000n);
      } else {
        const low = airStrikeStats(3);
        expect(low.range).toBeLessThan(airStrikeStats(99).range);
        expect(low.cooldown).toBeGreaterThan(airStrikeStats(99).cooldown);
        expect(update()?.nations?.notice).toMatchObject({
          kind: "strike",
          damage: Math.floor(low.maxDamage * 0.74),
        });
      }
    },
  );

  it("assigns every playable country an objective with progress suited to its starting profile", async () => {
    const roster = getPlayableNations(await nodeNationsLoader.loadDataset());
    for (const country of roster) {
      expect(countryObjective(country).goals.length).toBeGreaterThan(1);
    }
    for (const [id, name] of [
      ["USA", "Two Ocean Dominance"],
      ["ISR", "Regional Power Dominance"],
      ["SGP", "Maritime Trade Security"],
      ["BTN", "Survival and Growth"],
    ]) {
      const country = roster.find((c) => c.id === id)!;
      const objective = countryObjective(country);
      expect(objective.name).toBe(name);
      const unit = (x: number, y: number) => ({
        isActive: () => true,
        isUnderConstruction: () => false,
        tile: () => y * 2000 + x,
      });
      const game = {
        ownerID: () => 1,
        ref: (x: number, y: number) => y * 2000 + x,
        x: (tile: number) => tile % 2000,
        y: (tile: number) => Math.floor(tile / 2000),
      } as unknown as Game;
      const player = {
        smallID: () => 1,
        numTilesOwned: () => country.tileCount,
        units: () => [],
      } as unknown as Player;
      const before = objectiveProgress(
        game,
        player,
        country,
        roster,
        objective,
        0,
      );
      expect(before.some((goal) => goal.value < goal.target)).toBe(true);
      const expanded = {
        ...player,
        numTilesOwned: () => country.tileCount * 2 + 1000,
        units: (type: UnitType) =>
          type === UnitType.Warship
            ? Array.from({ length: country.starting.warships + 1 }, () =>
                unit(0, 0),
              )
            : [unit(300, 275), unit(485, 275)],
      } as unknown as Player;
      const after = objectiveProgress(
        game,
        expanded,
        country,
        roster,
        objective,
        3 * NATIONS_TICKS_PER_MINUTE,
      );
      expect(after.every((goal) => goal.value >= goal.target)).toBe(true);
    }
  });

  it.each([true, false])(
    "awards a maritime milestone once and honors the victory choice (%s)",
    async (claim) => {
      const { game, runner, player, update } = await tacticalGame("SGP");
      const spawn = player.spawnTile()!;
      player.buildUnit(UnitType.Port, spawn, {});
      for (let i = 0; i < 5; i++) {
        const tile = game.ref(9 + i, 8);
        player.buildUnit(UnitType.Warship, tile, { patrolTile: tile });
      }
      const gold = player.gold();
      turn(runner);
      const objective = update()?.nations?.objective;
      expect(objective?.completed).toBe(true);
      expect(player.gold()).toBe(gold + BigInt(objective!.reward));
      turn(runner, { clientID, type: "nations_objective", claim });
      turn(runner, { clientID, type: "nations_objective", claim: true });
      expect(game.getWinner()).toBe(claim ? player : null);
      expect(player.gold()).toBe(gold + BigInt(objective!.reward));
    },
  );

  it("announces seeded world events, applies each modifier only during its window, and expires events", () => {
    const events = new NationsWorldEvents(42);
    const names = new Set<string>();
    for (
      let start = WORLD_EVENT_FIRST_TICK;
      start < 40000;
      start += WORLD_EVENT_INTERVAL
    ) {
      expect(events.view(start - WORLD_EVENT_NOTICE_TICKS - 1)).toBeNull();
      const event = events.view(start - WORLD_EVENT_NOTICE_TICKS)!;
      expect(event.startsAt).toBe(start);
      expect(events.incomePercent(start - 1)).toBe(100);
      const active = [
        events.incomePercent(start),
        events.strikeCostPercent(start),
        events.troopPercent(start),
        events.cooldownPercent(start),
      ];
      expect(active.filter((value) => value !== 100)).toHaveLength(1);
      names.add(event.name);
      events.advance(event.endsAt);
      expect(events.view(event.endsAt)).toBeNull();
      expect([
        events.incomePercent(event.endsAt),
        events.strikeCostPercent(event.endsAt),
        events.troopPercent(event.endsAt),
        events.cooldownPercent(event.endsAt),
      ]).toEqual([100, 100, 100, 100]);
    }
    expect(names.size).toBe(4);
  });

  it("produces identical core hashes and world events over identical runs and stamped inputs", async () => {
    const a = await tacticalGame("USA");
    const b = await tacticalGame("USA");
    for (const match of [a, b]) {
      match.game.addExecution(
        new NationsIncomeExecution([
          { playerId: match.player.id(), incomePerMinute: 500 },
        ]),
      );
      for (let tick = 0; tick <= 3300; tick++) {
        if (tick === 20 || tick === 1040) {
          turn(match.runner, {
            clientID,
            type: "nations_tactic",
            tactic: "air_strike",
            tile: match.defender.spawnTile()!,
          });
        } else if (tick === 75) {
          turn(match.runner, {
            clientID,
            type: "nations_tactic",
            tactic: "recon_pulse",
            tile: match.defender.spawnTile()!,
          });
        } else {
          match.runner.addTurn({ turnNumber: tick, intents: [] });
          match.runner.executeNextTick();
        }
      }
    }
    expect(a.update()?.updates[GameUpdateType.Hash]).toEqual(
      b.update()?.updates[GameUpdateType.Hash],
    );
    expect(a.update()?.updates[GameUpdateType.Hash]).toHaveLength(1);
    expect(a.update()?.nations).toEqual(b.update()?.nations);
    expect(a.scenario.hash()).toBe(b.scenario.hash());
  });
});
