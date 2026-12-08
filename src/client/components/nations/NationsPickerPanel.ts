import { html, LitElement } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { assetUrl } from "../../../core/AssetUrls";
import { Difficulty } from "../../../core/game/Game";
import {
  filterNationsByQuery,
  getNationById,
  NationRosterEntry,
  NationsDataset,
} from "../../../core/nations/NationsTypes";
import { translateText } from "../../Utils";
import "./NationsCountryProfile";
import "./NationsMapCanvas";

const DIFFICULTIES: Difficulty[] = [
  Difficulty.Easy,
  Difficulty.Medium,
  Difficulty.Hard,
  Difficulty.Impossible,
];

@customElement("nations-picker-panel")
export class NationsPickerPanel extends LitElement {
  createRenderRoot() {
    return this;
  }

  @property({ attribute: false }) nationsData: NationsDataset | null = null;
  @property({ attribute: false }) ownershipGrid: Uint8Array | null = null;
  @property({ attribute: false }) terrainBin: Uint8Array | null = null;
  @property({ type: String }) selectedCountryId: string = "USA";
  @property({ type: String }) selectedDifficulty: Difficulty =
    Difficulty.Medium;

  @state() private searchQuery = "";
  @state() private searchOpen = false;

  private get selectedCountry(): NationRosterEntry | null {
    if (!this.nationsData) return null;
    return getNationById(this.nationsData, this.selectedCountryId) ?? null;
  }

