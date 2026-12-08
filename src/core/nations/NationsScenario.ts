import { Game, Player, Structures } from "../game/Game";
import { TileRef } from "../game/GameMap";
import { simpleHash } from "../Util";
import { countryObjective, objectiveProgress } from "./NationsObjectives";
import { NationRosterEntry, nationPlayerId } from "./NationsTypes";
import { NationsWorldEvents } from "./NationsWorldEvents";

export function reconPulseStats(country: NationRosterEntry) {
  const tier = { C: 0, B: 1, A: 2, S: 3 }[country.intelligenceTier];
  const rating = country.ratings.intelligence;
  return {
    radius:
      22 +
      Math.floor(rating / 2) +
      5 * tier +
      (country.proposedIntelligenceTrait?.id === "wide_recon" ? 38 : 0),
    duration: 65 + rating + 10 * tier,
    cooldown: 530 - 2 * rating - 15 * tier,
  };
}

export function airStrikeStats(rating: number) {
  return {
    range: 15 + Math.floor(rating * 0.8),
    cooldown: 550 - 2 * rating,
    cost: 12000 + 140 * rating,
    damagePercent: 3 + rating * 0.06,
    maxDamage: 2000 + 120 * rating,
  };
}

export type NationsTactic = "recon_pulse" | "air_strike";
type StrikeFailure =
  | "invalid_target"
  | "out_of_range"
  | "insufficient_gold"
  | "unavailable"
  | "cooldown";
type TacticalNotice = { until: number } & (
  | { kind: "strike"; tile: TileRef; damage: number; interception: number }
  | { kind: "rejected"; reason: StrikeFailure }
);
type Breach = {
  attacker?: string;
  direction?: string;
  tile?: TileRef;
  naval: boolean;
  until: number;
};
type ReconTarget = {
  name: string;
  tile: TileRef;
  troops: number;
  estimatedGold: number;
};
type Recon = { center: TileRef; until: number; targets: ReconTarget[] };

export class NationsScenario {
  readonly events: NationsWorldEvents;
  private readonly objective;
  private readonly defenderRatings = new Map<string, number>();
  private readonly reconStats;
  private readonly strikeStats;
  private recon: Recon | null = null;
  private reconReady = 0;
  private strikeReady = 0;
  private tacticsUsed = 0;
  private notice: TacticalNotice | null = null;
  private breach: Breach | null = null;
  private homeHeldTicks = 0;
  private objectiveProgress: ReturnType<typeof objectiveProgress> = [];
  private completed = false;
  private continued = false;
  private lastChange = 0;

  constructor(
    private readonly game: Game,
    private readonly player: Player,
    private readonly country: NationRosterEntry,
    private readonly roster: readonly NationRosterEntry[],
    seed: number,
  ) {
    this.events = new NationsWorldEvents(seed);
    this.objective = countryObjective(country);
    this.reconStats = reconPulseStats(country);
    this.strikeStats = airStrikeStats(country.ratings.airForce);
    for (const rival of roster) {
      this.defenderRatings.set(
        nationPlayerId(rival.id),
        rival.ratings.airForce,
      );
    }
  }

  advance(): void {
    this.events.advance(this.game.ticksSinceStart());
  }

  tick(): void {
    const elapsed = this.game.ticksSinceStart();
    if (this.recon && this.recon.until <= elapsed) {
      this.recon = null;
      this.lastChange = this.game.ticks();
    } else if (this.recon && elapsed % 10 === 0) {
      this.recon.targets = this.scan(this.recon.center);
    }
    if (this.breach && this.breach.until <= elapsed) this.breach = null;
    if (this.notice && this.notice.until <= elapsed) this.notice = null;

    if (
      this.completed ||
      !this.player.isAlive() ||
      this.game.getWinner() !== null
    )
      return;
    const spawn = this.player.spawnTile();
    this.homeHeldTicks =
      spawn !== undefined && this.game.ownerID(spawn) === this.player.smallID()
        ? this.homeHeldTicks + 1
        : 0;
    if (elapsed % 10 !== 0) return;

    this.objectiveProgress = objectiveProgress(
      this.game,
      this.player,
      this.country,
      this.roster,
      this.objective,
      this.homeHeldTicks,
    );
    if (this.objectiveProgress.every(({ value, target }) => value >= target)) {
      this.completed = true;
      const gold = BigInt(this.objective.reward);
      this.player.addGold(gold, spawn);
      this.game.stats().goldWork(this.player, gold);
      this.lastChange = this.game.ticks();
    }
  }

