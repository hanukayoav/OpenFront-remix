import { html, LitElement, TemplateResult } from "lit";
import { customElement } from "lit/decorators.js";
import { assetUrl } from "../../core/AssetUrls";
import { NavNotificationsController } from "./NavNotificationsController";

@customElement("mobile-nav-bar")
export class MobileNavBar extends LitElement {
  private _notifications = new NavNotificationsController(this);

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener("showPage", this._onShowPage);

    const current = window.currentPageId;
    if (current) {
      this.updateComplete.then(() => {
        this._updateActiveState(current);
      });
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener("showPage", this._onShowPage);
  }

  private _onShowPage = (e: Event) => {
    const pageId = (e as CustomEvent).detail;
    this._updateActiveState(pageId);
  };

  private _updateActiveState(pageId: string) {
    this.querySelectorAll(".nav-menu-item").forEach((el) => {
      const inner = el.querySelector("button");
      if ((el as HTMLElement).dataset.page === pageId) {
        el.classList.add("active");
        inner?.classList.add("active");
      } else {
        el.classList.remove("active");
        inner?.classList.remove("active");
      }
    });
  }

  private _renderDot(color: string): TemplateResult {
    return html`<span class="relative ml-2 shrink-0 -mt-2 w-2 h-2">
      <span class="absolute inset-0 ${color} rounded-full animate-ping"></span>
      <span class="absolute inset-0 ${color} rounded-full"></span>
    </span>`;
  }

  render() {
    window.currentPageId ??= "page-play";
    const currentPage = window.currentPageId;

    const mobileNavItemClass =
      "block text-left font-display font-bold uppercase tracking-[0.08em] text-[var(--fx-text-secondary)] transition-all duration-200 cursor-pointer hover:text-[var(--fx-accent-cyan)] hover:translate-x-2 hover:drop-shadow-[0_0_14px_rgba(0,200,255,0.45)] [&.active]:text-[var(--fx-accent-cyan)] [&.active]:translate-x-2 [&.active]:drop-shadow-[0_0_14px_rgba(0,200,255,0.45)] text-[clamp(18px,2.7vh,28px)] py-[clamp(0.25rem,0.8vh,0.7rem)]";

    return html`
      <!-- Border Segments (Custom right border with gap for button) -->
      <div
        class="absolute right-0 top-0 w-px bg-transparent"
        style="height: calc(50% - 64px)"
      ></div>
      <div
        class="absolute right-0 bottom-0 w-px bg-transparent"
        style="height: calc(50% - 64px)"
      ></div>

      <div
        class="flex-1 w-full flex flex-col justify-start overflow-y-auto lg:pt-[clamp(1rem,3vh,4rem)] lg:pb-[clamp(0.5rem,2vh,2rem)] lg:px-[clamp(1rem,1.5vw,2rem)] pt-5 pb-4 px-5 gap-3 lg:gap-[clamp(1rem,3vh,3rem)]"
      >
        <!-- Logo and Menu -->
        <div
          class="flex flex-col pb-4 mb-2 border-b border-[var(--fx-border-subtle)]"
        >
          <div class="flex flex-col items-start gap-2">
            <img
              src=${assetUrl("images/FrontierXLogo.svg")}
              alt="FrontierX"
              class="w-auto h-auto max-w-[225px] max-h-[3.75rem] drop-shadow-[0_0_12px_rgba(0,200,255,0.22)]"
            />
            <div id="game-version" class="fx-version-pill"></div>
          </div>
        </div>
        <!-- Mobile Navigation Menu Items -->
        <button
          class="nav-menu-item w-full ${mobileNavItemClass} ${currentPage ===
          "page-play"
            ? "active"
            : ""}"
          data-page="page-play"
          data-i18n="main.play"
        ></button>
        <div
          class="nav-menu-item flex items-center w-full cursor-pointer"
          data-page="page-news"
          @click=${this._notifications.onNewsClick}
        >
          <button class="${mobileNavItemClass}" data-i18n="main.news"></button>
          ${this._notifications.showNewsDot()
            ? this._renderDot("bg-[var(--fx-signal-crimson)]")
            : ""}
        </div>
        <button
          class="nav-menu-item w-full ${mobileNavItemClass}"
          data-page="page-leaderboard"
          data-i18n="main.leaderboard"
        ></button>
        <button
          class="no-crazygames nav-menu-item w-full ${mobileNavItemClass}"
          data-page="page-clan"
          data-i18n="main.clans"
        ></button>
        <div
          class="no-crazygames nav-menu-item flex items-center w-full cursor-pointer"
          data-page="page-item-store"
          @click=${this._notifications.onStoreClick}
        >
          <button class="${mobileNavItemClass}" data-i18n="main.store"></button>
          ${this._notifications.showStoreDot()
            ? this._renderDot("bg-[var(--fx-signal-crimson)]")
            : ""}
        </div>
        <button
          class="nav-menu-item w-full ${mobileNavItemClass} ${currentPage ===
          "page-inventory"
            ? "active"
            : ""}"
          data-page="page-inventory"
          data-i18n="main.inventory"
        ></button>
        <button
          class="nav-menu-item w-full ${mobileNavItemClass}"
          data-page="page-settings"
          data-i18n="main.settings"
        ></button>
        <button
          id="mobile-nav-account-button"
          class="nav-menu-item w-full ${mobileNavItemClass}"
          data-page="page-account"
          data-i18n="main.account"
        ></button>
        <div
          class="nav-menu-item flex items-center w-full cursor-pointer"
          data-page="page-help"
          @click=${this._notifications.onHelpClick}
        >
          <button class="${mobileNavItemClass}" data-i18n="main.help"></button>
          ${this._notifications.showHelpDot()
            ? this._renderDot("bg-[var(--fx-signal-gold)]")
            : ""}
        </div>
        <div
          class="flex flex-col w-full mt-auto [.in-game_&]:hidden items-end justify-end pt-4 border-t border-[var(--fx-border-subtle)]"
        ></div>
      </div>
    `;
  }
}
