export type TurningPointCategory =
  | "territory_swing"
  | "troop_collapse"
  | "elimination"
  | "betrayal"
  | "nuke_strike"
  | "lead_change"
  | "revenge";

export interface TurningPointPlayerSnapshot {
  id: string;
  clientID: string | null;
  name: string;
  isAlive: boolean;
  tilesOwned: number;
  troops: number;
}

export interface TurningPointItem {
  id: string;
  tick: number;
  elapsedSeconds: number;
  category: TurningPointCategory;
  badgeKey: string;
  descriptionKey: string;
  params: Record<string, string | number>;
  highlight: boolean;
  score: number;
}

export interface TurningPointSummaryContext {
  winnerClientID?: string | null;
  winnerName?: string | null;
  myClientID?: string | null;
  myName?: string | null;
  maxItems?: number;
}

interface CandidateTurningPoint {
  id: string;
  tick: number;
  category: TurningPointCategory;
  badgeKey: string;
  descriptionKey: string;
  params: Record<string, string | number>;
  actorClientID: string | null;
  actorName: string;
  targetClientID: string | null;
  targetName: string | null;
  baseScore: number;
  isRivalEvent: boolean;
}

interface PlayerWindowSample {
  tick: number;
  tilesOwned: number;
  troops: number;
}

const TICKS_PER_SECOND = 10;
const SNAPSHOT_INTERVAL_TICKS = 50;
const ROLLING_WINDOW_TICKS = 300;
const DEDUPE_WINDOW_TICKS = 220;
const MIN_TERRITORY_SWING_PERCENT = 6;
const MIN_TROOP_COLLAPSE_BEFORE = 15000;
const MIN_TROOP_COLLAPSE_DROP_PERCENT = 45;
const MIN_LEADER_PERCENT = 12;
const MIN_LEADER_MARGIN_PERCENT = 2;

