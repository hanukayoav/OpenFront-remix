import { AllPlayersStats, ClientID, HeadToHeadPair } from "../Schemas";
import {
  ATTACK_INDEX_CANCEL,
  ATTACK_INDEX_RECV,
  ATTACK_INDEX_SENT,
  BOAT_INDEX_ARRIVE,
  BOAT_INDEX_CAPTURE,
  BOAT_INDEX_DESTROY,
  BOAT_INDEX_SENT,
  BoatUnit,
  BOMB_INDEX_INTERCEPT,
  BOMB_INDEX_LAND,
  BOMB_INDEX_LAUNCH,
  GOLD_INDEX_STEAL,
  GOLD_INDEX_TRADE,
  GOLD_INDEX_TRAIN_OTHER,
  GOLD_INDEX_TRAIN_SELF,
  GOLD_INDEX_WAR,
  GOLD_INDEX_WORK,
  NukeType,
  OTHER_INDEX_BUILT,
  OTHER_INDEX_CAPTURE,
  OTHER_INDEX_DESTROY,
  OTHER_INDEX_LOST,
  OTHER_INDEX_UPGRADE,
  OtherUnitType,
  PLAYER_INDEX_BOT,
  PLAYER_INDEX_HUMAN,
  PLAYER_INDEX_NATION,
  PlayerStats,
  unitTypeToBombUnit,
  unitTypeToOtherUnit,
} from "../StatsSchemas";
import { Player, PlayerType, TerraNullius, UnitType } from "./Game";
import { Stats } from "./Stats";

type BigIntLike = bigint | number;
function _bigint(value: BigIntLike): bigint {
  switch (typeof value) {
    case "bigint":
      return value;
    case "number":
      return BigInt(Math.floor(value));
  }
}

const conquest_by_type: Record<PlayerType, number> = {
  [PlayerType.Human]: PLAYER_INDEX_HUMAN,
  [PlayerType.Nation]: PLAYER_INDEX_NATION,
  [PlayerType.Bot]: PLAYER_INDEX_BOT,
};

const CLASH_FIRST_TROOP_THRESHOLD = 1000n;
const CLASH_STEP_TROOPS = 15000n;
const MAX_CLASHES_PER_PAIR_PER_MATCH = 10;

interface HeadToHeadAccumulator {
  actorClientID: ClientID;
  targetClientID: ClientID;
  eliminations: number;
  clashes: number;
  betrayals: number;
  attackTroops: bigint;
  troopClashesAwarded: number;
}

export class StatsImpl implements Stats {
  private readonly data: AllPlayersStats = {};
  private readonly headToHead = new Map<string, HeadToHeadAccumulator>();

  private _numMirvLaunched: bigint = 0n;

  numMirvsLaunched(): bigint {
    return this._numMirvLaunched;
  }

  getPlayerStats(player: Player): PlayerStats {
    const clientID = player.clientID();
    if (clientID === null) return undefined;
    return this.data[clientID];
  }

  stats() {
    return this.data;
  }

  private _makePlayerStats(player: Player): PlayerStats {
    const clientID = player.clientID();
    if (clientID === null) return undefined;
    if (clientID in this.data) {
      return this.data[clientID];
    }
    const data = {} satisfies PlayerStats;
    this.data[clientID] = data;
    return data;
  }

  private _addAttack(player: Player, index: number, value: BigIntLike) {
    const p = this._makePlayerStats(player);
    if (p === undefined) return;
    p.attacks ??= [0n];
    while (p.attacks.length <= index) p.attacks.push(0n);
    p.attacks[index] += _bigint(value);
  }

  private _addBetrayal(player: Player, value: BigIntLike) {
    const data = this._makePlayerStats(player);
    if (data === undefined) return;
    data.betrayals ??= 0n;
    data.betrayals += _bigint(value);
  }

  private _addBoat(
    player: Player,
    type: BoatUnit,
    index: number,
    value: BigIntLike,
  ) {
    const p = this._makePlayerStats(player);
    if (p === undefined) return;
    p.boats ??= { [type]: [0n] };
    p.boats[type] ??= [0n];
    while (p.boats[type].length <= index) p.boats[type].push(0n);
    p.boats[type][index] += _bigint(value);
  }

  private _addBomb(
    player: Player,
    nukeType: NukeType,
    index: number,
    value: BigIntLike,
  ): void {
    const type = unitTypeToBombUnit[nukeType];
    const p = this._makePlayerStats(player);
    if (p === undefined) return;
    p.bombs ??= { [type]: [0n] };
    p.bombs[type] ??= [0n];
    while (p.bombs[type].length <= index) p.bombs[type].push(0n);
    p.bombs[type][index] += _bigint(value);
  }

  private _addGold(player: Player, index: number, value: BigIntLike) {
    const p = this._makePlayerStats(player);
    if (p === undefined) return;
    p.gold ??= [0n];
    while (p.gold.length <= index) p.gold.push(0n);
    p.gold[index] += _bigint(value);
  }

