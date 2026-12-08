import { html, LitElement } from "lit";
import { customElement, property } from "lit/decorators.js";
import { assetUrl } from "../../../core/AssetUrls";
import {
  countryObjective,
  objectiveGoalLabels,
} from "../../../core/nations/NationsObjectives";
import {
  airStrikeStats,
  reconPulseStats,
} from "../../../core/nations/NationsScenario";
import { NationRosterEntry } from "../../../core/nations/NationsTypes";
import { translateText } from "../../Utils";

function tierBadgeClass(tier: string): string {
  switch (tier) {
    case "S":
      return "bg-amber-400/20 text-amber-300 border-amber-400/40";
    case "A":
      return "bg-cyan-400/20 text-cyan-300 border-cyan-400/40";
    case "B":
      return "bg-blue-400/20 text-blue-300 border-blue-400/40";
    default:
      return "bg-white/10 text-white/70 border-white/20";
  }
}

@customElement("nations-country-profile")
export class NationsCountryProfile extends LitElement {
  createRenderRoot() {
    return this;
  }

  @property({ attribute: false }) country: NationRosterEntry | null = null;

  private renderRatingBar(
    labelKey: string,
    value: number,
    barColorClass: string,
    extraBadge?: ReturnType<typeof html>,
  ) {
    return html`
      <div class="space-y-1">
        <div class="flex items-center justify-between gap-2 text-xs">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="text-white/80 font-medium truncate"
              >${translateText(labelKey)}</span
            >
            ${extraBadge ?? null}
          </div>
          <span class="font-bold text-white tabular-nums shrink-0"
            >${value}</span
          >
        </div>
        <div class="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
          <div
            class="h-full rounded-full transition-all duration-300 ${barColorClass}"
            style="width: ${Math.max(0, Math.min(100, value))}%;"
          ></div>
        </div>
      </div>
    `;
  }

