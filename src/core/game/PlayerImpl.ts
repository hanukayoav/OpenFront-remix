import { PseudoRandom } from "../PseudoRandom";
import { ClientID } from "../Schemas";
import {
  assertNever,
  findClosestBy,
  minInt,
  simpleHash,
  toInt,
  within,
} from "../Util";
import { AttackImpl } from "./AttackImpl";
import {
  Alliance,
  AllianceInfo,
  AllianceRequest,
  AllPlayers,
  Attack,
  BuildableUnit,
  Cell,
  ColoredTeams,
  Embargo,
  EmojiMessage,
  GameMode,
  Gold,
  MAX_UPGRADE_AMOUNT,
  MutableAlliance,
  Player,
  PlayerBuildable,
  PlayerBuildableUnitType,
  PlayerID,
  PlayerInfo,
  PlayerProfile,
  PlayerType,
  Relation,
  Structures,
  Team,
  TerraNullius,
  Tick,
  Unit,
  UnitParams,
  UnitType,
} from "./Game";
import { GameImpl } from "./GameImpl";
import { andFN, manhattanDistFN, TileRef } from "./GameMap";
import {
  ATTACK_DELTA_INCOMING,
  ATTACK_DELTA_OUTGOING,
} from "./GameUpdateUtils";
import {
  AllianceView,
  AttackUpdate,
  GameUpdateType,
  PlayerUpdate,
} from "./GameUpdates";
import { ReadonlyTileSet, TileSet } from "./TileSet";
import {
  bestShoreDeploymentSource,
  canBuildTransportShip,
} from "./TransportShipUtils";
import { UnitImpl } from "./UnitImpl";

// Rot re-stamps every second, so a little slack keeps the cue from strobing.
const DECAY_CUE_GRACE_TICKS = 30;

interface Target {
  tick: Tick;
  target: Player;
}

class Donation {
  constructor(
    public readonly recipient: Player,
    public readonly tick: Tick,
  ) {}
}

// Shared singletons for empty collections in toFullUpdate. Sharing
// references lets diffPlayerUpdate's `a === b` fast paths skip structural
// comparison and avoids per-player-per-tick allocations. The arrays are
// frozen so accidental in-worker mutation throws instead of silently
// corrupting every player's updates; updates crossing to the main thread
// are structured-cloned (clones are mutable). Sets cannot be frozen
// (Set.add ignores freeze) — EMPTY_EMBARGOES must never be mutated.
const EMPTY_NUMBER_ARRAY: number[] = [];
const EMPTY_STRING_ARRAY: string[] = [];
const EMPTY_ATTACK_UPDATES: AttackUpdate[] = [];
const EMPTY_ALLIANCE_VIEWS: AllianceView[] = [];
const EMPTY_EMOJIS: EmojiMessage[] = [];
const EMPTY_EMBARGOES = new Set<string>();
// Reusable buffers for hot loops. The simulation is single-threaded and these
// are fully consumed before any re-entrant call, so sharing is safe.
const NEIGHBOR_SCRATCH: TileRef[] = [0, 0, 0, 0];
const UNITS_SCRATCH: Unit[] = [];
const TYPE_SET_SCRATCH = new Set<UnitType>();
// N, S, W, E — the sampling directions used by shoreReachableNeighbors().
const SHORE_DIRECTIONS_DX = [0, 0, -1, 1];
const SHORE_DIRECTIONS_DY = [-1, 1, 0, 0];
Object.freeze(EMPTY_NUMBER_ARRAY);
Object.freeze(EMPTY_STRING_ARRAY);
Object.freeze(EMPTY_ATTACK_UPDATES);
Object.freeze(EMPTY_ALLIANCE_VIEWS);
Object.freeze(EMPTY_EMOJIS);

export class PlayerImpl implements Player {
  public _lastTileChange: number = 0;
  public _pseudo_random: PseudoRandom;

  private _gold: bigint;
  private _troops: bigint;

  markedTraitorTick = -1;
  markedDoomsdayClockTick = -1;
  /** Tick territory rot last took land from this player (-1 = never). */
  private rottedAtTick = -1;
  private _betrayalCount: number = 0;

  private embargoes = new Map<PlayerID, Embargo>();

  public _borderTiles = new TileSet();

  public _units: Unit[] = [];
  public _tiles = new TileSet();

  public pastOutgoingAllianceRequests: AllianceRequest[] = [];
  private _expiredAlliances: Alliance[] = [];

  private targets_: Target[] = [];

  private outgoingEmojis_: EmojiMessage[] = [];
  private outgoingQuickChats_ = new Map<number, Tick>();

  private sentDonations: Donation[] = [];

  private relations = new Map<Player, number>();

  private lastDeleteUnitTick: Tick = -1;
  private lastEmbargoAllTick: Tick = -1;

  public _incomingAttacks: Attack[] = [];
  public _outgoingAttacks: Attack[] = [];
  public _outgoingLandAttacks: Attack[] = [];

  public _alliances: MutableAlliance[] = [];

  private _spawnTile: TileRef | undefined;
  private _isDisconnected = false;

  /**
   * Last PlayerUpdate emitted for this player on the worker→main channel.
   * Used by GameImpl's tick loop to compute field-level diffs. Undefined on
   * first emission (full snapshot sent).
   */
  public lastSentUpdate: PlayerUpdate | undefined;
  private lastOutgoingTroops: number[] = [];
  private lastIncomingTroops: number[] = [];

  constructor(
    private mg: GameImpl,
    private _smallID: number,
    private readonly playerInfo: PlayerInfo,
    startTroops: number,
    private readonly _team: Team | null,
  ) {
    this._troops = toInt(startTroops);
    this._gold = mg.config().startingGold(playerInfo);
    this._pseudo_random = new PseudoRandom(simpleHash(this.playerInfo.id));
  }

  largestClusterBoundingBox: { min: Cell; max: Cell } | null;

