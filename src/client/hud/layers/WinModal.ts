import { html, LitElement, nothing, TemplateResult } from "lit";
import { customElement, state } from "lit/decorators.js";
import {
  getGamesPlayed,
  getMapName,
  isInIframe,
  showToast,
  translateText,
  TUTORIAL_VIDEO_URL,
} from "../../../client/Utils";
import { EventBus } from "../../../core/EventBus";
import { RankedType } from "../../../core/game/Game";
import { GameUpdateType } from "../../../core/game/GameUpdates";
import {
  formatMatchTimestamp,
  type TurningPointCategory,
  type TurningPointItem,
} from "../../../core/game/TurningPointsTracker";
import { type AllPlayersStats } from "../../../core/Schemas";
import { getUserMe } from "../../Api";
import "../../components/CosmeticCard";
import { cosmeticSelectionLabel } from "../../components/CosmeticPresentation";
import "../../components/PlayerFeedback";
import "../../components/PurchaseButton";
import { Controller } from "../../Controller";
import {
  fetchCosmetics,
  purchaseCosmetic,
  resolveCosmetics,
} from "../../Cosmetics";
import { crazyGamesSDK } from "../../CrazyGamesSDK";
import { SendWinnerEvent } from "../../Transport";
import {
  buildMatchRecapText,
  copyTextWithFallback,
} from "../../utilities/ShareUtils";
import { GameView } from "../../view";

@customElement("win-modal")
export class WinModal extends LitElement implements Controller {
  public game: GameView;
  public eventBus: EventBus;

  private hasShownDeathModal = false;

  @state()
  isVisible = false;

  @state()
  showButtons = false;

  @state()
  private isWin = false;

  @state()
  private isRankedGame = false;

  @state()
  private patternContent: TemplateResult | null = null;

  @state()
  private turningPoints: TurningPointItem[] = [];

  @state()
  private rivalryRecap: ReturnType<GameView["matchRivalryRecap"]> = [];

  @state()
  private recapCopied = false;

  @state()
  private recapFallbackText: string | null = null;

  private recapCopiedTimeout: ReturnType<typeof setTimeout> | null = null;
  private lastAllPlayersStats: AllPlayersStats | null = null;

  private _title: string;

  // Override to prevent shadow DOM creation
  createRenderRoot() {
    return this;
  }

  constructor() {
    super();
  }

  render() {
    return html`
      <div
        class="${this.isVisible
          ? "fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-gray-800/70 p-4 md:p-6 shrink-0 rounded-lg z-[10010] shadow-2xl backdrop-blur-xs text-white w-[min(90vw,700px)] max-w-[90%] max-h-[90dvh] overflow-hidden flex flex-col"
          : "hidden"}"
      >
        <h2 class="m-0 mb-4 text-[26px] text-center text-white shrink-0">
          ${this._title || ""}
        </h2>
        ${this.isVisible
          ? html`<player-feedback class="mb-2 self-center"></player-feedback>`
          : nothing}
        <div class="min-h-0 flex-1 overflow-y-auto pr-0.5">
          ${this.renderShareRecapControls()} ${this.innerHtml()}
        </div>
        <div
          class="${this.showButtons
            ? "mt-4 flex justify-between gap-2.5 shrink-0"
            : "hidden"}"
        >
          <o-button
            variant="primary"
            width="block"
            class="flex-1"
            translationKey="win_modal.exit"
            @click=${this._handleExit}
          ></o-button>
          ${this.isRankedGame
            ? html`
                <o-button
                  variant="primary"
                  width="block"
                  class="flex-1"
                  translationKey="win_modal.requeue"
                  @click=${this._handleRequeue}
                ></o-button>
              `
            : null}
          <o-button
            variant="primary"
            width="block"
            class="flex-1"
            .title=${this.game?.myPlayer()?.isAlive()
              ? translateText("win_modal.keep")
              : translateText("win_modal.spectate")}
            @click=${this.hide}
          ></o-button>
        </div>
      </div>
    `;
  }