  chooseObjective(player: Player, claim: boolean): void {
    if (
      player !== this.player ||
      !player.isAlive() ||
      !this.completed ||
      this.continued ||
      this.game.getWinner() !== null
    )
      return;
    if (claim) {
      this.game.setWinner(player, this.game.stats().stats());
    } else {
      this.continued = true;
    }
    this.lastChange = this.game.ticks();
  }

  activate(player: Player, tactic: NationsTactic, tile: TileRef): void {
    if (
      player !== this.player ||
      !player.isAlive() ||
      this.game.getWinner() !== null
    )
      return;
    const elapsed = this.game.ticksSinceStart();
    this.lastChange = this.game.ticks();
    const reject = (reason: StrikeFailure) => {
      this.notice = { kind: "rejected", reason, until: elapsed + 35 };
    };
    if (!this.game.isValidRef(tile)) return reject("invalid_target");
    const cooldownPercent = this.events.cooldownPercent(elapsed);

    if (tactic === "recon_pulse") {
      if (elapsed < this.reconReady) return reject("cooldown");
      this.reconReady =
        elapsed + Math.ceil((this.reconStats.cooldown * cooldownPercent) / 100);
      this.recon = {
        center: tile,
        until: elapsed + this.reconStats.duration,
        targets: this.scan(tile),
      };
      this.tacticsUsed++;
      return;
    }

    if (this.country.ratings.airForce <= 0) return reject("unavailable");
    if (elapsed < this.strikeReady) return reject("cooldown");
    const defender = this.game.owner(tile);
    if (
      !defender.isPlayer() ||
      !this.game.isLand(tile) ||
      this.game.isImpassable(tile) ||
      defender === player ||
      player.isFriendly(defender)
    ) {
      return reject("invalid_target");
    }
    if (
      !this.search(
        tile,
        this.strikeStats.range,
        (candidate) => this.game.ownerID(candidate) === player.smallID(),
      )
    ) {
      return reject("out_of_range");
    }
    const cost = BigInt(this.strikeCost(elapsed));
    if (player.gold() < cost) return reject("insufficient_gold");

    const interception = Math.ceil(
      (this.defenderRatings.get(defender.id()) ?? 0) * 0.45,
    );
    const impact = (100 - interception) / 100;
    const damage = Math.floor(
      Math.min(
        this.strikeStats.maxDamage,
        (defender.troops() * this.strikeStats.damagePercent) / 100,
      ) * impact,
    );
    player.removeGold(cost);
    defender.removeTroops(damage);
    for (const { unit } of this.game.nearbyUnits(
      tile,
      0,
      Structures.types,
      ({ unit }) =>
        unit.owner() === defender && unit.tile() === tile && unit.isActive(),
    )) {
      unit.modifyHealth(
        -Math.floor((30 + this.country.ratings.airForce) * impact),
        player,
      );
    }
    this.strikeReady =
      elapsed + Math.ceil((this.strikeStats.cooldown * cooldownPercent) / 100);
    this.tacticsUsed++;
    this.notice = {
      kind: "strike",
      tile,
      damage,
      interception,
      until: elapsed + 50,
    };
  }