  /**
   * Build a PlayerUpdate for the worker→main wire.
   *
   * The first call for a player returns the full snapshot. Subsequent calls
   * return only fields that changed since the previous call (a partial
   * `{ type, id, ...changedFields }`), or `null` if nothing changed.
   *
   * tilesOwned / gold / troops are excluded from partial updates (they churn
   * for every alive player every tick): when any of them changed, a
   * `[smallID, tilesOwned, gold, troops]` quad is pushed to `statsOut`
   * instead, which GameImpl drains into the transferable
   * `packedPlayerUpdates` buffer. Attack troop counts likewise go to
   * `attackTroopsOut` as `[smallID, direction, index, troops]` quads
   * (→ `packedAttackUpdates`) instead of re-sending whole attack arrays.
   *
   * `lastSentUpdate` is updated in place to reflect the latest sent state so
   * unchanged ticks allocate zero objects or arrays.
   */
  toUpdate(
    statsOut?: number[],
    attackTroopsOut?: number[],
  ): PlayerUpdate | null {
    const prev = this.lastSentUpdate;
    if (prev === undefined) {
      const full = this.toFullUpdate();
      // Keep a private shallow copy so in-place snapshot updates on later ticks
      // never mutate the object returned on the first emission.
      this.lastSentUpdate = { ...full };
      const outA = full.outgoingAttacks!;
      this.lastOutgoingTroops.length = outA.length;
      for (let i = 0; i < outA.length; i++) {
        this.lastOutgoingTroops[i] = outA[i].troops;
      }
      const inA = full.incomingAttacks!;
      this.lastIncomingTroops.length = inA.length;
      for (let i = 0; i < inA.length; i++) {
        this.lastIncomingTroops[i] = inA[i].troops;
      }
      return full;
    }

    const smallID = this._smallID;
    const tilesOwned = this._tiles.size;
    const gold = this._gold;
    const troops = this.troops();
    if (
      prev.tilesOwned !== tilesOwned ||
      prev.gold !== gold ||
      prev.troops !== troops
    ) {
      if (statsOut !== undefined) {
        statsOut.push(smallID, tilesOwned, Number(gold), troops);
      }
      prev.tilesOwned = tilesOwned;
      prev.gold = gold;
      prev.troops = troops;
    }

    let diff: PlayerUpdate | null = null;
    const pid = this.playerInfo.id;

    const isAlive = tilesOwned > 0;
    if (prev.isAlive !== isAlive) {
      diff ??= { type: GameUpdateType.Player, id: pid };
      diff.isAlive = isAlive;
      prev.isAlive = isAlive;
    }

    const isDisconnected = this._isDisconnected;
    if (prev.isDisconnected !== isDisconnected) {
      diff ??= { type: GameUpdateType.Player, id: pid };
      diff.isDisconnected = isDisconnected;
      prev.isDisconnected = isDisconnected;
    }

    const deathStats = this.mg.stats().getPlayerStats(this);
    const killedBy = deathStats?.killedBy ?? null;
    if (prev.killedBy !== killedBy) {
      diff ??= { type: GameUpdateType.Player, id: pid };
      diff.killedBy = killedBy;
      prev.killedBy = killedBy;
    }
    const deathPosition = deathStats?.deathPosition ?? null;
    if (prev.deathPosition !== deathPosition) {
      diff ??= { type: GameUpdateType.Player, id: pid };
      diff.deathPosition = deathPosition;
      prev.deathPosition = deathPosition;
    }

    const isTraitor = this.isTraitor();
    if (prev.isTraitor !== isTraitor) {
      diff ??= { type: GameUpdateType.Player, id: pid };
      diff.isTraitor = isTraitor;
      prev.isTraitor = isTraitor;
    }
    const traitorRemainingTicks = this.getTraitorRemainingTicks();
    if (prev.traitorRemainingTicks !== traitorRemainingTicks) {
      diff ??= { type: GameUpdateType.Player, id: pid };
      diff.traitorRemainingTicks = traitorRemainingTicks;
      prev.traitorRemainingTicks = traitorRemainingTicks;
    }

    const inDoomsdayClock = this.inDoomsdayClock();
    if (prev.inDoomsdayClock !== inDoomsdayClock) {
      diff ??= { type: GameUpdateType.Player, id: pid };
      diff.inDoomsdayClock = inDoomsdayClock;
      prev.inDoomsdayClock = inDoomsdayClock;
    }
    if (prev.markedDoomsdayClockTick !== this.markedDoomsdayClockTick) {
      diff ??= { type: GameUpdateType.Player, id: pid };
      diff.markedDoomsdayClockTick = this.markedDoomsdayClockTick;
      prev.markedDoomsdayClockTick = this.markedDoomsdayClockTick;
    }
    const isDecaying = this.isDecaying();
    if (prev.isDecaying !== isDecaying) {
      diff ??= { type: GameUpdateType.Player, id: pid };
      diff.isDecaying = isDecaying;
      prev.isDecaying = isDecaying;
    }

    const hasSpawned = this._spawnTile !== undefined;
    if (prev.hasSpawned !== hasSpawned) {
      diff ??= { type: GameUpdateType.Player, id: pid };
      diff.hasSpawned = hasSpawned;
      prev.hasSpawned = hasSpawned;
    }
    if (prev.spawnTile !== this._spawnTile) {
      diff ??= { type: GameUpdateType.Player, id: pid };
      diff.spawnTile = this._spawnTile;
      prev.spawnTile = this._spawnTile;
    }

    if (prev.betrayals !== this._betrayalCount) {
      diff ??= { type: GameUpdateType.Player, id: pid };
      diff.betrayals = this._betrayalCount;
      prev.betrayals = this._betrayalCount;
    }
    if (prev.lastDeleteUnitTick !== this.lastDeleteUnitTick) {
      diff ??= { type: GameUpdateType.Player, id: pid };
      diff.lastDeleteUnitTick = this.lastDeleteUnitTick;
      prev.lastDeleteUnitTick = this.lastDeleteUnitTick;
    }

    // --- Alliances & Allies ---
    const curAlliances = this._alliances;
    const prevAlliances = prev.alliances!;
    const prevAllies = prev.allies!;
    if (curAlliances.length > 0 || prevAlliances.length > 0) {
      const extensionCutoff =
        this.mg.ticks() + this.mg.config().allianceExtensionPromptOffset();
      let alliesEqual = curAlliances.length === prevAllies.length;
      let alliancesEqual = curAlliances.length === prevAlliances.length;
      if (alliesEqual) {
        for (let i = 0; i < curAlliances.length; i++) {
          if (curAlliances[i].other(this).smallID() !== prevAllies[i]) {
            alliesEqual = false;
            break;
          }
        }
      }
      if (alliancesEqual) {
        for (let i = 0; i < curAlliances.length; i++) {
          const a = curAlliances[i];
          const pa = prevAlliances[i];
          if (
            a.id() !== pa.id ||
            a.other(this).id() !== pa.other ||
            a.createdAt() !== pa.createdAt ||
            a.expiresAt() !== pa.expiresAt ||
            a.expiresAt() <= extensionCutoff !== pa.hasExtensionRequest
          ) {
            alliancesEqual = false;
            break;
          }
        }
      }
      if (!alliesEqual) {
        const nextAllies =
          curAlliances.length === 0
            ? EMPTY_NUMBER_ARRAY
            : new Array<number>(curAlliances.length);
        for (let i = 0; i < curAlliances.length; i++) {
          nextAllies[i] = curAlliances[i].other(this).smallID();
        }
        diff ??= { type: GameUpdateType.Player, id: pid };
        diff.allies = nextAllies;
        prev.allies = nextAllies;
      }
      if (!alliancesEqual) {
        const nextViews =
          curAlliances.length === 0
            ? EMPTY_ALLIANCE_VIEWS
            : new Array<AllianceView>(curAlliances.length);
        for (let i = 0; i < curAlliances.length; i++) {
          const a = curAlliances[i];
          nextViews[i] = {
            id: a.id(),
            other: a.other(this).id(),
            createdAt: a.createdAt(),
            expiresAt: a.expiresAt(),
            hasExtensionRequest: a.expiresAt() <= extensionCutoff,
          };
        }
        diff ??= { type: GameUpdateType.Player, id: pid };
        diff.alliances = nextViews;
        prev.alliances = nextViews;
      }
    }

    // --- Embargoes ---
    const prevEmbargoes = prev.embargoes!;
    if (this.embargoes.size > 0 || prevEmbargoes.size > 0) {
      let embargoesEqual = this.embargoes.size === prevEmbargoes.size;
      if (embargoesEqual) {
        for (const id of this.embargoes.keys()) {
          if (!prevEmbargoes.has(id.toString())) {
            embargoesEqual = false;
            break;
          }
        }
      }
      if (!embargoesEqual) {
        let nextEmbargoes: Set<string>;
        if (this.embargoes.size === 0) {
          nextEmbargoes = EMPTY_EMBARGOES;
        } else {
          nextEmbargoes = new Set<string>();
          for (const id of this.embargoes.keys()) {
            nextEmbargoes.add(id.toString());
          }
        }
        diff ??= { type: GameUpdateType.Player, id: pid };
        diff.embargoes = nextEmbargoes;
        prev.embargoes = nextEmbargoes;
      }
    }

    // --- Targets ---
    const prevTargets = prev.targets!;
    if (this.targets_.length > 0 || prevTargets.length > 0) {
      const now = this.mg.ticks();
      const dur = this.mg.config().targetDuration();
      let activeCount = 0;
      let targetsEqual = true;
      for (let i = 0; i < this.targets_.length; i++) {
        const t = this.targets_[i];
        if (now - t.tick < dur) {
          if (
            activeCount >= prevTargets.length ||
            prevTargets[activeCount] !== t.target.smallID()
          ) {
            targetsEqual = false;
          }
          activeCount++;
        }
      }
      if (activeCount !== prevTargets.length) targetsEqual = false;
      if (!targetsEqual) {
        let nextTargets: number[];
        if (activeCount === 0) {
          nextTargets = EMPTY_NUMBER_ARRAY;
        } else {
          nextTargets = new Array<number>(activeCount);
          let w = 0;
          for (let i = 0; i < this.targets_.length; i++) {
            const t = this.targets_[i];
            if (now - t.tick < dur) {
              nextTargets[w++] = t.target.smallID();
            }
          }
        }
        diff ??= { type: GameUpdateType.Player, id: pid };
        diff.targets = nextTargets;
        prev.targets = nextTargets;
      }
    }

    // --- Outgoing Alliance Requests ---
    const allReqs = this.mg.allianceRequests;
    const prevReqs = prev.outgoingAllianceRequests!;
    if (allReqs.length > 0 || prevReqs.length > 0) {
      let reqCount = 0;
      let reqsEqual = true;
      for (let i = 0; i < allReqs.length; i++) {
        const ar = allReqs[i];
        if (ar.requestor() === this) {
          if (
            reqCount >= prevReqs.length ||
            prevReqs[reqCount] !== ar.recipient().id()
          ) {
            reqsEqual = false;
          }
          reqCount++;
        }
      }
      if (reqCount !== prevReqs.length) reqsEqual = false;
      if (!reqsEqual) {
        let nextReqs: string[];
        if (reqCount === 0) {
          nextReqs = EMPTY_STRING_ARRAY;
        } else {
          nextReqs = new Array<string>(reqCount);
          let w = 0;
          for (let i = 0; i < allReqs.length; i++) {
            const ar = allReqs[i];
            if (ar.requestor() === this) {
              nextReqs[w++] = ar.recipient().id();
            }
          }
        }
        diff ??= { type: GameUpdateType.Player, id: pid };
        diff.outgoingAllianceRequests = nextReqs;
        prev.outgoingAllianceRequests = nextReqs;
      }
    }

    // --- Outgoing Emojis ---
    const prevEmojis = prev.outgoingEmojis!;
    if (this.outgoingEmojis_.length > 0 || prevEmojis.length > 0) {
      const curEmojis =
        this.outgoingEmojis_.length > 0 ? this.outgoingEmojis() : EMPTY_EMOJIS;
      const nextEmojis = curEmojis.length > 0 ? curEmojis : EMPTY_EMOJIS;
      let emojisEqual = nextEmojis.length === prevEmojis.length;
      if (emojisEqual) {
        for (let i = 0; i < nextEmojis.length; i++) {
          const a = prevEmojis[i];
          const b = nextEmojis[i];
          if (
            a.message !== b.message ||
            a.senderID !== b.senderID ||
            a.recipientID !== b.recipientID ||
            a.createdAt !== b.createdAt
          ) {
            emojisEqual = false;
            break;
          }
        }
      }
      if (!emojisEqual) {
        diff ??= { type: GameUpdateType.Player, id: pid };
        diff.outgoingEmojis = nextEmojis;
        prev.outgoingEmojis = nextEmojis;
      }
    }

    // --- Outgoing Attacks (membership vs packed troop deltas) ---
    const curOut = this._outgoingAttacks;
    const prevOut = prev.outgoingAttacks!;
    if (curOut.length > 0 || prevOut.length > 0) {
      let outSame = curOut.length === prevOut.length;
      if (outSame) {
        for (let i = 0; i < curOut.length; i++) {
          const a = curOut[i];
          const p = prevOut[i];
          if (
            a.attacker().smallID() !== p.attackerID ||
            a.target().smallID() !== p.targetID ||
            a.id() !== p.id ||
            a.retreating() !== p.retreating
          ) {
            outSame = false;
            break;
          }
        }
      }
      if (outSame) {
        const lastTroops = this.lastOutgoingTroops;
        for (let i = 0; i < curOut.length; i++) {
          const t = curOut[i].troops();
          if (lastTroops[i] !== t) {
            lastTroops[i] = t;
            if (attackTroopsOut !== undefined) {
              attackTroopsOut.push(smallID, ATTACK_DELTA_OUTGOING, i, t);
            }
          }
        }
      } else {
        let nextOut: AttackUpdate[];
        if (curOut.length === 0) {
          this.lastOutgoingTroops.length = 0;
          nextOut = EMPTY_ATTACK_UPDATES;
        } else {
          nextOut = new Array<AttackUpdate>(curOut.length);
          this.lastOutgoingTroops.length = curOut.length;
          for (let i = 0; i < curOut.length; i++) {
            const a = curOut[i];
            const t = a.troops();
            this.lastOutgoingTroops[i] = t;
            nextOut[i] = {
              attackerID: a.attacker().smallID(),
              targetID: a.target().smallID(),
              troops: t,
              id: a.id(),
              retreating: a.retreating(),
            };
          }
        }
        diff ??= { type: GameUpdateType.Player, id: pid };
        diff.outgoingAttacks = nextOut;
        prev.outgoingAttacks = nextOut;
      }
    }

    // --- Incoming Attacks (membership vs packed troop deltas) ---
    const curIn = this._incomingAttacks;
    const prevIn = prev.incomingAttacks!;
    if (curIn.length > 0 || prevIn.length > 0) {
      let inCount = 0;
      let inSame = true;
      for (let i = 0; i < curIn.length; i++) {
        const a = curIn[i];
        if (!a.attacker().isAlive()) continue;
        if (inCount >= prevIn.length) {
          inSame = false;
        } else if (inSame) {
          const p = prevIn[inCount];
          if (
            a.attacker().smallID() !== p.attackerID ||
            a.target().smallID() !== p.targetID ||
            a.id() !== p.id ||
            a.retreating() !== p.retreating
          ) {
            inSame = false;
          }
        }
        inCount++;
      }
      if (inCount !== prevIn.length) inSame = false;

      if (inSame) {
        const lastTroops = this.lastIncomingTroops;
        let k = 0;
        for (let i = 0; i < curIn.length; i++) {
          const a = curIn[i];
          if (!a.attacker().isAlive()) continue;
          const t = a.troops();
          if (lastTroops[k] !== t) {
            lastTroops[k] = t;
            if (attackTroopsOut !== undefined) {
              attackTroopsOut.push(smallID, ATTACK_DELTA_INCOMING, k, t);
            }
          }
          k++;
        }
      } else {
        let nextIn: AttackUpdate[];
        if (inCount === 0) {
          this.lastIncomingTroops.length = 0;
          nextIn = EMPTY_ATTACK_UPDATES;
        } else {
          nextIn = new Array<AttackUpdate>(inCount);
          this.lastIncomingTroops.length = inCount;
          let k = 0;
          for (let i = 0; i < curIn.length; i++) {
            const a = curIn[i];
            if (!a.attacker().isAlive()) continue;
            const t = a.troops();
            this.lastIncomingTroops[k] = t;
            nextIn[k] = {
              attackerID: a.attacker().smallID(),
              targetID: a.target().smallID(),
              troops: t,
              id: a.id(),
              retreating: a.retreating(),
            };
            k++;
          }
        }
        diff ??= { type: GameUpdateType.Player, id: pid };
        diff.incomingAttacks = nextIn;
        prev.incomingAttacks = nextIn;
      }
    }

    return diff;
  }

