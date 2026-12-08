import { LitElement, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import { assetUrl } from "../core/AssetUrls";
import { DISPLAY_APP_VERSION } from "./AppVersion";
import { translateText } from "./Utils";

@customElement("game-starting-modal")
export class GameStartingModal extends LitElement {
  @state()
  isVisible = false;

  createRenderRoot() {
    return this;
  }

  render() {
    const isVisible = this.isVisible;
    return html`
      <div
        class="fixed inset-0 bg-[#040912]/75 backdrop-blur-[6px] z-[9998] transition-all duration-300 ${isVisible
          ? "opacity-100 visible"
          : "opacity-0 invisible pointer-events-none"}"
      ></div>
      <div
        class="fx-panel-elevated fixed top-1/2 left-1/2 backdrop-blur-xl p-7 rounded-2xl z-[9999] text-[var(--fx-text-primary)] w-[92vw] max-w-[460px] text-center transition-all duration-300 -translate-x-1/2 ${isVisible
          ? "opacity-100 visible -translate-y-1/2"
          : "opacity-0 invisible -translate-y-[48%] pointer-events-none"}"
      >
        <!-- Concept A Shield Emblem -->
        <div class="flex justify-center mb-4">
          <div
            class="w-24 h-24 relative drop-shadow-[0_0_20px_rgba(0,200,255,0.45)]"
          >
            <img
              src=${assetUrl("images/FrontierXEmblem.svg")}
              alt="FrontierX Emblem"
              class="w-full h-full object-contain"
            />
          </div>
        </div>

        <!-- Title and Version -->
        <div class="flex items-center justify-center gap-2.5 mb-1">
          <span
            class="font-display text-2xl font-bold tracking-[0.08em] uppercase text-[var(--fx-text-primary)]"
          >
            Frontier<span
              class="text-transparent bg-clip-text bg-gradient-to-r from-[var(--fx-accent-cyan)] to-[var(--fx-accent-primary)] drop-shadow-[0_0_8px_rgba(0,200,255,0.6)]"
              >X</span
            >
          </span>
          <span class="fx-version-pill"> ${DISPLAY_APP_VERSION} </span>
        </div>
        <div
          class="font-mono text-[11px] font-semibold tracking-[0.22em] uppercase text-[var(--fx-signal-gold)] mb-5"
        >
          Tactical Command Shield
        </div>

        <!-- Loading Progress Bar and Status -->
        <div
          class="w-full bg-[var(--fx-bg-canvas)]/80 border border-[var(--fx-border-subtle)] rounded-full h-2 overflow-hidden mb-3 relative"
        >
          <div
            class="bg-gradient-to-r from-[var(--fx-accent-primary)] via-[var(--fx-accent-cyan)] to-[var(--fx-text-primary)] h-full rounded-full w-full animate-pulse shadow-[0_0_12px_rgba(0,200,255,0.8)]"
          ></div>
        </div>
        <div
          class="flex items-center justify-center gap-2 text-sm font-semibold text-[var(--fx-accent-sky)] mb-5"
        >
          <span
            class="w-2 h-2 rounded-full bg-[var(--fx-accent-cyan)] shadow-[0_0_8px_#00c8ff] animate-ping"
          ></span>
          <span>${translateText("game_starting_modal.title")}</span>
        </div>

        <!-- Licensing, open source, and contributor attribution -->
        <div class="border-t border-[var(--fx-border-subtle)] pt-4 mt-2">
          <div
            class="text-[11px] font-medium tracking-wider uppercase text-[var(--fx-text-muted)] mb-1"
          >
            © OpenFront and Contributors
          </div>
          <p class="text-xs text-[var(--fx-text-muted)] mb-2 leading-relaxed">
            FrontierX is an independent game based on OpenFront.
            ${translateText("game_starting_modal.code_license")}
          </p>
          <a
            href="https://github.com/openfrontio/OpenFrontIO/blob/main/CREDITS.md"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-block font-display text-xs font-semibold tracking-[0.08em] uppercase text-[var(--fx-accent-sky)] no-underline transition-colors duration-200 hover:text-[var(--fx-text-primary)]"
          >
            ${translateText("game_starting_modal.credits")}
          </a>
        </div>
      </div>
    `;
  }

  show() {
    this.isVisible = true;
    this.requestUpdate();
  }

  hide() {
    this.isVisible = false;
    this.requestUpdate();
  }
}