  private renderShareRecapControls(): TemplateResult | typeof nothing {
    if (!this.isVisible || !this.game) {
      return nothing;
    }
    return html`
      <div class="mb-3 flex flex-col gap-2">
        <div class="flex justify-end">
          <button
            type="button"
            data-share-match-recap
            @click=${this._handleShareRecap}
            class="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${this
              .recapCopied
              ? "border-emerald-400/50 bg-emerald-500/25 text-emerald-100"
              : "border-white/20 bg-white/10 text-white hover:bg-white/20"}"
          >
            ${this.recapCopied
              ? translateText("share.recap_copied_button")
              : translateText("share.share_match_recap")}
          </button>
        </div>
        ${this.recapFallbackText !== null
          ? html`
              <div
                data-recap-fallback
                class="rounded-md border border-amber-400/40 bg-black/50 p-2.5 text-left space-y-1.5"
              >
                <p class="text-xs text-amber-200 m-0">
                  ${translateText("share.manual_copy_hint")}
                </p>
                <textarea
                  readonly
                  rows="5"
                  .value=${this.recapFallbackText}
                  @focus=${(e: Event) =>
                    (e.target as HTMLTextAreaElement).select()}
                  @click=${(e: Event) =>
                    (e.target as HTMLTextAreaElement).select()}
                  class="w-full rounded bg-black/60 border border-white/15 p-2 text-xs font-mono text-slate-100 resize-none select-all"
                ></textarea>
              </div>
            `
          : nothing}
      </div>
    `;
  }

  private _handleShareRecap = async (): Promise<void> => {
    if (!this.game) return;
    const myPlayer = this.game.myPlayer();
    const myClientID = myPlayer?.clientID() ?? null;
    const myStats =
      myClientID && this.lastAllPlayersStats
        ? this.lastAllPlayersStats[myClientID]
        : undefined;
    const totalLand = this.game.numLandTiles();
    const territoryPercent =
      myPlayer && totalLand > 0
        ? (myPlayer.numTilesOwned() / totalLand) * 100
        : null;
    const eliminations = myStats?.kills ? myStats.kills.length : null;
    const betrayals = myPlayer ? myPlayer.betrayals() : null;
    const gameConfig = this.game.config().gameConfig();
    const recapText = buildMatchRecapText({
      outcomeLine: this._title || translateText("win_modal.died"),
      mapName: getMapName(gameConfig.gameMap),
      gameModeLabel: gameConfig.gameMode,
      durationSeconds: Math.floor(this.game.ticks() / 10),
      territoryPercent,
      eliminations,
      betrayals,
      turningPoints: this.turningPoints,
      rivalryRecap: this.rivalryRecap,
      translate: translateText,
    });

    const result = await copyTextWithFallback(recapText);
    if (result.ok) {
      this.recapFallbackText = null;
      this.recapCopied = true;
      if (this.recapCopiedTimeout !== null) {
        clearTimeout(this.recapCopiedTimeout);
      }
      this.recapCopiedTimeout = setTimeout(() => {
        this.recapCopiedTimeout = null;
        this.recapCopied = false;
        this.requestUpdate();
      }, 2500);
      showToast(translateText("share.recap_copied_toast"), "green");
      this.requestUpdate();
    } else {
      this.recapCopied = false;
      this.recapFallbackText = recapText;
      showToast(translateText("share.clipboard_blocked"), "red");
      this.requestUpdate();
    }
  };

  innerHtml() {
    const turningPointsHtml = this.renderTurningPoints();
    const rivalryRecapHtml = this.renderRivalryRecap();
    const secondaryHtml =
      !isInIframe() && !this.isWin && getGamesPlayed() < 3
        ? this.renderYoutubeTutorial()
        : this.patternContent
          ? this.renderPatternButton()
          : nothing;

    if (!turningPointsHtml && !rivalryRecapHtml) {
      return secondaryHtml;
    }

    return html` ${turningPointsHtml} ${rivalryRecapHtml} ${secondaryHtml} `;
  }