  private toFullUpdate(): PlayerUpdate {
    // Empty collections reuse shared singletons (EMPTY_*) so
    // diffPlayerUpdate's reference fast paths hit and nothing is allocated.
    // This runs for every player every tick; most collections are empty for
    // most players. The singletons are never mutated — updates are
    // structured-cloned before leaving the worker.
    let outgoingAllianceRequests = EMPTY_STRING_ARRAY;
    for (const ar of this.mg.allianceRequests) {
      if (ar.requestor() === this) {
        if (outgoingAllianceRequests === EMPTY_STRING_ARRAY) {
          outgoingAllianceRequests = [];
        }
        outgoingAllianceRequests.push(ar.recipient().id());
      }
    }

    const alliances = this.alliances();
    let allies = EMPTY_NUMBER_ARRAY;
    let allianceViews = EMPTY_ALLIANCE_VIEWS;
    if (alliances.length > 0) {
      allies = alliances.map((a) => a.other(this).smallID());
      const extensionCutoff =
        this.mg.ticks() + this.mg.config().allianceExtensionPromptOffset();
      allianceViews = alliances.map(
        (a) =>
          ({
            id: a.id(),
            other: a.other(this).id(),
            createdAt: a.createdAt(),
            expiresAt: a.expiresAt(),
            hasExtensionRequest: a.expiresAt() <= extensionCutoff,
          }) satisfies AllianceView,
      );
    }

    let embargoes = EMPTY_EMBARGOES;
    if (this.embargoes.size > 0) {
      embargoes = new Set<string>();
      for (const id of this.embargoes.keys()) {
        embargoes.add(id.toString());
      }
    }

    let targets = EMPTY_NUMBER_ARRAY;
    if (this.targets_.length > 0) {
      const t = this.targets();
      if (t.length > 0) {
        targets = t.map((p) => p.smallID());
      }
    }

    let outgoingEmojis = EMPTY_EMOJIS;
    if (this.outgoingEmojis_.length > 0) {
      const e = this.outgoingEmojis();
      if (e.length > 0) {
        outgoingEmojis = e;
      }
    }

    const outgoingAttacks =
      this._outgoingAttacks.length === 0
        ? EMPTY_ATTACK_UPDATES
        : this._outgoingAttacks.map((a) => {
            return {
              attackerID: a.attacker().smallID(),
              targetID: a.target().smallID(),
              troops: a.troops(),
              id: a.id(),
              retreating: a.retreating(),
            } satisfies AttackUpdate;
          });

    let incomingAttacks = EMPTY_ATTACK_UPDATES;
    if (this._incomingAttacks.length > 0) {
      const incoming = this.incomingAttacks();
      if (incoming.length > 0) {
        incomingAttacks = incoming.map((a) => {
          return {
            attackerID: a.attacker().smallID(),
            targetID: a.target().smallID(),
            troops: a.troops(),
            id: a.id(),
            retreating: a.retreating(),
          } satisfies AttackUpdate;
        });
      }
    }

    // OFM live standings: elimination info is stored on the player's stats
    // (set live in the sim via mg.stats()), surfaced here so it rides the live
    // PlayerUpdate every tick rather than only appearing in the game-end record.
    const deathStats = this.mg.stats().getPlayerStats(this);

    return {
      type: GameUpdateType.Player,
      clientID: this.clientID(),
      name: this.name(),
      displayName: this.displayName(),
      clanTag: this.clanTag(),
      id: this.id(),
      team: this.team() ?? undefined,
      smallID: this.smallID(),
      playerType: this.type(),
      isAlive: this.isAlive(),
      isDisconnected: this.isDisconnected(),
      killedBy: deathStats?.killedBy ?? null,
      deathPosition: deathStats?.deathPosition ?? null,
      tilesOwned: this.numTilesOwned(),
      gold: this._gold,
      troops: this.troops(),
      allies: allies,
      embargoes: embargoes,
      isTraitor: this.isTraitor(),
      traitorRemainingTicks: this.getTraitorRemainingTicks(),
      inDoomsdayClock: this.inDoomsdayClock(),
      isDecaying: this.isDecaying(),
      markedDoomsdayClockTick: this.markedDoomsdayClockTick,
      targets: targets,
      outgoingEmojis: outgoingEmojis,
      outgoingAttacks: outgoingAttacks,
      incomingAttacks: incomingAttacks,
      outgoingAllianceRequests: outgoingAllianceRequests,
      alliances: allianceViews,
      hasSpawned: this.hasSpawned(),
      spawnTile: this._spawnTile,
      betrayals: this._betrayalCount,
      lastDeleteUnitTick: this.lastDeleteUnitTick,
      isLobbyCreator: this.isLobbyCreator(),
    };
  }