  private _addOtherUnit(
    player: Player,
    otherUnitType: OtherUnitType,
    index: number,
    value: BigIntLike,
  ) {
    const type = unitTypeToOtherUnit[otherUnitType];
    const p = this._makePlayerStats(player);
    if (p === undefined) return;
    p.units ??= { [type]: [0n] };
    p.units[type] ??= [0n];
    while (p.units[type].length <= index) p.units[type].push(0n);
    p.units[type][index] += _bigint(value);
  }

  private _addConquest(player: Player, index: number) {
    const p = this._makePlayerStats(player);
    if (p === undefined) return;
    p.conquests ??= [0n];
    while (p.conquests.length <= index) p.conquests.push(0n);
    p.conquests[index] += _bigint(1);
  }

  private _addPlayerKilled(player: Player, tick: number) {
    const p = this._makePlayerStats(player);
    if (p === undefined) return;
    p.killedAt = _bigint(tick);
  }

  private _getHeadToHeadPair(
    actor: Player,
    target: Player,
  ): HeadToHeadAccumulator | null {
    if (
      actor.type() !== PlayerType.Human ||
      target.type() !== PlayerType.Human
    ) {
      return null;
    }
    const actorClientID = actor.clientID();
    const targetClientID = target.clientID();
    if (
      actorClientID === null ||
      targetClientID === null ||
      actorClientID === targetClientID
    ) {
      return null;
    }
    const key = `${actorClientID}->${targetClientID}`;
    let entry = this.headToHead.get(key);
    if (!entry) {
      entry = {
        actorClientID,
        targetClientID,
        eliminations: 0,
        clashes: 0,
        betrayals: 0,
        attackTroops: 0n,
        troopClashesAwarded: 0,
      };
      this.headToHead.set(key, entry);
    }
    return entry;
  }

  private _awardClash(entry: HeadToHeadAccumulator, count = 1): void {
    entry.clashes = Math.min(
      MAX_CLASHES_PER_PAIR_PER_MATCH,
      entry.clashes + count,
    );
  }

  attack(
    player: Player,
    target: Player | TerraNullius,
    troops: BigIntLike,
  ): void {
    this._addAttack(player, ATTACK_INDEX_SENT, troops);
    if (target.isPlayer()) {
      this._addAttack(target, ATTACK_INDEX_RECV, troops);
      const entry = this._getHeadToHeadPair(player, target);
      if (entry) {
        const amount = _bigint(troops);
        if (amount > 0n) {
          entry.attackTroops += amount;
          const expected =
            entry.attackTroops >= CLASH_FIRST_TROOP_THRESHOLD
              ? 1 +
                Number(
                  (entry.attackTroops - CLASH_FIRST_TROOP_THRESHOLD) /
                    CLASH_STEP_TROOPS,
                )
              : 0;
          if (expected > entry.troopClashesAwarded) {
            const delta = expected - entry.troopClashesAwarded;
            entry.troopClashesAwarded = expected;
            this._awardClash(entry, delta);
          }
        }
      }
    }
  }

  attackCancel(
    player: Player,
    target: Player | TerraNullius,
    troops: BigIntLike,
  ): void {
    this._addAttack(player, ATTACK_INDEX_CANCEL, troops);
    this._addAttack(player, ATTACK_INDEX_SENT, -troops);
    if (target.isPlayer()) {
      this._addAttack(target, ATTACK_INDEX_RECV, -troops);
    }
  }

  betray(player: Player): void {
    this._addBetrayal(player, 1);
  }

  boatSendTrade(player: Player, target: Player): void {
    this._addBoat(player, "trade", BOAT_INDEX_SENT, 1);
  }

  boatArriveTrade(player: Player, target: Player, gold: BigIntLike): void {
    this._addBoat(player, "trade", BOAT_INDEX_ARRIVE, 1);
    this._addGold(player, GOLD_INDEX_TRADE, gold);
    this._addGold(target, GOLD_INDEX_TRADE, gold);
  }

  boatCapturedTrade(player: Player, target: Player, gold: BigIntLike): void {
    this._addBoat(player, "trade", BOAT_INDEX_CAPTURE, 1);
    this._addGold(player, GOLD_INDEX_STEAL, gold);
  }

  boatDestroyTrade(player: Player, target: Player): void {
    this._addBoat(player, "trade", BOAT_INDEX_DESTROY, 1);
  }

  boatSendTroops(
    player: Player,
    target: Player | TerraNullius,
    troops: BigIntLike,
  ): void {
    this._addBoat(player, "trans", BOAT_INDEX_SENT, 1);
  }

  boatArriveTroops(
    player: Player,
    target: Player | TerraNullius,
    troops: BigIntLike,
  ): void {
    this._addBoat(player, "trans", BOAT_INDEX_ARRIVE, 1);
  }

  boatDestroyTroops(player: Player, target: Player, troops: BigIntLike): void {
    this._addBoat(player, "trans", BOAT_INDEX_DESTROY, 1);
  }

