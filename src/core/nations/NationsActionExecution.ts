import { Execution, Game, Player } from "../game/Game";
import { NationsObjectiveIntent, NationsTacticIntent } from "../Schemas";

export class NationsActionExecution implements Execution {
  constructor(
    private readonly player: Player,
    private readonly intent: NationsTacticIntent | NationsObjectiveIntent,
  ) {}

  init(game: Game): void {
    if (game.isPaused()) return;
    if (this.intent.type === "nations_tactic") {
      game.nationsRuntime?.activate(
        this.player,
        this.intent.tactic,
        this.intent.tile,
      );
    } else {
      game.nationsRuntime?.chooseObjective(this.player, this.intent.claim);
    }
  }

  activeDuringSpawnPhase(): boolean {
    // Discard early intents if no Nations state exists yet.
    return true;
  }

  tick(): void {}

  isActive(): boolean {
    return false;
  }
}