  smallID(): number {
    return this._smallID;
  }

  name(): string {
    return this.playerInfo.name;
  }
  displayName(): string {
    return this.playerInfo.displayName;
  }
  clanTag(): string | null {
    return this.playerInfo.clanTag;
  }
  clientID(): ClientID | null {
    return this.playerInfo.clientID;
  }

  id(): PlayerID {
    return this.playerInfo.id;
  }

  type(): PlayerType {
    return this.playerInfo.playerType;
  }

  units(): Unit[];
  units(types: readonly UnitType[]): Unit[];
  units(type: UnitType, type2?: UnitType, type3?: UnitType): Unit[];
  units(
    first?: UnitType | readonly UnitType[],
    second?: UnitType,
    third?: UnitType,
  ): Unit[] {
    if (first === undefined) {
      return this._units;
    }

    // Hot path. Matches are gathered into a reusable scratch buffer and
    // copied out with an exact-size slice, so each call allocates exactly
    // one right-sized result array. Fixed-arity parameters (rather than a
    // rest parameter) avoid allocating an argument array per call.
    const scratch = UNITS_SCRATCH;
    let n = 0;

    if (Array.isArray(first)) {
      const types = first as readonly UnitType[];
      if (types.length === 0) {
        return this._units;
      }
      const ts = TYPE_SET_SCRATCH;
      ts.clear();
      for (const t of types) {
        ts.add(t);
      }
      for (const u of this._units) {
        if (ts.has(u.type())) scratch[n++] = u;
      }
    } else if (second === undefined) {
      for (const u of this._units) {
        if (u.type() === first) scratch[n++] = u;
      }
    } else if (third === undefined) {
      for (const u of this._units) {
        const t = u.type();
        if (t === first || t === second) scratch[n++] = u;
      }
    } else {
      for (const u of this._units) {
        const t = u.type();
        if (t === first || t === second || t === third) scratch[n++] = u;
      }
    }
    return scratch.slice(0, n);
  }

  private numUnitsConstructed: Partial<Record<UnitType, number>> = {};
  private recordUnitConstructed(type: UnitType): void {
    if (this.numUnitsConstructed[type] !== undefined) {
      this.numUnitsConstructed[type]++;
    } else {
      this.numUnitsConstructed[type] = 1;
    }
  }

  // Count of units built by the player, including those still under
  // construction. recordUnitConstructed() is called in buildUnit() the moment a
  // unit is created (while still under construction), so numUnitsConstructed
  // already accounts for in-progress builds — don't re-count them.
  unitsConstructed(type: UnitType): number {
    return this.numUnitsConstructed[type] ?? 0;
  }

  // Count of units owned by the player, not including construction
  unitCount(type: UnitType): number {
    let total = 0;
    for (const unit of this._units) {
      if (unit.type() === type) {
        total += unit.level();
      }
    }
    return total;
  }

  // Count of units owned by the player, including construction
  unitsOwned(type: UnitType): number {
    let total = 0;
    for (const unit of this._units) {
      if (unit.type() === type) {
        if (unit.isUnderConstruction()) {
          total++;
        } else {
          total += unit.level();
        }
      }
    }
    return total;
  }

  sharesBorderWith(other: Player | TerraNullius): boolean {
    const map = this.mg.map();
    const otherID = other.smallID();
    const nbuf = NEIGHBOR_SCRATCH;
    for (const border of this._borderTiles) {
      const n = map.neighbors4(border, nbuf);
      for (let i = 0; i < n; i++) {
        if (map.ownerID(nbuf[i]) === otherID) {
          return true;
        }
      }
    }
    return false;
  }

  numTilesOwned(): number {
    return this._tiles.size;
  }

  tiles(): ReadonlyTileSet {
    return this._tiles;
  }

  borderTiles(): ReadonlyTileSet {
    return this._borderTiles;
  }

  nearby(): (Player | TerraNullius)[] {
    const ns: Set<Player | TerraNullius> = new Set();
    const shoreNs: (Player | TerraNullius)[] = [];
    const map = this.mg.map();
    const smallID = this.smallID();
    const nbuf = NEIGHBOR_SCRATCH;
    let shoreIdx = 0;

    this._borderTiles.forEach((border) => {
      const n = map.neighbors4(border, nbuf);
      for (let i = 0; i < n; i++) {
        const neighbor = nbuf[i];
        if (map.isLand(neighbor) && !map.isImpassable(neighbor)) {
          const owner = map.ownerID(neighbor);
          if (owner !== smallID) {
            ns.add(
              this.mg.playerBySmallID(owner) satisfies Player | TerraNullius,
            );
          }
        }
      }

      // Samples every 10th shore border tile, checking the tile 5 steps away in
      // each cardinal direction that immediately enters water (rivers <= 4 tiles).
      if (map.isShore(border) && shoreIdx++ % 10 === 0) {
        const bx = map.x(border);
        const by = map.y(border);
        for (let d = 0; d < 4; d++) {
          const dx = SHORE_DIRECTIONS_DX[d];
          const dy = SHORE_DIRECTIONS_DY[d];
          const x1 = bx + dx;
          const y1 = by + dy;
          if (!map.isValidCoord(x1, y1) || !map.isWater(map.ref(x1, y1))) {
            continue;
          }
          const nx = bx + dx * 5;
          const ny = by + dy * 5;
          if (!map.isValidCoord(nx, ny)) continue;
          const tile = map.ref(nx, ny);
          if (!map.isLand(tile) || map.isImpassable(tile)) continue;
          const owner = map.ownerID(tile);
          if (owner !== smallID) {
            shoreNs.push(
              this.mg.playerBySmallID(owner) satisfies Player | TerraNullius,
            );
          }
        }
      }
    });

    for (let i = 0; i < shoreNs.length; i++) {
      ns.add(shoreNs[i]);
    }
    return Array.from(ns);
  }

