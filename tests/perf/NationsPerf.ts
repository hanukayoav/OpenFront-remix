import fs from "fs";
import path from "path";
import { performance } from "perf_hooks";
import { fileURLToPath } from "url";
import {
  Difficulty,
  GameMapSize,
  GameMapType,
  GameMode,
  GameType,
} from "../../src/core/game/Game";
import { createGameRunner } from "../../src/core/GameRunner";
import { NationsDataLoader } from "../../src/core/nations/NationsDataLoader";
import {
  decodeNationsOwnershipRle,
  NATIONS_SCENARIO_ID,
  NationsDataset,
} from "../../src/core/nations/NationsTypes";
import { GameStartInfo } from "../../src/core/Schemas";
import { NodeGameMapLoader } from "./fullgame/NodeGameMapLoader";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "../..");
const mapLoader = new NodeGameMapLoader(path.join(REPO_ROOT, "resources/maps"));
const nationsDir = path.join(REPO_ROOT, "resources/nations");

const nationsLoader: NationsDataLoader = {
  async loadDataset(): Promise<NationsDataset> {
    return JSON.parse(
      fs.readFileSync(path.join(nationsDir, "nations-2026-12.json"), "utf8"),
    ) as NationsDataset;
  },
  async loadOwnershipGrid() {
    const raw = new Uint8Array(
      fs.readFileSync(path.join(nationsDir, "ownership-world.rle")),
    );
    return decodeNationsOwnershipRle(raw);
  },
};

function stats(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  return {
    meanMs: Number((sum / sorted.length).toFixed(2)),
    p50Ms: Number(sorted[Math.floor(sorted.length * 0.5)].toFixed(2)),
    p95Ms: Number(sorted[Math.floor(sorted.length * 0.95)].toFixed(2)),
    maxMs: Number(sorted[sorted.length - 1].toFixed(2)),
  };
}

async function benchStandardWorld(ticks = 100) {
  const start = performance.now();
  const gameStart: GameStartInfo = {
    gameID: "bench-world-standard",
    lobbyCreatedAt: 1700000000000,
    players: [{ clientID: "bench-human", username: "Player", clanTag: null }],
    config: {
      gameMap: GameMapType.World,
      gameMapSize: GameMapSize.Normal,
      gameType: GameType.Singleplayer,
      gameMode: GameMode.FFA,
      difficulty: Difficulty.Medium,
      bots: 400,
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
    "bench-human",
    mapLoader,
    () => {},
  );
  // Spawn human on US manifest tile so spawn phase ends and early ticks run live
  runner.addTurn({
    turnNumber: 0,
    intents: [
      {
        type: "spawn",
        clientID: "bench-human",
        tile: runner.game.ref(484, 284),
      },
    ],
  });
  runner.executeNextTick();
  const startupMs = Number((performance.now() - start).toFixed(2));

  const tickTimes: number[] = [];
  for (let t = 1; t <= ticks; t++) {
    const t0 = performance.now();
    runner.addTurn({ turnNumber: t, intents: [] });
    runner.executeNextTick();
    tickTimes.push(performance.now() - t0);
  }
  return {
    label: "Standard World Solo (72 nations + 400 tribes)",
    startupMs,
    players: runner.game.allPlayers().length,
    ticks: stats(tickTimes),
  };
}

async function benchNations(countryId: string, ticks = 100) {
  const start = performance.now();
  const gameStart: GameStartInfo = {
    gameID: `bench-nations-${countryId}`,
    lobbyCreatedAt: 1700000000000,
    players: [{ clientID: "bench-human", username: countryId, clanTag: null }],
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
    "bench-human",
    mapLoader,
    () => {},
    nationsLoader,
  );
  // Tick 0 + Tick 1 initializes Nations scenario & ends spawn phase
  runner.addTurn({ turnNumber: 0, intents: [] });
  runner.executeNextTick();
  runner.addTurn({ turnNumber: 1, intents: [] });
  runner.executeNextTick();
  const startupMs = Number((performance.now() - start).toFixed(2));

  const tickTimes: number[] = [];
  for (let t = 2; t < 2 + ticks; t++) {
    const t0 = performance.now();
    runner.addTurn({ turnNumber: t, intents: [] });
    runner.executeNextTick();
    tickTimes.push(performance.now() - t0);
  }
  return {
    label: `FrontierX Nations Solo (${countryId}, 184 playable countries)`,
    startupMs,
    players: runner.game.allPlayers().length,
    ticks: stats(tickTimes),
  };
}

async function main() {
  // Warmup once
  await benchStandardWorld(10);
  const results = [
    await benchStandardWorld(100),
    await benchNations("USA", 100),
    await benchNations("ISR", 100),
    await benchNations("SGP", 100),
  ];
  console.log(JSON.stringify(results, null, 2));
}

void main();