export function formatMatchTimestamp(elapsedSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(elapsedSeconds));
  const mins = Math.floor(safeSeconds / 60);
  const secs = safeSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export class TurningPointsTracker {
  private candidates: CandidateTurningPoint[] = [];
  private history = new Map<string, PlayerWindowSample[]>();
  private lastSampleTick = -SNAPSHOT_INTERVAL_TICKS;
  private currentLeaderId: string | null = null;
  private currentLeaderPercent = 0;
  private nextId = 1;

  public reset(): void {
    this.candidates = [];
    this.history.clear();
    this.lastSampleTick = -SNAPSHOT_INTERVAL_TICKS;
    this.currentLeaderId = null;
    this.currentLeaderPercent = 0;
    this.nextId = 1;
  }

  public recordTickSnapshot(
    tick: number,
    totalLandTiles: number,
    players: readonly TurningPointPlayerSnapshot[],
  ): void {
    if (
      totalLandTiles <= 0 ||
      tick - this.lastSampleTick < SNAPSHOT_INTERVAL_TICKS
    ) {
      return;
    }
    this.lastSampleTick = tick;

    let topPlayer: TurningPointPlayerSnapshot | null = null;
    let secondTiles = 0;

    for (const player of players) {
      if (!player.isAlive) {
        continue;
      }

      if (topPlayer === null || player.tilesOwned > topPlayer.tilesOwned) {
        secondTiles = topPlayer ? topPlayer.tilesOwned : 0;
        topPlayer = player;
      } else if (player.tilesOwned > secondTiles) {
        secondTiles = player.tilesOwned;
      }

      let samples = this.history.get(player.id);
      if (!samples) {
        samples = [];
        this.history.set(player.id, samples);
      }
      samples.push({
        tick,
        tilesOwned: player.tilesOwned,
        troops: player.troops,
      });

      // Prune samples older than the rolling window.
      while (
        samples.length > 2 &&
        tick - samples[0].tick > ROLLING_WINDOW_TICKS
      ) {
        samples.shift();
      }

      const baseline = samples[0];
      if (!baseline || tick - baseline.tick < SNAPSHOT_INTERVAL_TICKS) {
        continue;
      }

      const deltaTiles = player.tilesOwned - baseline.tilesOwned;
      const swingPercent = Math.round(
        (Math.abs(deltaTiles) / totalLandTiles) * 100,
      );
      if (swingPercent >= MIN_TERRITORY_SWING_PERCENT) {
        const isGain = deltaTiles > 0;
        this.pushCandidate({
          tick,
          category: "territory_swing",
          badgeKey: "turning_points.badge.territory_swing",
          descriptionKey: isGain
            ? "turning_points.desc.territory_surge"
            : "turning_points.desc.territory_collapse",
          params: {
            player: player.name,
            percent: swingPercent,
          },
          actorClientID: player.clientID,
          actorName: player.name,
          targetClientID: null,
          targetName: null,
          baseScore: 55 + Math.min(40, swingPercent * 2),
          isRivalEvent: false,
        });
      }

      if (
        baseline.troops >= MIN_TROOP_COLLAPSE_BEFORE &&
        player.troops < baseline.troops
      ) {
        const lostTroops = baseline.troops - player.troops;
        const dropPercent = Math.round((lostTroops / baseline.troops) * 100);
        if (dropPercent >= MIN_TROOP_COLLAPSE_DROP_PERCENT) {
          this.pushCandidate({
            tick,
            category: "troop_collapse",
            badgeKey: "turning_points.badge.troop_collapse",
            descriptionKey: "turning_points.desc.troop_collapse",
            params: {
              player: player.name,
              percent: dropPercent,
            },
            actorClientID: player.clientID,
            actorName: player.name,
            targetClientID: null,
            targetName: null,
            baseScore: 48 + Math.min(32, Math.floor(dropPercent / 2)),
            isRivalEvent: false,
          });
        }
      }
    }

    if (topPlayer !== null) {
      const topPercent = Math.round(
        (topPlayer.tilesOwned / totalLandTiles) * 100,
      );
      const secondPercent = Math.round((secondTiles / totalLandTiles) * 100);
      const margin = topPercent - secondPercent;

      if (
        topPercent >= MIN_LEADER_PERCENT &&
        margin >= MIN_LEADER_MARGIN_PERCENT &&
        this.currentLeaderId !== null &&
        this.currentLeaderId !== topPlayer.id
      ) {
        this.pushCandidate({
          tick,
          category: "lead_change",
          badgeKey: "turning_points.badge.lead_change",
          descriptionKey: "turning_points.desc.lead_change",
          params: {
            player: topPlayer.name,
            percent: topPercent,
          },
          actorClientID: topPlayer.clientID,
          actorName: topPlayer.name,
          targetClientID: null,
          targetName: null,
          baseScore: 52 + Math.min(28, topPercent),
          isRivalEvent: false,
        });
      }

      if (topPercent >= MIN_LEADER_PERCENT) {
        this.currentLeaderId = topPlayer.id;
        this.currentLeaderPercent = topPercent;
      }
    }
  }

  public recordConquest(args: {
    tick: number;
    conquerorName: string;
    conquerorClientID: string | null;
    conqueredName: string;
    conqueredClientID: string | null;
    conqueredTilesBefore: number;
    totalLandTiles: number;
    wasRival: boolean;
    wasNemesis: boolean;
    wasRevenge: boolean;
  }): void {
    const sharePercent =
      args.totalLandTiles > 0
        ? Math.round((args.conqueredTilesBefore / args.totalLandTiles) * 100)
        : 0;
    const isRevenge = args.wasRevenge || args.wasNemesis;
    const category: TurningPointCategory = isRevenge
      ? "revenge"
      : "elimination";
    const badgeKey = isRevenge
      ? "turning_points.badge.revenge"
      : "turning_points.badge.elimination";
    const descriptionKey = args.wasRevenge
      ? "turning_points.desc.revenge_elimination"
      : args.wasNemesis
        ? "turning_points.desc.nemesis_elimination"
        : "turning_points.desc.elimination";

    this.pushCandidate({
      tick: args.tick,
      category,
      badgeKey,
      descriptionKey,
      params: {
        attacker: args.conquerorName,
        victim: args.conqueredName,
      },
      actorClientID: args.conquerorClientID,
      actorName: args.conquerorName,
      targetClientID: args.conqueredClientID,
      targetName: args.conqueredName,
      baseScore:
        50 +
        Math.min(35, sharePercent * 2) +
        (args.wasRevenge ? 28 : args.wasNemesis ? 22 : args.wasRival ? 14 : 0),
      isRivalEvent: args.wasRival || args.wasNemesis || args.wasRevenge,
    });
  }

  public recordBetrayal(args: {
    tick: number;
    traitorName: string;
    traitorClientID: string | null;
    betrayedName: string;
    betrayedClientID: string | null;
    wasRival: boolean;
  }): void {
    this.pushCandidate({
      tick: args.tick,
      category: "betrayal",
      badgeKey: "turning_points.badge.betrayal",
      descriptionKey: args.wasRival
        ? "turning_points.desc.rival_betrayal"
        : "turning_points.desc.betrayal",
      params: {
        traitor: args.traitorName,
        betrayed: args.betrayedName,
      },
      actorClientID: args.traitorClientID,
      actorName: args.traitorName,
      targetClientID: args.betrayedClientID,
      targetName: args.betrayedName,
      baseScore: 54 + (args.wasRival ? 18 : 0),
      isRivalEvent: args.wasRival,
    });
  }

  public recordNukeStrike(args: {
    tick: number;
    launcherName: string;
    launcherClientID: string | null;
    targetName: string | null;
    targetClientID: string | null;
    nukeLabel: string;
    tilesAffected: number;
    totalLandTiles: number;
  }): void {
    const sharePercent =
      args.totalLandTiles > 0
        ? Math.round((args.tilesAffected / args.totalLandTiles) * 100)
        : 0;
    this.pushCandidate({
      tick: args.tick,
      category: "nuke_strike",
      badgeKey: "turning_points.badge.nuke_strike",
      descriptionKey: args.targetName
        ? "turning_points.desc.nuke_strike_target"
        : "turning_points.desc.nuke_strike",
      params: {
        attacker: args.launcherName,
        target: args.targetName ?? "",
        weapon: args.nukeLabel,
      },
      actorClientID: args.launcherClientID,
      actorName: args.launcherName,
      targetClientID: args.targetClientID,
      targetName: args.targetName,
      baseScore: 52 + Math.min(30, sharePercent * 3),
      isRivalEvent: false,
    });
  }

  public summarize(context: TurningPointSummaryContext): TurningPointItem[] {
    const maxItems = Math.max(1, Math.min(5, context.maxItems ?? 4));
    const maxTick = this.candidates.reduce(
      (acc, item) => (item.tick > acc ? item.tick : acc),
      1,
    );

    const scored = this.candidates.map((candidate) => {
      let score = candidate.baseScore;
      const involvesMe =
        (context.myClientID !== null &&
          context.myClientID !== undefined &&
          (candidate.actorClientID === context.myClientID ||
            candidate.targetClientID === context.myClientID)) ||
        (context.myName !== null &&
          context.myName !== undefined &&
          (candidate.actorName === context.myName ||
            candidate.targetName === context.myName));

      const involvesWinner =
        (context.winnerClientID !== null &&
          context.winnerClientID !== undefined &&
          (candidate.actorClientID === context.winnerClientID ||
            candidate.targetClientID === context.winnerClientID)) ||
        (context.winnerName !== null &&
          context.winnerName !== undefined &&
          (candidate.actorName === context.winnerName ||
            candidate.targetName === context.winnerName));

      if (involvesMe) score += 22;
      if (involvesWinner) score += 16;
      if (candidate.isRivalEvent) score += 15;

      // Slight preference for later-match decisive swings.
      const progressRatio = maxTick > 0 ? candidate.tick / maxTick : 0;
      score += Math.round(progressRatio * 12);

      return {
        candidate,
        score,
        highlight: involvesMe || candidate.isRivalEvent,
      };
    });

    scored.sort(
      (a, b) => b.score - a.score || b.candidate.tick - a.candidate.tick,
    );

    const selected: typeof scored = [];
    for (const entry of scored) {
      if (selected.length >= maxItems) {
        break;
      }
      const duplicate = selected.some(
        (existing) =>
          existing.candidate.category === entry.candidate.category &&
          existing.candidate.actorName === entry.candidate.actorName &&
          Math.abs(existing.candidate.tick - entry.candidate.tick) <=
            DEDUPE_WINDOW_TICKS,
      );
      if (duplicate) {
        continue;
      }
      selected.push(entry);
    }

    selected.sort((a, b) => a.candidate.tick - b.candidate.tick);

    return selected.map(({ candidate, score, highlight }) => ({
      id: candidate.id,
      tick: candidate.tick,
      elapsedSeconds: Math.floor(candidate.tick / TICKS_PER_SECOND),
      category: candidate.category,
      badgeKey: candidate.badgeKey,
      descriptionKey: candidate.descriptionKey,
      params: candidate.params,
      highlight,
      score,
    }));
  }

  private pushCandidate(input: Omit<CandidateTurningPoint, "id">): void {
    const existingIdx = this.candidates.findIndex(
      (c) =>
        c.category === input.category &&
        c.actorName === input.actorName &&
        c.targetName === input.targetName &&
        Math.abs(c.tick - input.tick) <= DEDUPE_WINDOW_TICKS,
    );
    if (existingIdx !== -1) {
      if (input.baseScore > this.candidates[existingIdx].baseScore) {
        this.candidates[existingIdx] = {
          ...input,
          id: this.candidates[existingIdx].id,
        };
      }
      return;
    }

    this.candidates.push({
      ...input,
      id: `tp-${this.nextId++}`,
    });

    // Keep memory bounded during long matches.
    if (this.candidates.length > 120) {
      this.candidates.sort((a, b) => b.baseScore - a.baseScore);
      this.candidates.length = 80;
    }
  }
}
