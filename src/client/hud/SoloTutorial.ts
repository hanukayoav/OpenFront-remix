import { html, nothing, render } from "lit";
import { UnitType } from "../../core/game/Game";
import type { PlayerView } from "../view/PlayerView";

const tutorialPreference = "frontierx-solo-tutorial-v1";
const replayEvent = "frontierx-replay-solo-tutorial";
const skipEvent = "frontierx-skip-solo-tutorial";

function saveTutorialPreference(value: "seen" | "replay"): void {
  try {
    localStorage.setItem(tutorialPreference, value);
  } catch {
    // The current match remains usable when the browser blocks storage.
  }
}

function tutorialRequested(): boolean {
  try {
    return localStorage.getItem(tutorialPreference) !== "seen";
  } catch {
    return true;
  }
}

export function tutorialControls(inMatch = false) {
  const set = (value: "seen" | "replay", event: Event) => {
    saveTutorialPreference(value);
    window.dispatchEvent(
      new Event(value === "replay" ? replayEvent : skipEvent),
    );
    const output = (
      event.currentTarget as HTMLButtonElement
    ).parentElement?.querySelector("output");
    if (output) {
      output.value =
        value === "seen"
          ? "Tutorial skipped."
          : inMatch
            ? "Tutorial restarted."
            : "Tutorial will play in your next Solo match.";
    }
  };
  return html`
    <div class="flex flex-wrap items-center gap-x-3 text-sm text-sky-100">
      <button
        type="button"
        class="min-h-10 font-semibold underline underline-offset-2"
        @click=${(event: Event) => set("replay", event)}
      >
        Replay Tutorial
      </button>
      <button
        type="button"
        class="min-h-10 underline underline-offset-2"
        @click=${(event: Event) => set("seen", event)}
      >
        Skip Tutorial
      </button>
      <output class="basis-full text-xs text-white/75" role="status"></output>
    </div>
  `;
}

interface TutorialSnapshot {
  tiles: number;
  ratio: number;
  attacks: readonly string[];
  structures: readonly number[];
  tactics: number;
}

const steps = [
  [
    "Expand your borders",
    "Tap or click land next to your territory and capture a tile.",
  ],
  [
    "Commit troops",
    "Move the Attack Ratio slider, then commit troops to another attack.",
  ],
  [
    "Build a structure",
    "Open the build menu on your land and place a City, Port, Factory, or Defense Post.",
  ],
] as const;

export class SoloTutorial {
  private readonly root = document.createElement("div");
  private step = tutorialRequested() ? 0 : -1;
  private previous: TutorialSnapshot | null = null;
  private ratioChanged = false;

  constructor(
    parent: HTMLElement,
    private readonly nations: boolean,
  ) {
    parent.append(this.root);
    window.addEventListener(replayEvent, this.replay);
    window.addEventListener(skipEvent, this.dismiss);
  }

  update(player: PlayerView, ratio: number, tactics: number): void {
    if (this.step < 0 || this.step >= 4 || !player.isAlive()) return;
    const snapshot: TutorialSnapshot = {
      tiles: player.numTilesOwned(),
      ratio,
      attacks: [
        ...player
          .outgoingAttacks()
          .filter((attack) => attack.troops > 0)
          .map((attack) => attack.id),
        ...player
          .units(UnitType.TransportShip)
          .map((ship) => `boat-${ship.id()}`),
      ],
      structures: player
        .units(
          UnitType.City,
          UnitType.Port,
          UnitType.Factory,
          UnitType.DefensePost,
        )
        .map((unit) => unit.id()),
      tactics,
    };
    const before = this.previous;
    this.previous = snapshot;
    if (!before) {
      saveTutorialPreference("seen");
      this.draw();
      return;
    }

    if (this.step === 1 && snapshot.ratio !== before.ratio)
      this.ratioChanged = true;
    const committed = snapshot.attacks.some(
      (id) => !before.attacks.includes(id),
    );
    const expanded = snapshot.tiles > before.tiles;
    const advance = [
      expanded,
      this.ratioChanged && committed,
      snapshot.structures.some((id) => !before.structures.includes(id)),
      this.nations ? snapshot.tactics > before.tactics : expanded || committed,
    ][this.step];
    if (advance) {
      this.step++;
      this.draw();
    }
  }

  dispose(): void {
    window.removeEventListener(replayEvent, this.replay);
    window.removeEventListener(skipEvent, this.dismiss);
    render(nothing, this.root);
    this.root.remove();
  }

  private replay = () => {
    this.step = 0;
    this.previous = null;
    this.ratioChanged = false;
    saveTutorialPreference("seen");
    this.draw();
  };

  private dismiss = () => {
    this.step = -1;
    this.previous = null;
    saveTutorialPreference("seen");
    this.draw();
  };

  private draw(): void {
    if (this.step < 0) {
      render(nothing, this.root);
      return;
    }
    const finalStep = this.nations
      ? [
          "Use a Nations ability",
          "Select Recon Pulse or Air Strike, then tap or click a target on the map.",
        ]
      : [
          "Push the border",
          "Send another attack into land next to your territory.",
        ];
    const [title, instruction] = [
      ...steps,
      finalStep,
      ["Tutorial complete", ""],
    ][this.step];
    render(
      html`
        <section
          aria-label="Solo tutorial"
          class="pointer-events-auto w-fit max-w-full rounded-lg border border-sky-200/25 bg-slate-950/95 px-2.5 py-2 text-xs text-white shadow-lg"
        >
          <div role="status">
            <p class="font-semibold text-sky-200">
              ${this.step < 4
                ? `Tutorial ${this.step + 1}/4 · ${title}`
                : title}
            </p>
            ${instruction
              ? html`<p class="mt-0.5 text-white/90">${instruction}</p>`
              : nothing}
          </div>
          <div class="mt-0.5 flex items-center gap-3">
            <button
              type="button"
              class="min-h-9 font-semibold underline decoration-white/40 underline-offset-2"
              @click=${this.dismiss}
            >
              ${this.step < 4 ? "Skip Tutorial" : "Done"}
            </button>
            <button
              type="button"
              class="min-h-9 text-sky-200 underline decoration-sky-200/40 underline-offset-2"
              @click=${this.replay}
            >
              Replay Tutorial
            </button>
          </div>
        </section>
      `,
      this.root,
    );
  }
}
