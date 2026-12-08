import { html, nothing, render } from "lit";
import { TileRef } from "../../core/game/GameMap";
import { objectiveGoalLabels } from "../../core/nations/NationsObjectives";
import type {
  NationsScenarioView,
  NationsTactic,
} from "../../core/nations/NationsScenario";
import type {
  NationsObjectiveIntent,
  NationsTacticIntent,
} from "../../core/Schemas";
import { UIState } from "../UIState";

const button =
  "min-h-10 rounded-md border border-sky-200/30 bg-sky-950 px-2.5 font-semibold text-sky-100 hover:bg-sky-900 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60 disabled:hover:bg-sky-950";
const format = (value: number) => value.toLocaleString("en-US");
const seconds = (ticks: number) => `${Math.max(0, Math.ceil(ticks / 10))}s`;
const failures = {
  invalid_target: "Choose a valid enemy land tile for an Air Strike.",
  out_of_range: "Target is outside Air Strike range from your territory.",
  insufficient_gold: "You need more gold for an Air Strike.",
  unavailable: "This country's air force cannot launch an Air Strike.",
  cooldown: "That ability is still recharging.",
};

export class NationsHud {
  private readonly root = document.createElement("div");
  private state: NationsScenarioView | undefined;
  private targeting: NationsTactic | null = null;
  private frame = 0;

  constructor(
    parent: HTMLElement,
    private readonly ui: UIState,
    private readonly send: (
      intent: NationsTacticIntent | NationsObjectiveIntent,
    ) => void,
    private readonly tileToScreen: (
      tile: TileRef,
      offsetX?: number,
    ) => { x: number; y: number },
  ) {
    this.root.className = "min-w-0";
    parent.append(this.root);
  }

  update(state: NationsScenarioView): void {
    this.state = state;
    if (!state.alive) this.setTargeting(null);
    else this.draw();
  }

  target(tile: TileRef): boolean {
    if (!this.targeting) return false;
    this.send({ type: "nations_tactic", tactic: this.targeting, tile });
    this.setTargeting(null);
    return true;
  }

  dispose(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.ui.nationsTargeting = false;
    render(nothing, this.root);
    this.root.remove();
  }

  private setTargeting(tactic: NationsTactic | null): void {
    this.targeting = tactic;
    this.ui.nationsTargeting = tactic !== null;
    if (tactic) {
      this.ui.ghostStructure = null;
      this.ui.upgradeMultiplier = 1;
    }
    this.draw();
  }