  isPlayer(): this is Player {
    return true as const;
  }
  setTroops(troops: number) {
    this._troops = toInt(troops);
  }
  conquer(tile: TileRef) {
    this.mg.conquer(this, tile);
  }
  orderRetreat(id: string) {
    const attack = this._outgoingAttacks.find((attack) => attack.id() === id);
    if (!attack) {
      console.warn(`Didn't find outgoing attack with id ${id}`);
      return;
    }
    attack.orderRetreat();
  }
  executeRetreat(id: string): void {
    const attack = this._outgoingAttacks.find((attack) => attack.id() === id);
    // Execution is delayed so it's not an error that the attack does not exist.
    if (!attack) {
      return;
    }
    attack.executeRetreat();
  }
  relinquish(tile: TileRef) {
    if (this.mg.owner(tile) !== this) {
      throw new Error(`Cannot relinquish tile not owned by this player`);
    }
    this.mg.relinquish(tile);
  }
  info(): PlayerInfo {
    return this.playerInfo;
  }

  isLobbyCreator(): boolean {
    return this.playerInfo.isLobbyCreator;
  }

  isAlive(): boolean {
    return this._tiles.size > 0;
  }

  hasSpawned(): boolean {
    return this._spawnTile !== undefined;
  }

  setSpawnTile(spawnTile: TileRef): void {
    this._spawnTile = spawnTile;
  }

  spawnTile(): TileRef | undefined {
    return this._spawnTile;
  }

  incomingAllianceRequests(): AllianceRequest[] {
    return this.mg.allianceRequests.filter((ar) => ar.recipient() === this);
  }

  outgoingAllianceRequests(): AllianceRequest[] {
    return this.mg.allianceRequests.filter((ar) => ar.requestor() === this);
  }

  alliances(): MutableAlliance[] {
    return this._alliances;
  }

  expiredAlliances(): Alliance[] {
    return [...this._expiredAlliances];
  }

  allies(): Player[] {
    return this.alliances().map((a) => a.other(this));
  }

  isAlliedWith(other: Player): boolean {
    if (other === this) {
      return false;
    }
    return this.allianceWith(other) !== null;
  }

  allianceWith(other: Player): MutableAlliance | null {
    if (other === this) {
      return null;
    }
    return (
      this.alliances().find(
        (a) => a.recipient() === other || a.requestor() === other,
      ) ?? null
    );
  }

  allianceInfo(other: Player): AllianceInfo | null {
    const alliance = this.allianceWith(other);
    if (!alliance) {
      return null;
    }
    const inExtensionWindow =
      alliance.expiresAt() <=
      this.mg.ticks() + this.mg.config().allianceExtensionPromptOffset();
    const canExtend =
      !this.isDisconnected() &&
      !other.isDisconnected() &&
      this.isAlive() &&
      other.isAlive() &&
      inExtensionWindow &&
      !alliance.agreedToExtend(this);
    return {
      expiresAt: alliance.expiresAt(),
      inExtensionWindow,
      myPlayerAgreedToExtend: alliance.agreedToExtend(this),
      otherAgreedToExtend: alliance.agreedToExtend(other),
      canExtend,
    };
  }

  canSendAllianceRequest(other: Player): boolean {
    if (this.mg.config().disableAlliances()) {
      return false;
    }
    if (other === this) {
      return false;
    }
    if (this.isDisconnected() || other.isDisconnected()) {
      // Disconnected players are marked as not-friendly even if they are allies,
      // so we need to return early if either player is disconnected.
      // Otherwise we could end up sending an alliance request to someone
      // we are already allied with.
      return false;
    }
    if (this.isFriendly(other) || !this.isAlive()) {
      return false;
    }

    const hasPending = this.outgoingAllianceRequests().some(
      (ar) => ar.recipient() === other,
    );

    if (hasPending) {
      return false;
    }

    const hasIncoming = this.incomingAllianceRequests().some(
      (ar) => ar.requestor() === other,
    );

    if (hasIncoming) {
      return true;
    }

    const recent = this.pastOutgoingAllianceRequests
      .filter((ar) => ar.recipient() === other)
      .sort((a, b) => b.createdAt() - a.createdAt());

    if (recent.length === 0) {
      return true;
    }

    const delta = this.mg.ticks() - recent[0].createdAt();

    return delta >= this.mg.config().allianceRequestCooldown();
  }

  breakAlliance(alliance: MutableAlliance): void {
    this.mg.breakAlliance(this, alliance);
  }

  removeAllAlliances(): void {
    this.mg.removeAlliancesByPlayerSilently(this);
  }

  isTraitor(): boolean {
    return this.getTraitorRemainingTicks() > 0;
  }

  getTraitorRemainingTicks(): number {
    if (this.markedTraitorTick < 0) return 0;
    const elapsed = this.mg.ticks() - this.markedTraitorTick;
    const duration = this.mg.config().traitorDuration();
    const remaining = duration - elapsed;
    return remaining > 0 ? remaining : 0;
  }

  markTraitor(): void {
    this.markedTraitorTick = this.mg.ticks();
    this._betrayalCount++; // Keep count for Nations too

    // Record stats (only for real Humans)
    this.mg.stats().betray(this);
  }

  // A dead player is never "in doomsday clock": nothing clears the mark on death
  // (the execution only processes alive contenders), so gate on isAlive() to
  // avoid a stuck skull/panel and per-tick update churn for eliminated players.
  inDoomsdayClock(): boolean {
    return this.isAlive() && this.markedDoomsdayClockTick >= 0;
  }

  // Ticks spent continuously below the doomsday-clock bar (0 when not marked or dead).
  doomsdayClockTicks(): number {
    return this.inDoomsdayClock()
      ? this.mg.ticks() - this.markedDoomsdayClockTick
      : 0;
  }

  enterDoomsdayClock(): void {
    if (this.markedDoomsdayClockTick < 0) {
      this.markedDoomsdayClockTick = this.mg.ticks();
    }
  }

  clearDoomsdayClock(): void {
    this.markedDoomsdayClockTick = -1;
    this.rottedAtTick = -1;
  }

  markRotted(): void {
    this.rottedAtTick = this.mg.ticks();
  }

  // Territory actively rotting. Stamped by the execution rather than derived from
  // troops vs the floor: that is a knife-edge equality (the drain lands exactly ON
  // the floor) and the floor moves as rot shrinks the cap, so a client-side copy
  // flickers.
  isDecaying(): boolean {
    if (!this.inDoomsdayClock() || this.rottedAtTick < 0) return false;
    return this.mg.ticks() - this.rottedAtTick <= DECAY_CUE_GRACE_TICKS;
  }

  betrayals(): number {
    return this._betrayalCount;
  }

  createAllianceRequest(recipient: Player): AllianceRequest | null {
    if (this.isAlliedWith(recipient)) {
      throw new Error(`cannot create alliance request, already allies`);
    }
    return this.mg.createAllianceRequest(this, recipient satisfies Player);
  }

  relation(other: Player): Relation {
    if (other === this) {
      throw new Error(`cannot get relation with self: ${this}`);
    }
    const relation = this.relations.get(other) ?? 0;
    return this.relationFromValue(relation);
  }

  private relationFromValue(relationValue: number): Relation {
    if (relationValue < -50) {
      return Relation.Hostile;
    }
    if (relationValue < 0) {
      return Relation.Distrustful;
    }
    if (relationValue < 50) {
      return Relation.Neutral;
    }
    return Relation.Friendly;
  }

  allRelationsSorted(): { player: Player; relation: Relation }[] {
    return Array.from(this.relations, ([k, v]) => ({ player: k, relation: v }))
      .filter((r) => r.player.isAlive())
      .sort((a, b) => a.relation - b.relation)
      .map((r) => ({
        player: r.player,
        relation: this.relationFromValue(r.relation),
      }));
  }

  updateRelation(other: Player, delta: number): void {
    if (other === this) {
      throw new Error(`cannot update relation with self: ${this}`);
    }
    const relation = this.relations.get(other) ?? 0;
    const newRelation = within(relation + delta, -100, 100);
    this.relations.set(other, newRelation);
  }

  decayRelations() {
    this.relations.forEach((r: number, p: Player) => {
      const sign = -1 * Math.sign(r);
      const delta = 0.05;
      r += sign * delta;
      if (Math.abs(r) < delta * 2) {
        r = 0;
      }
      this.relations.set(p, r);
    });
  }

  canTarget(other: Player): boolean {
    if (this === other) {
      return false;
    }
    if (this.isFriendly(other)) {
      return false;
    }
    for (const t of this.targets_) {
      if (this.mg.ticks() - t.tick < this.mg.config().targetCooldown()) {
        return false;
      }
    }
    return true;
  }

