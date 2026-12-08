import { html, LitElement } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { assetUrl } from "../../../core/AssetUrls";
import {
  filterNationsByQuery,
  NationRosterEntry,
  NationsDataset,
  NationsSortKey,
  SortDirection,
  sortNations,
} from "../../../core/nations/NationsTypes";
import { translateText } from "../../Utils";

interface SortColumnDef {
  key: NationsSortKey;
  labelKey: string;
  fullLabelKey: string;
  defaultDir: SortDirection;
}

const SORT_COLUMNS: SortColumnDef[] = [
  {
    key: "overall",
    labelKey: "nations.col_overall",
    fullLabelKey: "nations.col_rank",
    defaultDir: "asc",
  },
  {
    key: "economy",
    labelKey: "nations.col_economy",
    fullLabelKey: "nations.category_economy",
    defaultDir: "desc",
  },
  {
    key: "groundForce",
    labelKey: "nations.col_ground",
    fullLabelKey: "nations.category_ground_force",
    defaultDir: "desc",
  },
  {
    key: "navy",
    labelKey: "nations.col_navy",
    fullLabelKey: "nations.category_navy",
    defaultDir: "desc",
  },
  {
    key: "airForce",
    labelKey: "nations.col_air",
    fullLabelKey: "nations.category_air_force",
    defaultDir: "desc",
  },
  {
    key: "industry",
    labelKey: "nations.col_industry",
    fullLabelKey: "nations.category_industry",
    defaultDir: "desc",
  },
  {
    key: "intelligence",
    labelKey: "nations.col_intelligence",
    fullLabelKey: "nations.category_intelligence",
    defaultDir: "desc",
  },
];

function tierClass(tier: string): string {
  switch (tier) {
    case "S":
      return "text-amber-300";
    case "A":
      return "text-cyan-300";
    case "B":
      return "text-sky-300";
    default:
      return "text-white/55";
  }
}

@customElement("nations-rankings-panel")
export class NationsRankingsPanel extends LitElement {
  createRenderRoot() {
    return this;
  }

  @property({ attribute: false }) nationsData: NationsDataset | null = null;
  @property({ type: String }) selectedCountryId: string = "USA";

  @state() private searchQuery = "";
  @state() private sortBy: NationsSortKey = "overall";
  @state() private sortDir: SortDirection = "asc";

  private toggleSort(key: NationsSortKey): void {
    const col = SORT_COLUMNS.find((c) => c.key === key);
    if (this.sortBy === key) {
      this.sortDir = this.sortDir === "asc" ? "desc" : "asc";
    } else {
      this.sortBy = key;
      this.sortDir = col?.defaultDir ?? "desc";
    }
  }

