import { NationExecution } from "../execution/NationExecution";
import { PlayerExecution } from "../execution/PlayerExecution";
import { WarshipExecution } from "../execution/WarshipExecution";
import {
  Execution,
  Game,
  Nation,
  Player,
  PlayerType,
  UnitType,
} from "../game/Game";
import { GameID } from "../Schemas";
import { simpleHash } from "../Util";
import {
  NationIncomeEntry,
  NationsIncomeExecution,
} from "./NationsIncomeExecution";
import { NationsScenario } from "./NationsScenario";
import {
  DecodedOwnershipGrid,
  getPlayableNations,
  nationPlayerId,
  NationsDataset,
} from "./NationsTypes";

/**
 * One-shot execution that initializes FrontierX Nations starting territory,
 * spawns, approved starting troops/gold/warships, AI nations, and per-minute
 * scenario income, then immediately ends the spawn phase so the match starts
 * with real borders already owned.
 */
export class NationsScenarioInitExecution implements Execution {
  private mg!: Game;
  private active = true;

  constructor(
    private readonly gameID: GameID,
    private readonly dataset: NationsDataset,
    private readonly ownershipGrid: DecodedOwnershipGrid,
    private readonly aiNationsByCountryId: ReadonlyMap<string, Nation>,
  ) {}

  activeDuringSpawnPhase(): boolean {
    return true;
  }

  init(mg: Game): void {
    this.mg = mg;
  }

  tick(): void {
    if (!this.active || !this.mg.config().isNationsScenario()) {
      return;
    }
    this.active = false;

    const mg = this.mg;
    if (
      mg.width() !== this.ownershipGrid.width ||
      mg.height() !== this.ownershipGrid.height
    ) {
      throw new Error(
        `Nations ownership grid dimensions (${this.ownershipGrid.width}x${this.ownershipGrid.height}) do not match map (${mg.width()}x${mg.height()})`,
      );
    }

    const playable = getPlayableNations(this.dataset);
    const maxIndex = this.dataset.countries.length;
    const indexToPlayer: Array<Player | null> = new Array(maxIndex + 1).fill(
      null,
    );

    for (const entry of playable) {
      const pid = nationPlayerId(entry.id);
      if (mg.hasPlayer(pid)) {
        indexToPlayer[entry.index] = mg.player(pid);
      }
    }

    // 1. Bulk-assign initial territory ownership and compute border sets.
    mg.initializeTerritoryFromGrid(this.ownershipGrid.grid, indexToPlayer);

    // 2. Apply spawns, approved starting warships, exact starting gold/troops,
    //    and attach player/AI executions in deterministic rank order.
    const warshipsEnabled = !mg.config().isUnitDisabled(UnitType.Warship);
    const incomeSchedule: NationIncomeEntry[] = [];

    for (const entry of playable) {
      const pid = nationPlayerId(entry.id);
      if (!mg.hasPlayer(pid)) {
        continue;
      }
      const player = mg.player(pid);
      if (entry.spawn !== null) {
        const spawnTile = mg.ref(entry.spawn[0], entry.spawn[1]);
        player.setSpawnTile(spawnTile);
      }

      if (warshipsEnabled && entry.warshipSpawns.length > 0) {
        for (const [wx, wy] of entry.warshipSpawns) {
          if (wx < 0 || wx >= mg.width() || wy < 0 || wy >= mg.height()) {
            continue;
          }
          const wTile = mg.ref(wx, wy);
          if (!mg.isWater(wTile)) {
            continue;
          }
          const warship = player.buildUnit(UnitType.Warship, wTile, {
            patrolTile: wTile,
          });
          mg.addExecution(new WarshipExecution(warship));
        }
      }

      // Apply approved starting resources AFTER warship placement so starting
      // warships do not deduct from the approved starting gold balance.
      player.setGold(BigInt(entry.starting.gold));
      player.setTroops(entry.starting.troops);
      if (player.type() === PlayerType.Human) {
        mg.nationsRuntime = new NationsScenario(
          mg,
          player,
          entry,
          playable,
          simpleHash(this.gameID),
        );
      }

      mg.addExecution(new PlayerExecution(player));
      if (player.type() === PlayerType.Nation) {
        const nation = this.aiNationsByCountryId.get(entry.id);
        if (nation) {
          mg.addExecution(new NationExecution(this.gameID, nation));
        }
      }

      incomeSchedule.push({
        playerId: pid,
        incomePerMinute: entry.starting.income,
      });
    }

    mg.addExecution(new NationsIncomeExecution(incomeSchedule));
    mg.endSpawnPhase();
  }

  isActive(): boolean {
    return this.active;
  }
}