  private badgeClassesForCategory(category: TurningPointCategory): string {
    switch (category) {
      case "revenge":
        return "bg-emerald-500/25 text-emerald-200 border border-emerald-400/40";
      case "betrayal":
        return "bg-rose-500/25 text-rose-200 border border-rose-400/40";
      case "nuke_strike":
        return "bg-orange-500/25 text-orange-200 border border-orange-400/40";
      case "troop_collapse":
        return "bg-amber-500/25 text-amber-200 border border-amber-400/40";
      case "territory_swing":
        return "bg-sky-500/25 text-sky-200 border border-sky-400/40";
      case "lead_change":
        return "bg-indigo-500/25 text-indigo-200 border border-indigo-400/40";
      case "elimination":
      default:
        return "bg-slate-500/30 text-slate-200 border border-slate-400/40";
    }
  }

  private renderTurningPoints(): TemplateResult | typeof nothing {
    if (this.turningPoints.length === 0) {
      return nothing;
    }
    return html`
      <div
        data-turning-points
        class="mb-4 rounded-md bg-black/35 border border-white/10 p-3 text-left"
      >
        <div class="flex items-center justify-between mb-2">
          <h3 class="text-base font-semibold tracking-wide text-white m-0">
            ${translateText("turning_points.heading")}
          </h3>
          <span class="text-xs text-slate-300">
            ${translateText("turning_points.subtitle")}
          </span>
        </div>
        <ol class="space-y-2 m-0 p-0 list-none">
          ${this.turningPoints.map(
            (item) => html`
              <li
                class="flex items-start gap-2.5 rounded px-2 py-1.5 ${item.highlight
                  ? "bg-white/10 border border-white/15"
                  : "bg-black/20"}"
              >
                <span
                  class="font-mono text-xs text-slate-300 tabular-nums shrink-0 pt-0.5"
                >
                  ${formatMatchTimestamp(item.elapsedSeconds)}
                </span>
                <div class="min-w-0 flex-1">
                  <span
                    class="inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide mr-1.5 align-middle ${this.badgeClassesForCategory(
                      item.category,
                    )}"
                  >
                    ${translateText(item.badgeKey)}
                  </span>
                  <span class="text-xs md:text-sm text-slate-100 align-middle">
                    ${translateText(item.descriptionKey, item.params)}
                  </span>
                </div>
              </li>
            `,
          )}
        </ol>
      </div>
    `;
  }

  private renderRivalryRecap(): TemplateResult | typeof nothing {
    if (this.rivalryRecap.length === 0) {
      return nothing;
    }
    return html`
      <div
        data-rivalry-recap
        class="mb-4 rounded-md bg-black/35 border border-red-400/25 p-3 text-left"
      >
        <h3
          class="text-sm font-semibold uppercase tracking-wide text-red-200 mb-2"
        >
          ${translateText("rivalries.recap.heading")}
        </h3>
        <div class="space-y-1.5">
          ${this.rivalryRecap.map((entry) => {
            const newMe =
              entry.eliminationsByMeBefore +
              (entry.eliminatedThemThisMatch ? 1 : 0);
            const newThem =
              entry.eliminationsByThemBefore +
              (entry.eliminatedByThemThisMatch ? 1 : 0);
            const statusKey = entry.revengeThisMatch
              ? "rivalries.recap.revenge"
              : entry.eliminatedThemThisMatch
                ? "rivalries.recap.eliminated_them"
                : entry.eliminatedByThemThisMatch
                  ? "rivalries.recap.eliminated_by_them"
                  : "rivalries.recap.betrayal";
            return html`
              <div
                class="flex items-center justify-between gap-2 text-xs md:text-sm text-slate-100 bg-black/25 rounded px-2 py-1"
              >
                <span class="truncate">
                  ${translateText(statusKey, { name: entry.opponentName })}
                </span>
                <span
                  class="font-mono text-xs text-slate-300 tabular-nums shrink-0"
                >
                  ${translateText("rivalries.recap.score", {
                    you: newMe,
                    them: newThem,
                  })}
                </span>
              </div>
            `;
          })}
        </div>
      </div>
    `;
  }

  renderYoutubeTutorial() {
    return html`
      <div class="text-center mb-6 bg-black/30 p-2.5 rounded-sm">
        <h3 class="text-xl font-semibold text-white mb-3">
          ${translateText("win_modal.youtube_tutorial")}
        </h3>
        <!-- 56.25% = 9:16 -->
        <div class="relative w-full pb-[56.25%]">
          <iframe
            class="absolute top-0 left-0 w-full h-full rounded-sm"
            src="${this.isVisible ? TUTORIAL_VIDEO_URL : ""}"
            title="YouTube video player"
            frameborder="0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowfullscreen
          ></iframe>
        </div>
      </div>
    `;
  }

  renderPatternButton() {
    return html`
      <div class="text-center mb-6 bg-black/30 p-2.5 rounded-sm">
        <h3 class="text-xl font-semibold text-white mb-3">
          ${translateText("store.patterns")}
        </h3>
        <div
          class="mx-auto w-full overflow-x-auto overflow-y-visible rounded-sm"
        >
          <div class="flex min-w-max items-start justify-start gap-4 px-1 py-1">
            ${this.patternContent}
          </div>
        </div>
      </div>
    `;
  }

  async loadPatternContent() {
    const me = await getUserMe();
    const cosmetics = await fetchCosmetics();

    const purchasable = resolveCosmetics(cosmetics, me, null).filter(
      (r) => r.type === "pattern" && r.relationship === "purchasable",
    );

    if (purchasable.length === 0) {
      this.patternContent = null;
      return;
    }

    // Shuffle the array and take patterns. Will always be 3 wide to allow scrolling
    const shuffled = [...purchasable].sort(() => Math.random() - 0.5);
    const selected = shuffled.slice(0, Math.min(3, shuffled.length));

    this.patternContent = html`
      <div class="flex gap-4 flex-nowrap justify-start items-start">
        ${selected.map(
          (resolved) => html`
            <div data-win-cosmetic-promo class="flex w-40 flex-col gap-2">
              <cosmetic-card
                .resolved=${resolved}
                .interactive=${false}
              ></cosmetic-card>
              <purchase-button
                .product=${resolved.cosmetic?.product ?? null}
                .priceHard=${resolved.cosmetic?.priceHard ?? null}
                .priceSoft=${resolved.cosmetic?.priceSoft ?? null}
                .rarity=${resolved.cosmetic?.rarity ?? "common"}
                .itemName=${cosmeticSelectionLabel(resolved)}
                .onPurchaseDollar=${() => purchaseCosmetic(resolved, "dollar")}
                .onPurchaseHard=${() => purchaseCosmetic(resolved, "hard")}
                .onPurchaseSoft=${() => purchaseCosmetic(resolved, "soft")}
              ></purchase-button>
            </div>
          `,
        )}
      </div>
    `;
  }

  private showButtonsTimeout: ReturnType<typeof setTimeout> | null = null;

  async show() {
    crazyGamesSDK.gameplayStop();
    // Check if this is a ranked game
    this.isRankedGame =
      this.game.config().gameConfig().rankedType !== undefined;
    this.isVisible = true;
    this.requestUpdate();
    if (this.showButtonsTimeout !== null) {
      clearTimeout(this.showButtonsTimeout);
    }
    this.showButtonsTimeout = setTimeout(() => {
      this.showButtonsTimeout = null;
      this.showButtons = true;
      this.requestUpdate();
    }, 3000);
    await this.loadPatternContent();
  }

  hide() {
    if (this.showButtonsTimeout !== null) {
      clearTimeout(this.showButtonsTimeout);
      this.showButtonsTimeout = null;
    }
    if (this.recapCopiedTimeout !== null) {
      clearTimeout(this.recapCopiedTimeout);
      this.recapCopiedTimeout = null;
    }
    this.isVisible = false;
    this.showButtons = false;
    this.recapCopied = false;
    this.recapFallbackText = null;
    this.requestUpdate();
  }

  destroy() {
    this.hide();
    this.hasShownDeathModal = false;
    this.turningPoints = [];
    this.rivalryRecap = [];
    this.lastAllPlayersStats = null;
    this.game = undefined as unknown as GameView;
    this.eventBus = undefined as unknown as EventBus;
  }

  private _handleExit() {
    this.hide();
    window.location.href = "/";
  }

  private _handleRequeue() {
    this.hide();
    // Requeue for the same mode; Main owns the mechanism (currently a
    // reload with the requeue param, which reopens the queue after the
    // page teardown).
    document.dispatchEvent(
      new CustomEvent("matchmaking-requeue", {
        detail: {
          mode:
            this.game.config().gameConfig().rankedType === RankedType.TwoVTwo
              ? ("2v2" as const)
              : ("1v1" as const),
        },
      }),
    );
  }

  init() {}

  private captureMatchSummary(context?: {
    winnerClientID?: string | null;
    winnerName?: string | null;
  }): void {
    if (!this.game) return;
    this.turningPoints =
      typeof this.game.turningPointsSummary === "function"
        ? this.game.turningPointsSummary({
            winnerClientID: context?.winnerClientID ?? null,
            winnerName: context?.winnerName ?? null,
            maxItems: 4,
          })
        : [];
    this.rivalryRecap =
      typeof this.game.matchRivalryRecap === "function"
        ? this.game.matchRivalryRecap()
        : [];
  }

  tick() {
    const myPlayer = this.game.myPlayer();
    if (
      !this.hasShownDeathModal &&
      myPlayer &&
      !myPlayer.isAlive() &&
      !this.game.inSpawnPhase() &&
      myPlayer.hasSpawned()
    ) {
      this.hasShownDeathModal = true;
      this._title = translateText("win_modal.died");
      this.captureMatchSummary();
      this.show();
    }
    const updates = this.game.updatesSinceLastTick();
    const winUpdates = updates !== null ? updates[GameUpdateType.Win] : [];
    winUpdates.forEach((wu) => {
      this.lastAllPlayersStats = wu.allPlayersStats;
      if (wu.winner === undefined) {
        // Match cancelled (e.g. a ranked 2v2 that didn't fill or fully
        // spawn): the game ends with no winner. Still vote the result to the
        // server so the record is archived winnerless (never ranked).
        this.eventBus.emit(
          new SendWinnerEvent(undefined, wu.allPlayersStats, wu.headToHead),
        );
        this._title = translateText("win_modal.match_cancelled");
        this.isWin = false;
        this.captureMatchSummary();
        history.replaceState(null, "", `${window.location.pathname}?replay`);
        this.show();
      } else if (wu.winner[0] === "team") {
        this.eventBus.emit(
          new SendWinnerEvent(wu.winner, wu.allPlayersStats, wu.headToHead),
        );
        if (wu.winner[1] === this.game.myPlayer()?.team()) {
          this._title = translateText("win_modal.your_team");
          this.isWin = true;
          crazyGamesSDK.happytime();
        } else {
          this._title = translateText("win_modal.other_team", {
            team: wu.winner[1],
          });
          this.isWin = false;
        }
        this.captureMatchSummary();
        history.replaceState(null, "", `${window.location.pathname}?replay`);
        this.show();
      } else if (wu.winner[0] === "nation") {
        this.eventBus.emit(
          new SendWinnerEvent(wu.winner, wu.allPlayersStats, wu.headToHead),
        );
        this._title = translateText("win_modal.nation_won", {
          nation: wu.winner[1],
        });
        this.isWin = false;
        this.captureMatchSummary({ winnerName: wu.winner[1] });
        this.show();
      } else {
        const winner = this.game.playerByClientID(wu.winner[1]);
        if (!winner?.isPlayer()) return;
        const winnerClient = winner.clientID();
        if (winnerClient !== null) {
          this.eventBus.emit(
            new SendWinnerEvent(
              ["player", winnerClient],
              wu.allPlayersStats,
              wu.headToHead,
            ),
          );
        }
        if (
          winnerClient !== null &&
          winnerClient === this.game.myPlayer()?.clientID()
        ) {
          this._title = translateText("win_modal.you_won");
          this.isWin = true;
          crazyGamesSDK.happytime();
        } else {
          this._title = translateText("win_modal.other_won", {
            player: winner.displayName(),
          });
          this.isWin = false;
        }
        this.captureMatchSummary({
          winnerClientID: winnerClient,
          winnerName:
            typeof winner.displayName === "function"
              ? winner.displayName()
              : null,
        });
        history.replaceState(null, "", `${window.location.pathname}?replay`);
        this.show();
      }
    });
  }
}