  private handleSelectRow(entry: NationRosterEntry): void {
    this.dispatchEvent(
      new CustomEvent("ranking-country-selected", {
        detail: { countryId: entry.id },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private renderSortArrow(key: NationsSortKey) {
    if (this.sortBy !== key) return null;
    // For overall rank, asc = #1 first (highest score), desc = #207 first
    return html`<span class="ml-0.5 text-hex-cyan"
      >${this.sortDir === "asc" ? "▲" : "▼"}</span
    >`;
  }

  private renderMobileCard(c: NationRosterEntry) {
    const isSelected = c.id === this.selectedCountryId;
    const ratingChip = (
      key: NationsSortKey,
      labelKey: string,
      val: number,
      suffix = "",
    ) => html`
      <div
        class="rounded-md px-2 py-1 text-center border ${this.sortBy === key
          ? "bg-malibu-blue/25 border-malibu-blue/60 text-white"
          : "bg-black/35 border-white/10 text-white/80"}"
      >
        <div class="text-[10px] uppercase tracking-wider text-white/55">
          ${translateText(labelKey)}
        </div>
        <div class="text-xs font-bold tabular-nums">${val}${suffix}</div>
      </div>
    `;

    return html`
      <button
        type="button"
        data-ranking-row=${c.id}
        class="w-full text-left rounded-xl p-3 border transition-all cursor-pointer ${isSelected
          ? "bg-malibu-blue/20 border-malibu-blue/50"
          : "bg-white/[0.04] border-white/10 hover:bg-white/[0.08]"}"
        @click=${() => this.handleSelectRow(c)}
      >
        <div class="flex items-center gap-2.5">
          <span
            class="text-xs font-bold px-2 py-0.5 rounded-md bg-white/10 text-sky-200 tabular-nums shrink-0"
            >#${c.rank}</span
          >
          <img
            src=${assetUrl(`flags/${c.flag}.svg`)}
            alt=""
            class="w-6 h-4 object-cover rounded-[2px] border border-white/20 shrink-0"
          />
          <span class="font-bold text-sm text-white truncate flex-1"
            >${c.name}</span
          >
          <span class="text-xs font-bold text-hex-cyan tabular-nums shrink-0"
            >${c.overallScore.toFixed(2)}</span
          >
        </div>

        <div class="flex items-center justify-between gap-2 mt-1.5 text-[11px]">
          <span class="font-mono text-white/45">${c.id}</span>
          ${c.playable
            ? html`<span class="text-emerald-300 font-semibold"
                >${translateText("nations.playable_badge")}</span
              >`
            : html`<span class="text-amber-300 font-semibold"
                >${translateText("nations.ranked_only_badge")}</span
              >`}
        </div>

        <div class="grid grid-cols-3 gap-1.5 mt-2.5">
          ${ratingChip("economy", "nations.col_economy", c.ratings.economy)}
          ${ratingChip(
            "groundForce",
            "nations.col_ground",
            c.ratings.groundForce,
          )}
          ${ratingChip("navy", "nations.col_navy", c.ratings.navy)}
          ${ratingChip("airForce", "nations.col_air", c.ratings.airForce)}
          ${ratingChip("industry", "nations.col_industry", c.ratings.industry)}
          ${ratingChip(
            "intelligence",
            "nations.col_intelligence",
            c.ratings.intelligence,
            ` ${c.intelligenceTier}`,
          )}
        </div>
      </button>
    `;
  }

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

    const filtered = filterNationsByQuery(
      this.nationsData.countries,
      this.searchQuery,
    );
    const rows = sortNations(filtered, this.sortBy, this.sortDir);

    return html`
      <div class="flex flex-col h-full">
        <!-- Sticky Rankings Header + Search/Sort Controls -->
        <div
          class="px-4 sm:px-6 pt-4 pb-3 border-b border-white/10 bg-black/25 shrink-0"
        >
          <div class="max-w-6xl mx-auto space-y-3">
            <div
              class="flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <div>
                <h2
                  class="text-sm sm:text-base font-bold text-white tracking-wide"
                  data-testid="nations-rankings-title"
                >
                  ${translateText("nations.edition_label")}
                </h2>
                <p class="text-xs text-white/55">
                  ${translateText("nations.all_entries_count", {
                    playable: this.nationsData.totals.playable,
                    total: this.nationsData.totals.countries,
                  })}
                  · ${translateText("nations.abilities_inactive_note")}
                </p>
              </div>

              <div class="flex items-center gap-2 w-full sm:w-auto">
                <input
                  type="search"
                  data-testid="nations-rankings-search"
                  class="flex-1 sm:w-64 px-3 py-2 rounded-xl bg-black/50 border border-white/15 focus:border-malibu-blue focus:outline-none text-sm text-white placeholder-white/40"
                  placeholder=${translateText("nations.search_placeholder")}
                  .value=${this.searchQuery}
                  @input=${(e: Event) => {
                    this.searchQuery = (e.target as HTMLInputElement).value;
                  }}
                />
                ${this.searchQuery
                  ? html`<button
                      type="button"
                      class="px-2.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs text-white cursor-pointer"
                      @click=${() => {
                        this.searchQuery = "";
                      }}
                    >
                      ✕
                    </button>`
                  : null}
              </div>
            </div>

            <!-- Mobile sort controls -->
            <div class="flex md:hidden items-center gap-2">
              <label
                class="text-[11px] font-bold uppercase tracking-wider text-white/55 shrink-0"
                >${translateText("nations.sort_by")}</label
              >
              <select
                data-testid="nations-rankings-mobile-sort"
                class="flex-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-white/15 text-xs text-white"
                .value=${this.sortBy}
                @change=${(e: Event) => {
                  const key = (e.target as HTMLSelectElement)
                    .value as NationsSortKey;
                  const col = SORT_COLUMNS.find((c) => c.key === key);
                  this.sortBy = key;
                  this.sortDir = col?.defaultDir ?? "desc";
                }}
              >
                ${SORT_COLUMNS.map(
                  (col) => html`
                    <option
                      value=${col.key}
                      ?selected=${this.sortBy === col.key}
                    >
                      ${translateText(col.fullLabelKey)}
                    </option>
                  `,
                )}
              </select>
              <button
                type="button"
                class="px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/15 text-xs font-bold text-white cursor-pointer"
                @click=${() => {
                  this.sortDir = this.sortDir === "asc" ? "desc" : "asc";
                }}
              >
                ${this.sortDir === "asc" ? "▲" : "▼"}
              </button>
            </div>
          </div>
        </div>

        <!-- Scrollable Rankings Body -->
        <div
          class="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-3 sm:px-5 py-4"
        >
          <div class="max-w-6xl mx-auto">
            ${rows.length === 0
              ? html`
                  <div
                    class="py-12 text-center text-sm text-white/50 rounded-xl border border-white/10 bg-white/[0.02]"
                  >
                    ${translateText("nations.no_results")}
                  </div>
                `
              : html`
                  <!-- Desktop Table -->
                  <div
                    class="hidden md:block rounded-xl border border-white/10 overflow-x-auto bg-black/30"
                  >
                    <table
                      class="w-full text-left border-collapse table-fixed"
                      data-testid="nations-rankings-table"
                    >
                      <thead>
                        <tr
                          class="bg-white/[0.06] border-b border-white/10 text-[10px] font-bold uppercase tracking-wider text-white/65"
                        >
                          <th class="py-2.5 px-2 w-12">
                            <button
                              type="button"
                              data-sort-col="overall"
                              class="inline-flex items-center hover:text-white cursor-pointer"
                              @click=${() => this.toggleSort("overall")}
                            >
                              ${translateText(
                                "nations.col_rank",
                              )}${this.renderSortArrow("overall")}
                            </button>
                          </th>
                          <th class="py-2.5 px-2">
                            ${translateText("nations.col_country")}
                          </th>
                          <th class="py-2.5 px-1.5 text-right w-14">
                            <button
                              type="button"
                              class="inline-flex items-center hover:text-white cursor-pointer"
                              @click=${() => this.toggleSort("overall")}
                            >
                              ${translateText("nations.col_overall")}
                            </button>
                          </th>
                          ${SORT_COLUMNS.filter((c) => c.key !== "overall").map(
                            (col) => html`
                              <th
                                class="py-2.5 px-1 text-right ${col.key ===
                                "intelligence"
                                  ? "w-14"
                                  : col.key === "groundForce"
                                    ? "w-12"
                                    : "w-10"}"
                              >
                                <button
                                  type="button"
                                  data-sort-col=${col.key}
                                  class="inline-flex items-center justify-end hover:text-white cursor-pointer ${this
                                    .sortBy === col.key
                                    ? "text-white"
                                    : ""}"
                                  @click=${() => this.toggleSort(col.key)}
                                >
                                  ${translateText(
                                    col.labelKey,
                                  )}${this.renderSortArrow(col.key)}
                                </button>
                              </th>
                            `,
                          )}
                          <th class="py-2.5 px-2 text-right w-24">
                            ${translateText("nations.col_status")}
                          </th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-white/[0.06] text-xs">
                        ${rows.map(
                          (c) => html`
                            <tr
                              data-ranking-row=${c.id}
                              tabindex="0"
                              class="transition-colors cursor-pointer ${c.id ===
                              this.selectedCountryId
                                ? "bg-malibu-blue/20"
                                : "hover:bg-white/[0.06]"}"
                              @click=${() => this.handleSelectRow(c)}
                              @keydown=${(e: KeyboardEvent) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  this.handleSelectRow(c);
                                }
                              }}
                            >
                              <!-- Always shows original overall rank -->
                              <td
                                class="py-2 px-2 font-bold tabular-nums text-sky-200 whitespace-nowrap"
                                data-original-rank=${c.rank}
                              >
                                #${c.rank}
                              </td>
                              <td class="py-2 px-2">
                                <div class="flex items-center gap-2 min-w-0">
                                  <img
                                    src=${assetUrl(`flags/${c.flag}.svg`)}
                                    alt=""
                                    loading="lazy"
                                    class="w-5 h-3.5 object-cover rounded-[2px] border border-white/20 shrink-0"
                                  />
                                  <span
                                    class="font-semibold text-white truncate"
                                    >${c.name}</span
                                  >
                                  <span
                                    class="text-[9px] font-mono text-white/40 shrink-0 hidden lg:inline"
                                    >${c.id}</span
                                  >
                                </div>
                              </td>
                              <td
                                class="py-2 px-1.5 text-right font-bold tabular-nums text-hex-cyan whitespace-nowrap"
                              >
                                ${c.overallScore.toFixed(2)}
                              </td>
                              <td
                                class="py-2 px-1 text-right tabular-nums ${this
                                  .sortBy === "economy"
                                  ? "font-bold text-white bg-malibu-blue/10"
                                  : "text-white/80"}"
                              >
                                ${c.ratings.economy}
                              </td>
                              <td
                                class="py-2 px-1 text-right tabular-nums ${this
                                  .sortBy === "groundForce"
                                  ? "font-bold text-white bg-malibu-blue/10"
                                  : "text-white/80"}"
                              >
                                ${c.ratings.groundForce}
                              </td>
                              <td
                                class="py-2 px-1 text-right tabular-nums ${this
                                  .sortBy === "navy"
                                  ? "font-bold text-white bg-malibu-blue/10"
                                  : "text-white/80"}"
                              >
                                ${c.ratings.navy}
                              </td>
                              <td
                                class="py-2 px-1 text-right tabular-nums ${this
                                  .sortBy === "airForce"
                                  ? "font-bold text-white bg-malibu-blue/10"
                                  : "text-white/80"}"
                              >
                                ${c.ratings.airForce}
                              </td>
                              <td
                                class="py-2 px-1 text-right tabular-nums ${this
                                  .sortBy === "industry"
                                  ? "font-bold text-white bg-malibu-blue/10"
                                  : "text-white/80"}"
                              >
                                ${c.ratings.industry}
                              </td>
                              <td
                                class="py-2 px-1 text-right tabular-nums whitespace-nowrap ${this
                                  .sortBy === "intelligence"
                                  ? "font-bold text-white bg-malibu-blue/10"
                                  : "text-white/80"}"
                              >
                                <span>${c.ratings.intelligence}</span>
                                <span
                                  class="ml-0.5 text-[10px] font-bold ${tierClass(
                                    c.intelligenceTier,
                                  )}"
                                  >${c.intelligenceTier}</span
                                >
                              </td>
                              <td
                                class="py-2 px-2 text-right whitespace-nowrap"
                              >
                                ${c.playable
                                  ? html`<span
                                      class="inline-block text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-emerald-300"
                                      >${translateText(
                                        "nations.playable_badge",
                                      )}</span
                                    >`
                                  : html`<span
                                      class="inline-block text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/30 text-amber-300"
                                      >${translateText(
                                        "nations.ranked_only_badge",
                                      )}</span
                                    >`}
                              </td>
                            </tr>
                          `,
                        )}
                      </tbody>
                    </table>
                  </div>

                  <!-- Mobile Stacked Cards -->
                  <div
                    class="md:hidden space-y-2.5"
                    data-testid="nations-rankings-mobile-list"
                  >
                    ${rows.map((c) => this.renderMobileCard(c))}
                  </div>
                `}
          </div>
        </div>
      </div>
    `;
  }
}
