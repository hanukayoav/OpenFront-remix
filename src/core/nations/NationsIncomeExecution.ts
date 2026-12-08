import { Execution, Game, PlayerID, PlayerType } from "../game/Game";
import { NATIONS_TICKS_PER_MINUTE } from "./NationsTypes";

export interface NationIncomeEntry {
  playerId: PlayerID;
  incomePerMinute: number;
}

/**
 * Scenario-specific additive gold award for FrontierX Nations.
 * Grants each alive country its documented per-minute income once every
 * 600 simulation ticks (1 game minute at 10 ticks/sec).
 */
export class NationsIncomeExecution implements Execution {
  private mg!: Game;
  private active = true;

  constructor(private readonly schedule: readonly NationIncomeEntry[]) {}

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  init(mg: Game): void {
    this.mg = mg;
  }

  tick(): void {
    const elapsed = this.mg.ticksSinceStart();
    if (elapsed <= 0 || elapsed % NATIONS_TICKS_PER_MINUTE !== 0) {
      return;
    }

    const percent =
      this.mg.nationsRuntime?.events.incomePercent(elapsed) ?? 100;
    for (let i = 0; i < this.schedule.length; i++) {
      const { playerId, incomePerMinute } = this.schedule[i];
      if (incomePerMinute <= 0 || !this.mg.hasPlayer(playerId)) {
        continue;
      }
      const player = this.mg.player(playerId);
      if (!player.isAlive()) {
        continue;
      }
      const award = BigInt(Math.floor((incomePerMinute * percent) / 100));
      const tile =
        player.type() === PlayerType.Human ? player.spawnTile() : undefined;
      player.addGold(award, tile);
      this.mg.stats().goldWork(player, award);
    }
  }

  isActive(): boolean {
    return this.active;
  }
}
