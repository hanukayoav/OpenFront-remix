import { html, LitElement } from "lit";
import { customElement } from "lit/decorators.js";
import { assetUrl } from "../../core/AssetUrls";
import "./PlayerFeedback";

@customElement("page-footer")
export class Footer extends LitElement {
  createRenderRoot() {
    return this;
  }

  render() {
    return html`
      <footer
        class="[.in-game_&]:hidden relative z-50 grid w-full shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1 border-t border-[var(--fx-border-subtle)] bg-[var(--fx-bg-glass)] px-3 pb-3 pt-1.5 text-[var(--fx-text-muted)] backdrop-blur-xl lg:px-5"
      >
        <player-feedback
          class="col-start-1 row-start-1 justify-self-start"
        ></player-feedback>
        <a
          href="https://github.com/hanukayoav/OpenFront-remix"
          target="_blank"
          rel="noopener noreferrer"
          class="col-start-2 row-start-1 inline-flex min-h-10 items-center justify-center gap-2 rounded px-1.5 font-display text-sm font-semibold tracking-[0.05em] text-[var(--fx-text-primary)] transition-colors hover:text-[var(--fx-accent-sky)] focus-visible:outline-2 focus-visible:outline-[var(--fx-accent-cyan)]"
        >
          <img
            src=${assetUrl("icons/github-mark-white.svg")}
            alt=""
            class="size-5 opacity-90"
            draggable="false"
          />
          FrontierX Source
        </a>

        <!-- The document has a single language selector for translation lookup. -->
        <lang-selector
          class="col-start-3 row-start-1 justify-self-end lg:row-span-2"
        ></lang-selector>

        <div
          class="col-span-3 row-start-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs lg:col-start-2 lg:col-span-1"
        >
          <a
            href="/terms-of-service.html?v=frontierx"
            data-i18n="main.terms_of_service"
            target="_blank"
            rel="noopener noreferrer"
            class="underline-offset-2 transition-colors hover:text-[var(--fx-text-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-[var(--fx-accent-cyan)]"
            >Terms of Service</a
          >
          <a
            href="/privacy-policy.html?v=frontierx"
            data-i18n="main.privacy_policy"
            target="_blank"
            rel="noopener noreferrer"
            class="underline-offset-2 transition-colors hover:text-[var(--fx-text-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-[var(--fx-accent-cyan)]"
            >Privacy Policy</a
          >
          <span
            data-i18n="main.copyright"
            class="text-[var(--fx-text-secondary)]"
            >© FrontierX and Contributors</span
          >
          <a
            href="https://github.com/openfrontio/OpenFrontIO"
            target="_blank"
            rel="noopener noreferrer"
            class="underline underline-offset-2 transition-colors hover:text-[var(--fx-text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--fx-accent-cyan)]"
            >Based on OpenFront (Upstream)</a
          >
        </div>
      </footer>
    `;
  }
}