  private selectCountry(countryId: string): void {
    this.searchOpen = false;
    this.searchQuery = "";
    this.dispatchEvent(
      new CustomEvent("nation-selected", {
        detail: { countryId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private openRankings = () => {
    this.dispatchEvent(
      new CustomEvent("open-nations-rankings", {
        bubbles: true,
        composed: true,
      }),
    );
  };

  private selectDifficulty(difficulty: Difficulty): void {
    this.dispatchEvent(
      new CustomEvent("nations-difficulty-selected", {
        detail: { difficulty },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private handleStartClick = () => {
    const selected = this.selectedCountry;
    if (!selected || !selected.playable) return;
    this.dispatchEvent(
      new CustomEvent("start-nations-match", {
        detail: { countryId: selected.id },
        bubbles: true,
        composed: true,
      }),
    );
  };

  private handleSearchInput = (e: Event) => {
    const target = e.target as HTMLInputElement;
    this.searchQuery = target.value;
    this.searchOpen = true;
  };

  private blurTimeoutId: number | null = null;

  disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.blurTimeoutId !== null) {
      window.clearTimeout(this.blurTimeoutId);
      this.blurTimeoutId = null;
    }
  }

  private handleSearchKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      this.searchOpen = false;
      return;
    }
    if (e.key === "Enter" && this.nationsData) {
      const matches = filterNationsByQuery(
        this.nationsData.countries,
        this.searchQuery,
      );
      if (matches.length > 0) {
        this.selectCountry(matches[0].id);
      }
    }
  };

  render() {
    if (!this.nationsData) {
      return html`
        <div
          class="flex items-center justify-center py-16 text-sm text-white/60"
        >
          ${translateText("nations.loading")}
        </div>
      `;
    }

    const selected = this.selectedCountry;
    const matches = filterNationsByQuery(
      this.nationsData.countries,
      this.searchQuery,
    );
    const visibleMatches = this.searchQuery.trim()
      ? matches.slice(0, 40)
      : matches.slice(0, 25);

    return html`
      <div class="flex flex-col h-full">
        <div
          class="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-4 sm:px-6 pt-4 pb-6 mx-auto w-full max-w-6xl space-y-4"
        >
          <!-- Scenario Banner + Search + Rankings Trigger -->
          <div
            class="flex flex-col sm:flex-row sm:items-center gap-3 justify-between"
          >
            <div>
              <div class="flex items-center gap-2 flex-wrap">
                <span
                  class="text-xs font-bold uppercase tracking-wider text-hex-cyan"
                >
                  ${translateText("nations.edition_label")}
                </span>
                <span
                  class="text-[11px] font-semibold text-white/55 px-2 py-0.5 rounded-full bg-white/5 border border-white/10"
                >
                  ${translateText("nations.all_entries_count", {
                    playable: this.nationsData.totals.playable,
                    total: this.nationsData.totals.countries,
                  })}
                </span>
              </div>
              <p class="text-xs text-white/55 mt-0.5">
                ${translateText("nations.click_map_hint")}
              </p>
            </div>

            <div class="flex items-center gap-2 w-full sm:w-auto">
              <!-- Country Search Box -->
              <div class="relative flex-1 sm:w-64">
                <input
                  type="search"
                  data-testid="nations-picker-search"
                  class="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 focus:border-malibu-blue focus:outline-none text-sm text-white placeholder-white/40"
                  placeholder=${translateText("nations.search_placeholder")}
                  .value=${this.searchQuery}
                  @input=${this.handleSearchInput}
                  @focus=${() => {
                    if (this.blurTimeoutId !== null) {
                      window.clearTimeout(this.blurTimeoutId);
                      this.blurTimeoutId = null;
                    }
                    this.searchOpen = true;
                  }}
                  @blur=${() => {
                    // Delay slightly so click inside dropdown registers
                    if (this.blurTimeoutId !== null) {
                      window.clearTimeout(this.blurTimeoutId);
                    }
                    this.blurTimeoutId = window.setTimeout(() => {
                      this.blurTimeoutId = null;
                      this.searchOpen = false;
                    }, 160);
                  }}
                  @keydown=${this.handleSearchKeyDown}
                />

                ${this.searchOpen
                  ? html`
                      <div
                        class="absolute left-0 right-0 mt-1.5 max-h-72 overflow-y-auto custom-scrollbar rounded-xl bg-zinc-950/95 border border-white/15 shadow-2xl backdrop-blur-xl z-30 divide-y divide-white/5"
                        data-testid="nations-search-results"
                      >
                        ${visibleMatches.length === 0
                          ? html`<div
                              class="px-3 py-3 text-xs text-white/50 text-center"
                            >
                              ${translateText("nations.no_results")}
                            </div>`
                          : visibleMatches.map(
                              (c) => html`
                                <button
                                  type="button"
                                  class="w-full px-3 py-2 flex items-center gap-2.5 text-left hover:bg-malibu-blue/20 transition-colors cursor-pointer ${c.id ===
                                  this.selectedCountryId
                                    ? "bg-malibu-blue/15"
                                    : ""}"
                                  @mousedown=${(e: MouseEvent) => {
                                    e.preventDefault();
                                    this.selectCountry(c.id);
                                  }}
                                >
                                  <span
                                    class="text-[11px] font-mono text-white/50 w-7 shrink-0 tabular-nums"
                                    >#${c.rank}</span
                                  >
                                  <img
                                    src=${assetUrl(`flags/${c.flag}.svg`)}
                                    alt=""
                                    class="w-5 h-3.5 object-cover rounded-[2px] border border-white/20 shrink-0"
                                  />
                                  <span
                                    class="text-xs font-semibold text-white truncate flex-1"
                                    >${c.name}</span
                                  >
                                  ${!c.playable
                                    ? html`<span
                                        class="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/30 shrink-0"
                                        >${translateText(
                                          "nations.ranked_only_badge",
                                        )}</span
                                      >`
                                    : null}
                                </button>
                              `,
                            )}
                      </div>
                    `
                  : null}
              </div>

              <!-- Open Country Rankings button -->
              <button
                type="button"
                data-testid="nations-open-rankings-btn"
                class="px-3 py-2 rounded-xl bg-white/8 hover:bg-malibu-blue/25 border border-white/15 hover:border-malibu-blue/50 text-xs font-bold uppercase tracking-wider text-white whitespace-nowrap transition-all cursor-pointer shrink-0"
                @click=${this.openRankings}
              >
                ${translateText("nations.open_rankings")}
              </button>
            </div>
          </div>

          <!-- Main Two-Column Map + Country Profile -->
          <div
            class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-4 items-start"
          >
            <div class="space-y-3 min-w-0">
              <nations-map-canvas
                .nationsData=${this.nationsData}
                .ownershipGrid=${this.ownershipGrid}
                .terrainBin=${this.terrainBin}
                .selectedCountryId=${this.selectedCountryId}
              ></nations-map-canvas>

              <!-- AI Difficulty Selector -->
              <div
                class="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <span
                  class="text-xs font-bold uppercase tracking-wider text-white/65"
                >
                  ${translateText("nations.difficulty_label")}
                </span>
                <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  ${DIFFICULTIES.map(
                    (diff) => html`
                      <button
                        type="button"
                        class="px-2 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold uppercase tracking-wider border transition-all cursor-pointer ${this
                          .selectedDifficulty === diff
                          ? "bg-malibu-blue/25 border-malibu-blue/60 text-white shadow-[var(--shadow-malibu-blue)]"
                          : "bg-white/5 border-white/10 text-white/60 hover:bg-white/10 hover:text-white"}"
                        @click=${() => this.selectDifficulty(diff)}
                      >
                        ${translateText(`difficulty.${diff.toLowerCase()}`)}
                      </button>
                    `,
                  )}
                </div>
              </div>
            </div>

            <!-- Selected Country Profile -->
            <nations-country-profile
              .country=${selected}
            ></nations-country-profile>
          </div>
        </div>

        <!-- Sticky Footer CTA -->
        <div
          class="px-4 sm:px-6 py-4 border-t border-white/10 bg-black/30 shrink-0"
        >
          <div class="max-w-6xl mx-auto">
            <button
              type="button"
              data-testid="nations-start-match-btn"
              ?disabled=${!selected || !selected.playable}
              class="w-full py-3 px-6 rounded-xl font-bold text-sm uppercase tracking-wider transition-all flex items-center justify-center gap-2.5 ${selected &&
              selected.playable
                ? "bg-malibu-blue hover:bg-aquarius text-white shadow-[var(--shadow-malibu-blue)] cursor-pointer"
                : "bg-white/10 text-white/40 border border-white/10 cursor-not-allowed"}"
              @click=${this.handleStartClick}
            >
              ${selected && selected.playable
                ? html`
                    <img
                      src=${assetUrl(`flags/${selected.flag}.svg`)}
                      alt=""
                      class="w-6 h-4 object-cover rounded-[2px] border border-white/30"
                    />
                    <span
                      >${translateText("nations.start_match", {
                        country: selected.name,
                      })}</span
                    >
                  `
                : html`<span
                    >${translateText("nations.start_unavailable")}</span
                  >`}
            </button>
          </div>
        </div>
      </div>
    `;
  }
}