  boatCapturedTroops(player: Player, target: Player): void {
    this._addBoat(player, "trans", BOAT_INDEX_CAPTURE, 1);
  }

  bombLaunch(
    player: Player,
    target: Player | TerraNullius,
    type: NukeType,
  ): void {
    if (type === UnitType.MIRV) {
      this._numMirvLaunched++;
    }
    this._addBomb(player, type, BOMB_INDEX_LAUNCH, 1);
  }

  bombLand(
    player: Player,
    target: Player | TerraNullius,
    type: NukeType,
  ): void {
    this._addBomb(player, type, BOMB_INDEX_LAND, 1);
    if (target.isPlayer()) {
      const entry = this._getHeadToHeadPair(player, target);
      if (entry) {
        this._awardClash(entry, 1);
      }
    }
  }

  bombIntercept(player: Player, type: NukeType, count: BigIntLike): void {
    this._addBomb(player, type, BOMB_INDEX_INTERCEPT, count);
  }

  goldWork(player: Player, gold: BigIntLike): void {
    this._addGold(player, GOLD_INDEX_WORK, gold);
  }

  goldWar(player: Player, captured: Player, gold: BigIntLike): void {
    this._addGold(player, GOLD_INDEX_WAR, gold);
    const conquestType = conquest_by_type[captured.type()];
    if (conquestType !== undefined) {
      this._addConquest(player, conquestType);
    }
  }

  unitBuild(player: Player, type: OtherUnitType): void {
    this._addOtherUnit(player, type, OTHER_INDEX_BUILT, 1);
  }

  unitCapture(player: Player, type: OtherUnitType): void {
    this._addOtherUnit(player, type, OTHER_INDEX_CAPTURE, 1);
  }

  unitUpgrade(player: Player, type: OtherUnitType): void {
    this._addOtherUnit(player, type, OTHER_INDEX_UPGRADE, 1);
  }

  unitDestroy(player: Player, type: OtherUnitType): void {
    this._addOtherUnit(player, type, OTHER_INDEX_DESTROY, 1);
  }

  unitLose(player: Player, type: OtherUnitType): void {
    this._addOtherUnit(player, type, OTHER_INDEX_LOST, 1);
  }

  playerKilled(player: Player, tick: number): void {
    this._addPlayerKilled(player, tick);
  }

  recordFinalTiles(player: Player, tiles: BigIntLike): void {
    const p = this._makePlayerStats(player);
    if (p === undefined) return;
    p.finalTiles = _bigint(tiles);
  }

  recordKilledBy(victim: Player, killerClientID: ClientID | null): void {
    const p = this._makePlayerStats(victim);
    if (p === undefined) return;
    // First write wins; `undefined` means unstamped, and `null` is a valid
    // recorded value (eliminated by a non-client killer).
    if (p.killedBy === undefined) p.killedBy = killerClientID;
  }

  recordDeathPosition(victim: Player, position: number): void {
    const p = this._makePlayerStats(victim);
    if (p === undefined) return;
    p.deathPosition ??= position; // first write wins
  }

  recordKill(player: Player, victim: Player, tick: BigIntLike): void {
    if (victim.type() !== PlayerType.Human) return;
    const victimId = victim.clientID();
    if (victimId === null) return;
    const p = this._makePlayerStats(player);
    if (p === undefined) return;
    p.kills ??= [];
    p.kills.push({ victim: victimId, tick: _bigint(tick) });
    const entry = this._getHeadToHeadPair(player, victim);
    if (entry) {
      entry.eliminations += 1;
    }
  }

  recordHeadToHeadBetrayal(breaker: Player, betrayed: Player): void {
    const entry = this._getHeadToHeadPair(breaker, betrayed);
    if (entry) {
      entry.betrayals += 1;
    }
  }

  headToHeadSummary(): HeadToHeadPair[] {
    const out: HeadToHeadPair[] = [];
    for (const entry of this.headToHead.values()) {
      if (
        entry.eliminations === 0 &&
        entry.clashes === 0 &&
        entry.betrayals === 0
      ) {
        continue;
      }
      out.push({
        actorClientID: entry.actorClientID,
        targetClientID: entry.targetClientID,
        eliminations: entry.eliminations,
        clashes: entry.clashes,
        betrayals: entry.betrayals,
      });
    }
    out.sort((a, b) => {
      if (a.actorClientID !== b.actorClientID) {
        return a.actorClientID < b.actorClientID ? -1 : 1;
      }
      return a.targetClientID < b.targetClientID ? -1 : 1;
    });
    return out;
  }

  trainSelfTrade(player: Player, gold: BigIntLike): void {
    this._addGold(player, GOLD_INDEX_TRAIN_SELF, gold);
  }

  trainExternalTrade(player: Player, gold: BigIntLike): void {
    this._addGold(player, GOLD_INDEX_TRAIN_OTHER, gold);
  }

  lobbyFillTime(fillTimeMs: number): void {}
}
