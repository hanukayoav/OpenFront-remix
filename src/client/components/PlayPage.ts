import { LitElement, html } from "lit";
import { customElement } from "lit/decorators.js";
import { assetUrl } from "../../core/AssetUrls";
import { crazyGamesSDK } from "../CrazyGamesSDK";
import "./AvatarCustomizer";
import "./CosmeticBackground";
import "./LobbySettings";
import "./NewsBox";
import "./StreamingNow";

@customElement("play-page")
export class PlayPage extends LitElement {
  createRenderRoot() {
    return this;
  }

  render() {
    return html`
      <div
        id="page-play"
        class="flex flex-col gap-2 w-full px-0 lg:px-4 min-h-0"
      >
        <token-login class="absolute"></token-login>
        <rewards-modal class="absolute"></rewards-modal>

        <!-- Mobile: Fixed top bar -->
        <div
          class="lg:hidden fixed left-0 right-0 top-0 z-40 pt-[env(safe-area-inset-top)] bg-[var(--fx-bg-glass)] backdrop-blur-xl border-b border-[var(--fx-border-subtle)] shadow-[0_6px_22px_rgba(2,6,14,0.45)]"
        >
          <div
            class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center h-14 px-2.5 gap-2"
          >
            <button
              id="hamburger-btn"
              class="col-start-1 justify-self-start h-10 shrink-0 aspect-[4/3] flex text-[var(--fx-text-primary)] hover:text-[var(--fx-accent-cyan)] rounded-md items-center justify-center transition-colors"
              data-i18n-aria-label="main.menu"
              aria-expanded="false"
              aria-controls="sidebar-menu"
              aria-haspopup="dialog"
              data-i18n-title="main.menu"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
                stroke-width="1.5"
                stroke="currentColor"
                class="size-7"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5"
                />
              </svg>
            </button>

            <div
              class="col-start-2 flex items-center justify-center min-w-0 py-1.5"
            >
              <img
                src=${assetUrl("images/FrontierXLogo.svg")}
                alt="FrontierX"
                class="h-9 w-auto max-w-full object-contain drop-shadow-[0_0_10px_rgba(0,200,255,0.2)]"
              />
            </div>

            ${crazyGamesSDK.isOnCrazyGames()
              ? html`
                  <button
                    id="crazygames-account-btn"
                    data-page="page-account"
                    class="nav-menu-item col-start-3 justify-self-end h-10 shrink-0 flex items-center justify-center rounded-full overflow-hidden text-[var(--fx-text-primary)] cursor-pointer"
                    data-i18n-aria-label="main.account"
                    data-i18n-title="main.account"
                  >
                    <img
                      id="crazygames-account-avatar"
                      class="hidden w-8 h-8 rounded-full object-cover"
                      alt=""
                      referrerpolicy="no-referrer"
                    />
                    <svg
                      id="crazygames-account-icon"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                      class="w-7 h-7"
                    >
                      <path d="M20 21a8 8 0 0 0-16 0" />
                      <path d="M12 13a4 4 0 1 0-4-4 4 4 0 0 0 4 4Z" />
                    </svg>
                  </button>
                `
              : html`
                  <div
                    aria-hidden="true"
                    class="col-start-3 justify-self-end h-10 shrink-0 aspect-[4/3]"
                  ></div>
                `}
          </div>
        </div>

        <!-- Top strip: news and identity on the left, Streaming Now on the right. The 2fr/1fr
             split only exists while the panel is live (.streaming-live via has([])),
             otherwise the left column takes the full row. -->
        <div
          class="w-full pb-4 lg:pb-0 flex flex-col gap-3.5 sm:-mx-4 sm:w-[calc(100%+2rem)] lg:mx-0 lg:w-full lg:grid lg:grid-cols-1 lg:has-[.streaming-live]:grid-cols-[2fr_1fr] lg:gap-4 lg:items-stretch"
        >
          <!-- Mobile: spacer for fixed top bar -->
          <div
            class="lg:hidden h-[calc(env(safe-area-inset-top)+56px)] -mb-3.5"
          ></div>

          <section
            aria-labelledby="nations-spotlight-title"
            class="fx-panel-elevated relative isolate overflow-hidden border-y border-[var(--fx-border-strong)] px-4 py-4 sm:px-6 lg:col-span-full lg:rounded-2xl lg:border lg:py-5"
          >
            <div
              aria-hidden="true"
              class="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[var(--fx-accent-cyan)] via-[var(--fx-accent-primary)] to-transparent"
            ></div>
            <div
              aria-hidden="true"
              class="pointer-events-none absolute inset-y-0 right-0 -z-10 w-2/3 bg-cover bg-center opacity-55 [mask-image:linear-gradient(to_right,transparent,black_55%)]"
              style=${`background-image:url('${assetUrl("maps/world/thumbnail.webp")}')`}
            ></div>
            <div
              aria-hidden="true"
              class="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-r from-[#0b1626] via-[#0b1626]/82 to-transparent"
            ></div>
            <div class="max-w-[35rem]">
              <p
                class="inline-flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--fx-signal-gold)]"
              >
                <span
                  aria-hidden="true"
                  class="inline-block size-1.5 rounded-full bg-[var(--fx-signal-gold)]"
                ></span>
                World · December 2026
              </p>
              <h1
                id="nations-spotlight-title"
                class="mt-1.5 font-display text-2xl font-bold uppercase tracking-[0.03em] text-[var(--fx-text-primary)] sm:text-3xl"
              >
                FrontierX Nations
              </h1>
              <p
                class="mt-1.5 text-sm leading-relaxed text-[var(--fx-text-secondary)]"
              >
                Lead one of 174 countries with its own starting borders,
                tactical abilities, and victory objective.
              </p>
              <div class="mt-4 flex flex-wrap gap-2.5">
                <a
                  href="#modal=single-player&tab=nations"
                  class="inline-flex min-h-11 items-center rounded-lg bg-gradient-to-r from-[#0077bd] via-[#0084d1] to-[#1199e6] border border-[var(--fx-accent-cyan)]/50 px-4 font-display text-sm font-bold uppercase tracking-[0.08em] text-white shadow-[var(--fx-shadow-glow-sm)] transition-all hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fx-accent-cyan)]"
                  >Choose a Country</a
                >
                <a
                  href="#modal=single-player&tab=rankings"
                  class="inline-flex min-h-11 items-center rounded-lg border border-[var(--fx-border-strong)] bg-[var(--fx-bg-canvas)]/75 px-4 font-display text-sm font-semibold uppercase tracking-[0.08em] text-[var(--fx-accent-sky)] transition-colors hover:bg-[var(--fx-bg-surface-elevated)] hover:text-[var(--fx-text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fx-accent-cyan)]"
                  >Country Rankings</a
                >
              </div>
            </div>
          </section>

          <!-- Left column: news banner and identity row, stacked cleanly. -->
          <div class="flex flex-col gap-2.5 min-w-0">
            <news-box></news-box>

            <!-- Identity row: username over the currently selected cosmetic background. -->
            <div
              class="fx-panel relative border-y border-[var(--fx-border-subtle)] overflow-visible flex items-center sm:min-h-[62px] sm:flex-1 sm:z-20 sm:border sm:rounded-xl transition-colors focus-within:border-[var(--fx-border-strong)] focus-within:shadow-[var(--fx-shadow-glow-sm)]"
            >
              <!-- Selected skin or pattern fills the panel like the player territory in game. -->
              <cosmetic-background
                class="absolute inset-0 z-0 overflow-hidden sm:rounded-xl pointer-events-none"
              ></cosmetic-background>
              <div
                class="relative z-10 flex h-full w-full min-w-0 items-center bg-[var(--fx-bg-surface)]/80 px-2.5 py-1.5 sm:rounded-xl"
              >
                <username-input
                  class="flex-1 min-w-0 h-10 sm:h-[50px]"
                ></username-input>
              </div>
            </div>

            <avatar-customizer class="w-full"></avatar-customizer>
            <lobby-mutators-panel class="w-full"></lobby-mutators-panel>
          </div>

          <!-- Right column: Streaming Now (desktop only), stretched to the left column's
               full height so the top strip has no dead space. -->
          <streaming-now
            class="hidden lg:flex lg:h-full lg:flex-col w-full min-w-0"
          ></streaming-now>
        </div>

        <game-mode-selector></game-mode-selector>
      </div>
    `;
  }
}