  render() {
    const c = this.country;
    if (!c) {
      return html`
        <div
          class="p-4 rounded-xl border border-white/10 bg-white/5 text-sm text-white/60 text-center"
        >
          ${translateText("nations.click_map_hint")}
        </div>
      `;
    }

    const fmt = (n: number) => n.toLocaleString("en-US");
    const recon = reconPulseStats(c);
    const strike = airStrikeStats(c.ratings.airForce);
    const objective = countryObjective(c);

    return html`
      <div
        class="rounded-xl border border-white/15 bg-white/[0.04] p-4 space-y-4"
        data-country-profile=${c.id}
      >
        <!-- Country Header -->
        <div class="flex items-start gap-3">
          <img
            src=${assetUrl(`flags/${c.flag}.svg`)}
            alt=${c.name}
            class="w-14 h-9 object-cover rounded-md border border-white/20 shadow-sm shrink-0 bg-black/30"
          />
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2 flex-wrap">
              <h3 class="text-base font-bold text-white leading-tight truncate">
                ${c.name}
              </h3>
              <span
                class="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-white/10 text-white/70"
                >${c.id}</span
              >
            </div>
            <div class="flex items-center gap-2 mt-1.5 flex-wrap">
              <span
                class="text-xs font-bold px-2 py-0.5 rounded-md bg-malibu-blue/25 border border-malibu-blue/40 text-sky-200 tabular-nums"
              >
                ${translateText("nations.overall_rank", { rank: c.rank })}
              </span>
              <span class="text-xs font-semibold text-white/70 tabular-nums">
                ${translateText("nations.overall_score", {
                  score: c.overallScore.toFixed(2),
                })}
              </span>
              ${c.playable
                ? html`<span
                    class="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/30 text-emerald-300"
                  >
                    ${translateText("nations.playable_badge")} ·
                    ${translateText("nations.territory_tiles", {
                      count: fmt(c.tileCount),
                    })}
                  </span>`
                : html`<span
                    class="text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/30 text-amber-300"
                  >
                    ${translateText("nations.ranked_only_badge")}
                  </span>`}
            </div>
          </div>
        </div>

        ${!c.playable
          ? html`
              <div
                class="px-3 py-2.5 rounded-lg bg-amber-500/10 border border-amber-400/30 text-xs text-amber-200 leading-relaxed"
              >
                ${c.unplayableReason ??
                translateText("nations.ranked_only_explanation")}
              </div>
            `
          : null}

        <!-- Starting Resources -->
        <div>
          <div
            class="text-[11px] font-bold uppercase tracking-wider text-white/50 mb-2"
          >
            ${translateText("nations.starting_stats_title")}
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div
              class="rounded-lg bg-black/35 border border-white/10 px-3 py-2"
            >
              <div class="text-[11px] text-white/55">
                ${translateText("nations.starting_troops")}
              </div>
              <div class="text-sm font-bold text-white tabular-nums mt-0.5">
                ${fmt(c.starting.troops)}
              </div>
            </div>
            <div
              class="rounded-lg bg-black/35 border border-white/10 px-3 py-2"
            >
              <div class="text-[11px] text-white/55">
                ${translateText("nations.starting_gold")}
              </div>
              <div class="text-sm font-bold text-amber-300 tabular-nums mt-0.5">
                ${fmt(c.starting.gold)}
              </div>
            </div>
            <div
              class="rounded-lg bg-black/35 border border-white/10 px-3 py-2"
            >
              <div class="text-[11px] text-white/55">
                ${translateText("nations.starting_income")}
              </div>
              <div
                class="text-sm font-bold text-emerald-300 tabular-nums mt-0.5"
              >
                +${fmt(c.starting.income)}/m
              </div>
            </div>
            <div
              class="rounded-lg bg-black/35 border border-white/10 px-3 py-2"
            >
              <div class="text-[11px] text-white/55">
                ${translateText("nations.starting_warships")}
              </div>
              <div class="text-sm font-bold text-sky-300 tabular-nums mt-0.5">
                ${c.starting.warships}
              </div>
            </div>
          </div>
        </div>

        <!-- Six Category Ratings -->
        <div>
          <div
            class="text-[11px] font-bold uppercase tracking-wider text-white/50 mb-2"
          >
            ${translateText("nations.ratings_title")}
          </div>
          <div class="space-y-2">
            ${this.renderRatingBar(
              "nations.category_economy",
              c.ratings.economy,
              "bg-emerald-400",
            )}
            ${this.renderRatingBar(
              "nations.category_ground_force",
              c.ratings.groundForce,
              "bg-orange-400",
            )}
            ${this.renderRatingBar(
              "nations.category_navy",
              c.ratings.navy,
              "bg-sky-400",
            )}
            ${this.renderRatingBar(
              "nations.category_air_force",
              c.ratings.airForce,
              "bg-indigo-400",
            )}
            ${this.renderRatingBar(
              "nations.category_industry",
              c.ratings.industry,
              "bg-amber-400",
            )}
            ${this.renderRatingBar(
              "nations.category_intelligence",
              c.ratings.intelligence,
              "bg-fuchsia-400",
              html`<span
                class="text-[10px] font-bold px-1.5 py-0.2 rounded border shrink-0 ${tierBadgeClass(
                  c.intelligenceTier,
                )}"
                >${translateText("nations.intel_tier", {
                  tier: c.intelligenceTier,
                })}</span
              >`,
            )}
          </div>
        </div>

        ${c.playable
          ? html`
              <div
                class="space-y-2 border-t border-white/10 pt-3 text-xs text-white/75"
              >
                <p>
                  <strong class="text-fuchsia-200">Recon Pulse</strong> ·
                  ${recon.radius} tile radius · ${recon.duration / 10}s active ·
                  ${recon.cooldown / 10}s cooldown
                </p>
                ${c.proposedIntelligenceTrait
                  ? html`<p>
                      <strong class="text-white"
                        >${c.proposedIntelligenceTrait.label}.</strong
                      >
                      ${c.proposedIntelligenceTrait.description}
                    </p>`
                  : null}
                <p>
                  <strong class="text-sky-200">Air Strike</strong> ·
                  ${c.ratings.airForce > 0
                    ? `${strike.range} tile range · ${fmt(strike.cost)} gold · ${strike.cooldown / 10}s cooldown`
                    : "Requires an Air Force rating above 0"}
                </p>
              </div>
              <div
                class="space-y-1 border-t border-white/10 pt-3 text-xs text-white/75"
              >
                <h4 class="font-bold text-white">${objective.name}</h4>
                <ul class="list-disc pl-4">
                  ${objective.goals.map(
                    ({ goal, target }) =>
                      html`<li>
                        ${objectiveGoalLabels[goal]} · ${fmt(target)}
                      </li>`,
                  )}
                </ul>
                <p class="text-amber-200">
                  Milestone reward · ${fmt(objective.reward)} gold
                </p>
              </div>
            `
          : null}
        ${c.representationNote
          ? html`
              <div
                class="text-[11px] text-white/55 border-t border-white/10 pt-2.5 leading-relaxed"
              >
                ${c.representationNote}
              </div>
            `
          : null}
      </div>
    `;
  }
}