  reportBreach(attacker: Player, tile: TileRef, naval: boolean): void {
    if (
      this.game.ownerID(tile) !== this.player.smallID() ||
      this.player.isFriendly(attacker) ||
      attacker === this.player
    )
      return;
    const elapsed = this.game.ticksSinceStart();
    if (this.breach && this.breach.until > elapsed) return;
    const tier = this.country.intelligenceTier;
    const spawn = this.player.spawnTile();
    let direction: string | undefined;
    if (spawn !== undefined && tier !== "C") {
      const dx = this.game.x(tile) - this.game.x(spawn);
      const dy = this.game.y(tile) - this.game.y(spawn);
      const vertical = dy < 0 ? "north" : "south";
      const horizontal = dx < 0 ? "west" : "east";
      if (dx !== 0 || dy !== 0) {
        direction = Math.abs(dx) > Math.abs(dy) ? horizontal : vertical;
        if (
          (tier === "S" || tier === "A") &&
          Math.min(Math.abs(dx), Math.abs(dy)) * 2 >=
            Math.max(Math.abs(dx), Math.abs(dy))
        ) {
          direction = vertical + horizontal;
        }
      }
    }
    this.breach = {
      attacker: tier === "C" ? undefined : attacker.displayName(),
      direction,
      tile:
        this.country.proposedIntelligenceTrait?.id === "precise_border_alert"
          ? tile
          : undefined,
      naval,
      until: elapsed + 70,
    };
    this.lastChange = this.game.ticks();
  }

  view() {
    const elapsed = Math.max(0, this.game.ticksSinceStart() - 1);
    if (elapsed % 10 !== 0 && this.lastChange !== this.game.ticks() - 1)
      return undefined;
    return {
      elapsed,
      alive: this.player.isAlive() && this.game.getWinner() === null,
      tier: this.country.intelligenceTier,
      trait: this.country.proposedIntelligenceTrait?.label,
      reconRadius: this.reconStats.radius,
      reconReady: this.reconReady,
      recon: this.recon,
      strike:
        this.country.ratings.airForce > 0
          ? {
              range: this.strikeStats.range,
              cost: this.strikeCost(elapsed),
              ready: this.strikeReady,
            }
          : null,
      tacticsUsed: this.tacticsUsed,
      notice: this.notice,
      breach: this.breach,
      objective: {
        ...this.objective,
        progress: this.objectiveProgress,
        completed: this.completed,
        continued: this.continued,
      },
      event: this.events.view(elapsed),
    };
  }

  hash(): number {
    return simpleHash(
      JSON.stringify([
        this.events.hash(),
        this.recon?.center,
        this.recon?.until,
        this.reconReady,
        this.strikeReady,
        this.tacticsUsed,
        this.breach,
        this.homeHeldTicks,
        this.completed,
        this.continued,
      ]),
    );
  }

  private strikeCost(elapsed: number): number {
    return Math.ceil(
      (this.strikeStats.cost * this.events.strikeCostPercent(elapsed)) / 100,
    );
  }

  private scan(center: TileRef): ReconTarget[] {
    const player = this.player;
    const locations = new Map<number, { tile: TileRef; distance: number }>();
    this.search(center, this.reconStats.radius, (tile, distance) => {
      const owner = this.game.ownerID(tile);
      if (
        owner !== 0 &&
        owner !== player.smallID() &&
        (locations.get(owner)?.distance ?? Infinity) > distance
      ) {
        locations.set(owner, { tile, distance });
      }
      return false;
    });
    return [...locations.entries()]
      .sort(([idA, a], [idB, b]) => a.distance - b.distance || idA - idB)
      .flatMap(([id, { tile }]) => {
        const target = this.game.playerBySmallID(id);
        if (!target.isPlayer() || player.isFriendly(target)) return [];
        return [
          {
            name: target.displayName(),
            tile,
            troops: Math.floor(target.troops()),
            estimatedGold: Math.round(Number(target.gold()) / 1000) * 1000,
          },
        ];
      });
  }

  private search(
    center: TileRef,
    radius: number,
    visit: (tile: TileRef, distanceSquared: number) => boolean,
  ): boolean {
    const map = this.game.map();
    const cx = map.x(center);
    const cy = map.y(center);
    for (
      let y = Math.max(0, cy - radius);
      y <= Math.min(map.height() - 1, cy + radius);
      y++
    ) {
      const dy = y - cy;
      const span = Math.floor(Math.sqrt(radius * radius - dy * dy));
      for (
        let x = Math.max(0, cx - span);
        x <= Math.min(map.width() - 1, cx + span);
        x++
      ) {
        const dx = x - cx;
        if (visit(map.ref(x, y), dx * dx + dy * dy)) return true;
      }
    }
    return false;
  }
}

export type NationsScenarioView = NonNullable<
  ReturnType<NationsScenario["view"]>
>;
