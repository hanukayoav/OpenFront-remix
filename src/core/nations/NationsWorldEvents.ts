import { PseudoRandom } from "../PseudoRandom";

const events = [
  {
    name: "Global Trade Boom",
    effect: "Nations bonus income increases by 50%.",
    incomePercent: 150,
    duration: 600,
  },
  {
    name: "Supply Crunch",
    effect: "Air Strikes cost 25% more gold.",
    strikeCostPercent: 125,
    duration: 450,
  },
  {
    name: "Rapid Mobilisation",
    effect: "Troop recruitment increases by 25%.",
    troopPercent: 125,
    duration: 450,
  },
  {
    name: "Naval and Air Readiness",
    effect: "New Air Strike and Recon Pulse cooldowns are 25% shorter.",
    cooldownPercent: 75,
    duration: 450,
  },
] as const;

export const WORLD_EVENT_FIRST_TICK = 900;
export const WORLD_EVENT_NOTICE_TICKS = 120;
export const WORLD_EVENT_INTERVAL = 1800;

export interface NationsWorldEventView {
  name: string;
  effect: string;
  startsAt: number;
  endsAt: number;
}

export class NationsWorldEvents {
  private readonly random: PseudoRandom;
  private index: number;
  private startsAt = WORLD_EVENT_FIRST_TICK;

  constructor(seed: number) {
    this.random = new PseudoRandom(seed);
    this.index = this.random.nextInt(0, events.length);
  }

  // Advance before any game execution so every modifier uses the same window.
  advance(elapsed: number): void {
    if (elapsed >= this.startsAt + events[this.index].duration) {
      this.startsAt += WORLD_EVENT_INTERVAL;
      this.index =
        (this.index + this.random.nextInt(1, events.length)) % events.length;
    }
  }

  private active(elapsed: number) {
    const event = events[this.index];
    return elapsed >= this.startsAt && elapsed < this.startsAt + event.duration
      ? event
      : undefined;
  }

  incomePercent(elapsed: number): number {
    const event = this.active(elapsed);
    return event && "incomePercent" in event ? event.incomePercent : 100;
  }

  strikeCostPercent(elapsed: number): number {
    const event = this.active(elapsed);
    return event && "strikeCostPercent" in event
      ? event.strikeCostPercent
      : 100;
  }

  troopPercent(elapsed: number): number {
    const event = this.active(elapsed);
    return event && "troopPercent" in event ? event.troopPercent : 100;
  }

  cooldownPercent(elapsed: number): number {
    const event = this.active(elapsed);
    return event && "cooldownPercent" in event ? event.cooldownPercent : 100;
  }

  view(elapsed: number): NationsWorldEventView | null {
    if (elapsed < this.startsAt - WORLD_EVENT_NOTICE_TICKS) return null;
    const event = events[this.index];
    return {
      name: event.name,
      effect: event.effect,
      startsAt: this.startsAt,
      endsAt: this.startsAt + event.duration,
    };
  }

  hash(): number {
    return this.startsAt * events.length + this.index;
  }
}