  target(other: Player): void {
    this.targets_.push({ tick: this.mg.ticks(), target: other });
    this.mg.target(this, other);
  }

  targets(): Player[] {
    return this.targets_
      .filter(
        (t) => this.mg.ticks() - t.tick < this.mg.config().targetDuration(),
      )
      .map((t) => t.target);
  }

  transitiveTargets(): Player[] {
    const ts = this.alliances()
      .map((a) => a.other(this))
      .flatMap((ally) => ally.targets());
    ts.push(...this.targets());
    return [...new Set(ts)] satisfies Player[];
  }

  sendEmoji(recipient: Player | typeof AllPlayers, emoji: string): void {
    if (recipient === this) {
      throw Error(`Cannot send emoji to oneself: ${this}`);
    }
    const msg: EmojiMessage = {
      message: emoji,
      senderID: this.smallID(),
      recipientID: recipient === AllPlayers ? recipient : recipient.smallID(),
      createdAt: this.mg.ticks(),
    };
    this.outgoingEmojis_.push(msg);
    this.mg.sendEmojiUpdate(msg);
  }

  outgoingEmojis(): EmojiMessage[] {
    return this.outgoingEmojis_
      .filter(
        (e) =>
          this.mg.ticks() - e.createdAt <
          this.mg.config().emojiMessageDuration(),
      )
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  canSendEmoji(recipient: Player | typeof AllPlayers): boolean {
    if (recipient === this) {
      return false;
    }
    const recipientID =
      recipient === AllPlayers ? AllPlayers : recipient.smallID();
    const prevMsgs = this.outgoingEmojis_.filter(
      (msg) => msg.recipientID === recipientID,
    );
    for (const msg of prevMsgs) {
      if (
        this.mg.ticks() - msg.createdAt <
        this.mg.config().emojiMessageCooldown()
      ) {
        return false;
      }
    }
    return true;
  }

  canSendQuickChat(recipient: Player): boolean {
    if (recipient === this) {
      return false;
    }
    const lastSentAt = this.outgoingQuickChats_.get(recipient.smallID());
    return (
      lastSentAt === undefined ||
      this.mg.ticks() - lastSentAt >= this.mg.config().quickChatCooldown()
    );
  }

  recordQuickChat(recipient: Player): void {
    this.outgoingQuickChats_.set(recipient.smallID(), this.mg.ticks());
  }

  canDonateGold(recipient: Player): boolean {
    if (recipient === this) {
      return false;
    }
    if (
      !this.isAlive() ||
      !recipient.isAlive() ||
      !this.isFriendly(recipient)
    ) {
      return false;
    }
    if (
      recipient.type() === PlayerType.Human &&
      this.mg.config().donateGold() === false
    ) {
      return false;
    }
    for (const donation of this.sentDonations) {
      if (donation.recipient === recipient) {
        if (
          this.mg.ticks() - donation.tick <
          this.mg.config().donateCooldown()
        ) {
          return false;
        }
      }
    }
    return true;
  }

  canDonateTroops(recipient: Player): boolean {
    if (recipient === this) {
      return false;
    }
    if (
      !this.isAlive() ||
      !recipient.isAlive() ||
      !this.isFriendly(recipient)
    ) {
      return false;
    }
    if (
      recipient.type() === PlayerType.Human &&
      this.mg.config().donateTroops() === false
    ) {
      return false;
    }
    for (const donation of this.sentDonations) {
      if (donation.recipient === recipient) {
        if (
          this.mg.ticks() - donation.tick <
          this.mg.config().donateCooldown()
        ) {
          return false;
        }
      }
    }
    return true;
  }

  donateTroops(recipient: Player, troops: number): boolean {
    // Defense-in-depth: canDonateTroops already checks this, but guard here too
    // to prevent self-donation if the method is called directly.
    if (recipient === this) return false;
    if (troops <= 0) return false;
    const removed = this.removeTroops(troops);
    if (removed === 0) return false;
    recipient.addTroops(removed);

    this.sentDonations.push(new Donation(recipient, this.mg.ticks()));
    this.mg.addUpdate({
      type: GameUpdateType.DonateEvent,
      donationType: "troops",
      senderId: this.id(),
      recipientId: recipient.id(),
      amount: BigInt(removed),
    });
    return true;
  }

  donateGold(recipient: Player, gold: Gold): boolean {
    // Defense-in-depth: canDonateGold already checks this, but guard here too
    // to prevent self-donation if the method is called directly.
    if (recipient === this) return false;
    if (gold <= 0n) return false;
    const removed = this.removeGold(gold);
    if (removed === 0n) return false;
    recipient.addGold(removed);

    this.sentDonations.push(new Donation(recipient, this.mg.ticks()));
    this.mg.addUpdate({
      type: GameUpdateType.DonateEvent,
      donationType: "gold",
      senderId: this.id(),
      recipientId: recipient.id(),
      amount: removed,
    });
    return true;
  }

  canDeleteUnit(): boolean {
    return (
      this.mg.ticks() - this.lastDeleteUnitTick >=
      this.mg.config().deleteUnitCooldown()
    );
  }

  recordDeleteUnit(): void {
    this.lastDeleteUnitTick = this.mg.ticks();
  }

  canEmbargoAll(): boolean {
    // Cooldown gate
    if (
      this.mg.ticks() - this.lastEmbargoAllTick <
      this.mg.config().embargoAllCooldown()
    ) {
      return false;
    }
    // At least one eligible player exists
    for (const p of this.mg.players()) {
      if (p.id() === this.id()) continue;
      if (p.type() === PlayerType.Bot) continue;
      if (this.isOnSameTeam(p)) continue;
      return true;
    }
    return false;
  }

  recordEmbargoAll(): void {
    this.lastEmbargoAllTick = this.mg.ticks();
  }

  hasEmbargoAgainst(other: Player): boolean {
    return this.embargoes.has(other.id());
  }

  canTrade(other: Player): boolean {
    const embargo =
      other.hasEmbargoAgainst(this) || this.hasEmbargoAgainst(other);
    return !embargo && other.id() !== this.id();
  }

  getEmbargoes(): Embargo[] {
    return [...this.embargoes.values()];
  }

  addEmbargo(other: Player, isTemporary: boolean): void {
    const embargo = this.embargoes.get(other.id());
    if (embargo !== undefined && !embargo.isTemporary) return;

    this.mg.addUpdate({
      type: GameUpdateType.EmbargoEvent,
      event: "start",
      playerID: this.smallID(),
      embargoedID: other.smallID(),
    });

    this.embargoes.set(other.id(), {
      createdAt: this.mg.ticks(),
      isTemporary: isTemporary,
      target: other,
    });
  }

  stopEmbargo(other: Player): void {
    this.embargoes.delete(other.id());
    this.mg.addUpdate({
      type: GameUpdateType.EmbargoEvent,
      event: "stop",
      playerID: this.smallID(),
      embargoedID: other.smallID(),
    });
  }

  endTemporaryEmbargo(other: Player): void {
    const embargo = this.embargoes.get(other.id());
    if (embargo !== undefined && !embargo.isTemporary) return;

    this.stopEmbargo(other);
  }

  tradingPartners(): Player[] {
    return this.mg
      .players()
      .filter((other) => other !== this && this.canTrade(other));
  }

  team(): Team | null {
    return this._team;
  }

  isOnSameTeam(other: Player): boolean {
    if (other === this) {
      return false;
    }
    if (this.team() === null || other.team() === null) {
      return false;
    }
    if (this.team() === ColoredTeams.Bot || other.team() === ColoredTeams.Bot) {
      return false;
    }
    return this._team === other.team();
  }

  isFriendly(other: Player, treatAFKFriendly: boolean = false): boolean {
    if (other === this) {
      return true;
    }
    if (other.isDisconnected() && !treatAFKFriendly) {
      return false;
    }
    return this.isOnSameTeam(other) || this.isAlliedWith(other);
  }

  gold(): Gold {
    return this._gold;
  }

  setGold(gold: Gold): void {
    this._gold = gold < 0n ? 0n : gold;
  }

  addGold(toAdd: Gold, tile?: TileRef): void {
    this._gold += toAdd;
    if (tile) {
      this.mg.addUpdate({
        type: GameUpdateType.BonusEvent,
        player: this.id(),
        tile,
        gold: Number(toAdd),
        troops: 0,
      });
    }
  }

  removeGold(toRemove: Gold): Gold {
    if (toRemove <= 0n) {
      return 0n;
    }
    const actualRemoved = minInt(this._gold, toRemove);
    this._gold -= actualRemoved;
    return actualRemoved;
  }

  troops(): number {
    return Number(this._troops);
  }

  addTroops(troops: number): void {
    if (troops < 0) {
      this.removeTroops(-1 * troops);
      return;
    }
    this._troops += toInt(troops);
  }
  removeTroops(troops: number): number {
    if (troops <= 0) {
      return 0;
    }
    const toRemove = minInt(this._troops, toInt(troops));
    this._troops -= toRemove;
    return Number(toRemove);
  }

  captureUnit(unit: Unit): void {
    if (unit.owner() === this) {
      throw new Error(`Cannot capture unit, ${this} already owns ${unit}`);
    }
    unit.setOwner(this);
  }

  buildUnit<T extends UnitType>(
    type: T,
    spawnTile: TileRef,
    params: UnitParams<T>,
  ): Unit {
    if (this.mg.config().isUnitDisabled(type)) {
      throw new Error(
        `Attempted to build disabled unit ${type} at tile ${spawnTile} by player ${this.name()}`,
      );
    }

    const cost = this.mg.unitInfo(type).cost(this.mg, this);
    const b = new UnitImpl(
      type,
      this.mg,
      spawnTile,
      this.mg.nextUnitID(),
      this,
      params,
    );
    this._units.push(b);
    this.recordUnitConstructed(type);
    this.removeGold(cost);
    this.removeTroops("troops" in params ? (params.troops ?? 0) : 0);
    this.mg.addUpdate(b.toUpdate());
    this.mg.addUnit(b);

    return b;
  }

  public findUnitToUpgrade(type: UnitType, targetTile: TileRef): Unit | false {
    const unit = this.findExistingUnitToUpgrade(type, targetTile);
    if (unit === false || !this.canUpgradeUnit(unit)) {
      return false;
    }
    return unit;
  }

  private findExistingUnitToUpgrade(
    type: UnitType,
    targetTile: TileRef,
  ): Unit | false {
    const closest = findClosestBy(
      this.mg.nearbyUnits(
        targetTile,
        this.mg.config().structureMinDist(),
        type,
        undefined,
        true,
      ),
      (entry) => entry.distSquared,
    );

    return closest?.unit ?? false;
  }

  private canBuildUnitType(
    unitType: UnitType,
    knownCost: Gold | null = null,
  ): boolean {
    if (this.mg.config().isUnitDisabled(unitType)) {
      return false;
    }
    const cost = knownCost ?? this.mg.unitInfo(unitType).cost(this.mg, this);
    if (this._gold < cost) {
      return false;
    }
    if (unitType !== UnitType.MIRVWarhead && !this.isAlive()) {
      return false;
    }
    return true;
  }

  private canUpgradeUnitType(unitType: UnitType): boolean {
    return Boolean(this.mg.config().unitInfo(unitType).upgradable);
  }

  private isUnitValidToUpgrade(unit: Unit): boolean {
    if (unit.isUnderConstruction()) {
      return false;
    }
    if (unit.isMarkedForDeletion()) {
      return false;
    }
    if (unit.owner() !== this) {
      return false;
    }
    return true;
  }

  public canUpgradeUnit(unit: Unit): boolean {
    if (!this.canUpgradeUnitType(unit.type())) {
      return false;
    }
    if (!this.canBuildUnitType(unit.type())) {
      return false;
    }
    if (!this.isUnitValidToUpgrade(unit)) {
      return false;
    }
    return true;
  }

  upgradeUnit(unit: Unit) {
    const cost = this.mg.unitInfo(unit.type()).cost(this.mg, this);
    this.removeGold(cost);
    unit.increaseLevel();
    this.recordUnitConstructed(unit.type());
  }

  public buildableUnits(
    tile: TileRef | null,
    units: readonly PlayerBuildableUnitType[] = PlayerBuildable.types,
  ): BuildableUnit[] {
    const mg = this.mg;
    const config = mg.config();
    const rail = mg.railNetwork();
    const inSpawnPhase = mg.inSpawnPhase();

    const validTiles =
      tile !== null && units.some((u) => Structures.has(u))
        ? this.validStructureSpawnTiles(tile)
        : [];

    const len = units.length;
    const result = new Array<BuildableUnit>(len);

    for (let i = 0; i < len; i++) {
      const u = units[i];

      const cost = config.unitInfo(u).cost(mg, this);
      let canUpgrade: number | false = false;
      let canBuild: TileRef | false = false;

      if (tile !== null && this.canBuildUnitType(u, cost) && !inSpawnPhase) {
        if (this.canUpgradeUnitType(u)) {
          const existingUnit = this.findExistingUnitToUpgrade(u, tile);
          if (
            existingUnit !== false &&
            this.isUnitValidToUpgrade(existingUnit)
          ) {
            canUpgrade = existingUnit.id();
          }
        }
        canBuild = this.canSpawnUnitType(u, tile, validTiles);
      }

      const buildNew = canBuild !== false && canUpgrade === false;

      // Cumulative bulk-upgrade totals. Each upgrade raises the unit's level
      // and the constructed count, so step n costs the same as if the player
      // already had n extra units — cost(mg, this, n).
      let upgradeCosts: Gold[] | undefined;
      if (canUpgrade !== false) {
        upgradeCosts = new Array<Gold>(MAX_UPGRADE_AMOUNT);
        let total = 0n;
        for (let n = 0; n < MAX_UPGRADE_AMOUNT; n++) {
          total += config.unitInfo(u).cost(mg, this, n);
          upgradeCosts[n] = total;
        }
      }

      result[i] = {
        type: u,
        canBuild,
        canUpgrade,
        cost,
        upgradeCosts,
        overlappingRailroads: buildNew
          ? rail.overlappingRailroads(u, canBuild as TileRef)
          : [],
        ghostRailPaths: buildNew
          ? rail.computeGhostRailPaths(u, canBuild as TileRef)
          : [],
      };
    }

    return result;
  }

  canBuild(
    unitType: UnitType,
    targetTile: TileRef,
    validTiles: TileRef[] | null = null,
  ): TileRef | false {
    if (!this.canBuildUnitType(unitType)) {
      return false;
    }

    return this.canSpawnUnitType(unitType, targetTile, validTiles);
  }

  private canSpawnUnitType(
    unitType: UnitType,
    targetTile: TileRef,
    validTiles: TileRef[] | null,
  ): TileRef | false {
    switch (unitType) {
      case UnitType.MIRV:
        if (!this.mg.hasOwner(targetTile)) {
          return false;
        }
        return this.nukeSpawn(targetTile, unitType);
      case UnitType.AtomBomb:
      case UnitType.HydrogenBomb:
        return this.nukeSpawn(targetTile, unitType);
      case UnitType.MIRVWarhead:
        return targetTile;
      case UnitType.Port:
        return this.portSpawn(targetTile, validTiles);
      case UnitType.Warship:
        return this.warshipSpawn(targetTile);
      case UnitType.WaterBomb:
        return this.waterBombSpawn(targetTile);
      case UnitType.Shell:
      case UnitType.SAMMissile:
        return targetTile;
      case UnitType.TransportShip:
        return canBuildTransportShip(this.mg, this, targetTile);
      case UnitType.TradeShip:
        return this.tradeShipSpawn(targetTile);
      case UnitType.Train:
        return this.landBasedUnitSpawn(targetTile);
      case UnitType.MissileSilo:
      case UnitType.DefensePost:
      case UnitType.SAMLauncher:
      case UnitType.City:
      case UnitType.Factory:
      case UnitType.TankFactory:
        return this.landBasedStructureSpawn(targetTile, validTiles);
      case UnitType.Tank:
        return this.landBasedUnitSpawn(targetTile);
      case UnitType.TankShell:
        return targetTile;
      default:
        assertNever(unitType);
    }
  }

  nukeSpawn(tile: TileRef, nukeType: UnitType): TileRef | false {
    const mg = this.mg;
    if (mg.isSpawnImmunityActive()) {
      return false;
    }
    // Impassable terrain cannot be nuked.
    if (mg.isImpassable(tile)) {
      return false;
    }
    const owner = this.mg.owner(tile);
    // Allow nuking teammates after the game is over (aftergame fun)
    const gameOver = mg.getWinner() !== null;
    if (owner.isPlayer()) {
      if (this.isOnSameTeam(owner) && !gameOver) {
        return false;
      }
    }
    const config = mg.config();

    // Prevent launching nukes that would hit teammate structures (only in team games).
    // Disabled after game-over so players can nuke teammates in the aftergame.
    if (
      config.gameConfig().gameMode === GameMode.Team &&
      nukeType !== UnitType.MIRV &&
      !gameOver
    ) {
      const magnitude = config.nukeMagnitudes(nukeType);
      const wouldHitTeammate = mg.anyUnitNearby(
        tile,
        magnitude.outer,
        Structures.types,
        (unit) => unit.owner().isPlayer() && this.isOnSameTeam(unit.owner()),
      );
      if (wouldHitTeammate) {
        return false;
      }
    }

    // only get missilesilos that are not on cooldown, not under construction, and not disabled
    const readySilos = this.units(UnitType.MissileSilo).filter(
      (silo) =>
        silo.isActive() &&
        !silo.isInCooldown() &&
        !silo.isUnderConstruction() &&
        !silo.isDisabled(),
    );
    readySilos.sort(
      (a, b) =>
        mg.manhattanDist(a.tile(), tile) - mg.manhattanDist(b.tile(), tile),
    );
    return readySilos[0]?.tile() ?? false;
  }

  portSpawn(tile: TileRef, validTiles: TileRef[] | null): TileRef | false {
    const spawns = Array.from(
      this.mg.bfs(
        tile,
        manhattanDistFN(tile, this.mg.config().radiusPortSpawn()),
      ),
    )
      .filter((t) => this.mg.owner(t) === this && this.mg.isShore(t))
      .sort(
        (a, b) =>
          this.mg.manhattanDist(a, tile) - this.mg.manhattanDist(b, tile),
      );
    const validTileSet = new Set(
      validTiles ?? this.validStructureSpawnTiles(tile),
    );
    for (const t of spawns) {
      if (validTileSet.has(t)) {
        return t;
      }
    }
    return false;
  }

  warshipSpawn(tile: TileRef): TileRef | false {
    if (!this.mg.isWater(tile)) {
      return false;
    }

    const tileComponent = this.mg.getWaterComponent(tile);

    // Check if we are escorting a transport ship (troops >= 100,000)
    const nearbyTransportShips = this.mg.nearbyUnits(
      tile,
      36, // ~6 tiles search radius squared
      [UnitType.TransportShip],
    );
    for (const { unit } of nearbyTransportShips) {
      if (
        unit.owner() === this &&
        unit.troops() >= 100000 &&
        tileComponent !== null &&
        this.mg.hasWaterComponent(unit.tile(), tileComponent)
      ) {
        // Spawn right at the transport ship's tile!
        return unit.tile();
      }
    }

    const bestPort = findClosestBy(
      this.units(UnitType.Port),
      (port) => this.mg.manhattanDist(port.tile(), tile),
      (port) =>
        port.isActive() &&
        !port.isUnderConstruction() &&
        tileComponent !== null &&
        this.mg.hasWaterComponent(port.tile(), tileComponent),
    );

    return bestPort?.tile() ?? false;
  }

  waterBombSpawn(tile: TileRef): TileRef | false {
    if (!this.mg.isWater(tile)) {
      return false;
    }
    if (this.unitCount(UnitType.WaterBomb) >= 5) {
      return false;
    }
    return tile;
  }

  landBasedUnitSpawn(tile: TileRef): TileRef | false {
    return this.mg.isLand(tile) && !this.mg.isImpassable(tile) ? tile : false;
  }

  landBasedStructureSpawn(
    tile: TileRef,
    validTiles: TileRef[] | null = null,
  ): TileRef | false {
    const tiles = validTiles ?? this.validStructureSpawnTiles(tile);
    if (tiles.length === 0) {
      return false;
    }
    return tiles[0];
  }

  private validStructureSpawnTiles(tile: TileRef): TileRef[] {
    if (this.mg.owner(tile) !== this) {
      return [];
    }
    const searchRadius = 15;
    const searchRadiusSquared = searchRadius ** 2;

    const nearbyUnits = this.mg.nearbyUnits(
      tile,
      searchRadius * 2,
      Structures.types,
      undefined,
      true,
    );
    const nearbyTiles = this.mg.bfs(tile, (gm, t) => {
      return (
        this.mg.euclideanDistSquared(tile, t) < searchRadiusSquared &&
        gm.ownerID(t) === this.smallID()
      );
    });
    const validSet: Set<TileRef> = new Set(nearbyTiles);

    const minDistSquared = this.mg.config().structureMinDist() ** 2;
    for (const t of nearbyTiles) {
      for (const { unit } of nearbyUnits) {
        if (this.mg.euclideanDistSquared(unit.tile(), t) < minDistSquared) {
          validSet.delete(t);
          break;
        }
      }
    }
    const valid = Array.from(validSet);
    valid.sort(
      (a, b) =>
        this.mg.euclideanDistSquared(a, tile) -
        this.mg.euclideanDistSquared(b, tile),
    );
    return valid;
  }

  tradeShipSpawn(targetTile: TileRef): TileRef | false {
    return this.units(UnitType.Port).find((u) => u.tile() === targetTile)
      ? targetTile
      : false;
  }
  lastTileChange(): Tick {
    return this._lastTileChange;
  }

  isDisconnected(): boolean {
    return this._isDisconnected;
  }

  markDisconnected(isDisconnected: boolean): void {
    this._isDisconnected = isDisconnected;
  }

  hash(): number {
    return (
      simpleHash(this.id()) * (this.troops() + this.numTilesOwned()) +
      this._units.reduce((acc, unit) => acc + unit.hash(), 0)
    );
  }
  toString(): string {
    return `Player:{name:${this.info().name},clientID:${
      this.info().clientID
    },isAlive:${this.isAlive()},troops:${
      this._troops
    },numTileOwned:${this.numTilesOwned()}}]`;
  }

  public playerProfile(): PlayerProfile {
    const rel = {
      relations: Object.fromEntries(
        this.allRelationsSorted().map(({ player, relation }) => [
          player.smallID(),
          relation,
        ]),
      ),
      alliances: this.alliances().map((a) => a.other(this).smallID()),
    };
    return rel;
  }

  createAttack(
    target: Player | TerraNullius,
    troops: number,
    sourceTile: TileRef | null,
    border: Set<number>,
    targetTile: TileRef | null = null,
  ): Attack {
    const attack = new AttackImpl(
      this._pseudo_random.nextID(),
      target,
      this,
      troops,
      sourceTile,
      border,
      this.mg,
      targetTile,
    );
    this._outgoingAttacks.push(attack);
    if (target.isPlayer()) {
      (target as PlayerImpl)._incomingAttacks.push(attack);
    }
    return attack;
  }
  outgoingAttacks(): Attack[] {
    return this._outgoingAttacks;
  }
  incomingAttacks(): Attack[] {
    return this._incomingAttacks.filter((a) => a.attacker().isAlive());
  }

  public isImmune(): boolean {
    if (this.type() === PlayerType.Human) {
      return this.mg.isSpawnImmunityActive();
    }
    if (this.type() === PlayerType.Nation) {
      return this.mg.isNationSpawnImmunityActive();
    }
    return false;
  }

  public canAttackPlayer(
    player: Player,
    treatAFKFriendly: boolean = false,
  ): boolean {
    if (this.type() !== PlayerType.Human) {
      // Only human attackers respect PVP immunity
      return !this.isFriendly(player, treatAFKFriendly);
    }
    return !player.isImmune() && !this.isFriendly(player, treatAFKFriendly);
  }

  public canAttack(tile: TileRef): boolean {
    const owner = this.mg.owner(tile);
    if (owner === this) {
      return false;
    }

    if (owner.isPlayer() && !this.canAttackPlayer(owner)) {
      return false;
    }

    if (!this.mg.isLand(tile) || this.mg.isImpassable(tile)) {
      return false;
    }
    if (this.mg.hasOwner(tile)) {
      return this.sharesBorderWith(owner);
    } else {
      for (const t of this.mg.bfs(
        tile,
        andFN(
          (gm, t) => !gm.hasOwner(t) && gm.isLand(t) && !gm.isImpassable(t),
          manhattanDistFN(tile, 200),
        ),
      )) {
        for (const n of this.mg.neighbors(t)) {
          if (this.mg.owner(n) === this) {
            return true;
          }
        }
      }
      return false;
    }
  }

  bestTransportShipSpawn(targetTile: TileRef): TileRef | false {
    return bestShoreDeploymentSource(this.mg, this, targetTile) ?? false;
  }
}