  private draw(): void {
    const state = this.state;
    if (!state?.alive) {
      render(nothing, this.root);
      return;
    }
    const { elapsed, recon, strike, notice, breach, objective, event } = state;
    const eventPending = event !== null && elapsed < event.startsAt;
    render(
      html`
        <section
          aria-label="Nations tactics and objective"
          class="pointer-events-auto w-fit max-w-full space-y-1.5 rounded-lg border border-sky-200/20 bg-slate-950/95 p-2 text-xs text-white shadow-lg"
        >
          <div class="px-1 font-semibold text-fuchsia-200">
            Intelligence ${state.tier}${state.trait ? ` · ${state.trait}` : ""}
          </div>
          <div class="flex flex-wrap gap-1.5">
            <button
              type="button"
              aria-label="Recon Pulse"
              aria-pressed=${this.targeting === "recon_pulse"}
              class=${button}
              ?disabled=${elapsed < state.reconReady}
              @click=${() => this.setTargeting("recon_pulse")}
            >
              Recon
              Pulse${elapsed < state.reconReady
                ? ` · ${seconds(state.reconReady - elapsed)}`
                : ""}
            </button>
            ${strike
              ? html`<button
                  type="button"
                  aria-label="Air Strike"
                  aria-pressed=${this.targeting === "air_strike"}
                  class=${button}
                  ?disabled=${elapsed < strike.ready}
                  @click=${() => this.setTargeting("air_strike")}
                >
                  Air Strike ·
                  ${elapsed < strike.ready
                    ? seconds(strike.ready - elapsed)
                    : `${format(strike.cost)} gold`}
                </button>`
              : nothing}
          </div>
          ${this.targeting
            ? html`
                <div
                  class="flex items-center justify-between gap-2 text-sky-100"
                  role="status"
                >
                  <span
                    >${this.targeting === "recon_pulse"
                      ? `Choose a map location to scan within ${state.reconRadius} tiles.`
                      : `Choose enemy land within ${strike?.range} tiles of your territory.`}</span
                  >
                  <button
                    type="button"
                    class="min-h-9 shrink-0 underline"
                    @click=${() => this.setTargeting(null)}
                  >
                    Cancel
                  </button>
                </div>
              `
            : nothing}
          <details class="border-t border-white/15">
            <summary class="cursor-pointer py-2 font-semibold text-sky-100">
              Objective · ${objective.name}${objective.completed ? " ✓" : ""}
            </summary>
            <ul class="space-y-1 pb-1 tabular-nums">
              ${objective.progress.map(
                ({ goal, target, value }) => html`
                  <li class="flex justify-between gap-3">
                    <span>${objectiveGoalLabels[goal]}</span
                    ><span>${format(value)} / ${format(target)}</span>
                  </li>
                `,
              )}
            </ul>
          </details>
          ${objective.completed && !objective.continued
            ? html`
                <div
                  class="border-t border-emerald-300/40 pt-2 text-emerald-100"
                >
                  <p role="status" class="font-semibold">
                    Objective complete · +${format(objective.reward)} gold
                  </p>
                  <div class="mt-1 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      class=${button}
                      @click=${() =>
                        this.send({ type: "nations_objective", claim: true })}
                    >
                      Claim Scenario Victory
                    </button>
                    <button
                      type="button"
                      class=${button}
                      @click=${() =>
                        this.send({ type: "nations_objective", claim: false })}
                    >
                      Continue conquest
                    </button>
                  </div>
                </div>
              `
            : nothing}
          ${event
            ? html`
                <div
                  class="border-t border-amber-300/40 pt-1.5 text-amber-100"
                  data-world-event
                >
                  <p class="font-semibold">
                    <span role="status"
                      >${eventPending ? "Upcoming · " : ""}${event.name}</span
                    >
                    ·
                    ${seconds(
                      (eventPending ? event.startsAt : event.endsAt) - elapsed,
                    )}
                  </p>
                  <p>${event.effect}</p>
                </div>
              `
            : nothing}
          ${recon
            ? html`
                <details
                  open
                  class="border-t border-fuchsia-300/40 pt-1.5 text-fuchsia-100"
                >
                  <summary class="cursor-pointer font-semibold">
                    Recon report · ${seconds(recon.until - elapsed)}
                  </summary>
                  <ul
                    class="mt-1 max-h-24 space-y-1 overflow-y-auto pr-1 tabular-nums"
                  >
                    ${recon.targets.length
                      ? recon.targets.map(
                          (target) =>
                            html`<li>
                              <strong>${target.name}</strong> ·
                              ${format(target.troops)} troops ·
                              ~${format(target.estimatedGold)} gold
                            </li>`,
                        )
                      : html`<li>No enemy forces within the scan.</li>`}
                  </ul>
                </details>
              `
            : nothing}
          ${breach
            ? html`
                <p
                  role="status"
                  class="border-t border-orange-300/40 pt-1.5 text-orange-100"
                >
                  ${breach.naval
                    ? "Naval landing"
                    : "Border breach"}${breach.attacker
                    ? ` · ${breach.attacker}`
                    : ""}${breach.direction
                    ? ` · ${breach.direction} of capital`
                    : ""}${breach.tile !== undefined
                    ? " · Exact tile marked"
                    : ""}
                </p>
              `
            : nothing}
          ${notice
            ? html`
                <p
                  role="status"
                  class="border-t border-orange-300/40 pt-1.5 text-orange-100"
                >
                  ${notice.kind === "rejected"
                    ? failures[notice.reason]
                    : `${notice.interception ? `Air Strike partially intercepted (${notice.interception}%)` : "Air Strike landed"} · ${format(notice.damage)} enemy troops lost`}
                </p>
              `
            : nothing}
        </section>
        ${recon
          ? this.marker(
              recon.center,
              "border-fuchsia-300/60 bg-fuchsia-300/5",
              state.reconRadius,
            )
          : nothing}
        ${breach?.tile !== undefined
          ? this.marker(
              breach.tile,
              "size-5 border-orange-300 bg-orange-500/35",
            )
          : nothing}
        ${notice?.kind === "strike"
          ? this.marker(notice.tile, "size-8 border-sky-200 bg-sky-400/45")
          : nothing}
      `,
      this.root,
    );
    if (
      this.frame === 0 &&
      (recon || breach?.tile !== undefined || notice?.kind === "strike")
    ) {
      this.frame = requestAnimationFrame(this.positionMarkers);
    }
  }

  private marker(tile: TileRef, classes: string, radius = 0) {
    return html`<div
      aria-hidden="true"
      data-map-marker=${tile}
      data-radius=${radius}
      class=${`pointer-events-none fixed top-0 left-0 z-30 rounded-full border-2 ${classes}`}
      style="visibility:hidden"
    ></div>`;
  }

  private positionMarkers = () => {
    this.frame = 0;
    const markers =
      this.root.querySelectorAll<HTMLElement>("[data-map-marker]");
    for (const marker of markers) {
      const tile = Number(marker.dataset.mapMarker);
      const radius = Number(marker.dataset.radius);
      const { x, y } = this.tileToScreen(tile);
      if (radius) {
        const diameter = 2 * Math.abs(this.tileToScreen(tile, radius).x - x);
        marker.style.width = `${diameter}px`;
        marker.style.height = `${diameter}px`;
      }
      marker.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      marker.style.visibility = "visible";
    }
    if (markers.length)
      this.frame = requestAnimationFrame(this.positionMarkers);
  };
}
