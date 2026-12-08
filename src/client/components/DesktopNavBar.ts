import { LitElement, html } from "lit";
import { customElement } from "lit/decorators.js";
import { assetUrl } from "../../core/AssetUrls";
import { NavNotificationsController } from "./NavNotificationsController";

@customElement("desktop-nav-bar")
export class DesktopNavBar extends LitElement {
  private _notifications = new NavNotificationsController(this);

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener("showPage", this._onShowPage);

    const current = window.currentPageId;
    if (current) {
      // Wait for render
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
      if ((el as HTMLElement).dataset.page === pageId) {
        el.classList.add("active");
      } else {
        el.classList.remove("active");
      }
    });
  }

  render() {
    window.currentPageId ??= "page-play";
    const currentPage = window.currentPageId;

    const navItemClass =
      "nav-menu-item relative py-1.5 font-display text-sm font-semibold tracking-[0.09em] uppercase text-[var(--fx-text-secondary)] hover:text-[var(--fx-text-primary)] cursor-pointer transition-colors after:content-[''] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:rounded-full after:bg-transparent after:transition-all [&.active]:text-[var(--fx-accent-cyan)] [&.active]:after:bg-[var(--fx-accent-cyan)] [&.active]:after:shadow-[var(--fx-shadow-glow-sm)]";

    return html`
      <nav
        class="hidden lg:flex w-full bg-[var(--fx-bg-glass)] backdrop-blur-xl border-b border-[var(--fx-border-subtle)] shadow-[0_8px_28px_rgba(2,6,14,0.45)] items-center justify-center gap-6 xl:gap-8 px-6 py-3 shrink-0 z-50 relative"
      >
        <div class="flex items-center gap-2.5 shrink-0">
          <div class="h-9 flex items-center">
            <img
              class="block h-full aspect-[960/220] drop-shadow-[0_0_12px_rgba(0,200,255,0.22)]"
              src=${assetUrl("images/FrontierXLogo.svg")}
              alt="FrontierX"
            />
          </div>
          <div id="game-version" class="fx-version-pill"></div>
        </div>
        <button
          class="${navItemClass} ${currentPage === "page-play" ? "active" : ""}"
          data-page="page-play"
          data-i18n="main.play"
        ></button>
        <!-- Desktop Navigation Menu Items -->
        <div class="relative">
          <button
            class="${navItemClass} ${currentPage === "page-news"
              ? "active"
              : ""}"
            data-page="page-news"
            data-i18n="main.news"
            @click=${this._notifications.onNewsClick}
          ></button>
          ${this._notifications.showNewsDot()
            ? html`
                <span
                  class="absolute -top-0.5 -right-2 w-2 h-2 bg-[var(--fx-signal-crimson)] rounded-full animate-ping"
                ></span>
                <span
                  class="absolute -top-0.5 -right-2 w-2 h-2 bg-[var(--fx-signal-crimson)] rounded-full"
                ></span>
              `
            : ""}
        </div>
        <div class="relative no-crazygames">
          <button
            class="${navItemClass} ${currentPage === "page-item-store"
              ? "active"
              : ""}"
            data-page="page-item-store"
            data-i18n="main.store"
            @click=${this._notifications.onStoreClick}
          ></button>
          ${this._notifications.showStoreDot()
            ? html`
                <span
                  class="absolute -top-0.5 -right-2 w-2 h-2 bg-[var(--fx-signal-crimson)] rounded-full animate-ping"
                ></span>
                <span
                  class="absolute -top-0.5 -right-2 w-2 h-2 bg-[var(--fx-signal-crimson)] rounded-full"
                ></span>
              `
            : ""}
        </div>
        <button
          class="${navItemClass} ${currentPage === "page-inventory"
            ? "active"
            : ""}"
          data-page="page-inventory"
          data-i18n="main.inventory"
        ></button>
        <button
          class="${navItemClass}"
          data-page="page-settings"
          data-i18n="main.settings"
        ></button>
        <button
          class="${navItemClass}"
          data-page="page-leaderboard"
          data-i18n="main.leaderboard"
        ></button>
        <button
          class="no-crazygames ${navItemClass}"
          data-page="page-clan"
          data-i18n="main.clans"
        ></button>
        <div class="relative">
          <button
            class="${navItemClass}"
            data-page="page-help"
            data-i18n="main.help"
            @click=${this._notifications.onHelpClick}
          ></button>
          ${this._notifications.showHelpDot()
            ? html`
                <span
                  class="absolute -top-0.5 -right-2 w-2 h-2 bg-[var(--fx-signal-gold)] rounded-full animate-ping"
                ></span>
                <span
                  class="absolute -top-0.5 -right-2 w-2 h-2 bg-[var(--fx-signal-gold)] rounded-full"
                ></span>
              `
            : ""}
        </div>
        <button
          id="nav-account-button"
          class="nav-menu-item relative h-10 rounded-full overflow-hidden flex items-center justify-center gap-2 px-3.5 bg-[var(--fx-bg-surface)]/80 border border-[var(--fx-border-subtle)] text-[var(--fx-text-secondary)] hover:text-[var(--fx-text-primary)] hover:border-[var(--fx-border-strong)] hover:bg-[var(--fx-bg-surface-elevated)] cursor-pointer transition-all [&.active]:border-[var(--fx-accent-cyan)] [&.active]:text-[var(--fx-text-primary)] [&.active]:shadow-[var(--fx-shadow-glow-sm)]"
          data-page="page-account"
          data-i18n-aria-label="main.account"
          data-i18n-title="main.account"
        >
          <img
            id="nav-account-avatar"
            class="hidden w-8 h-8 rounded-full object-cover"
            alt=""
            data-i18n-alt="main.discord_avatar_alt"
            referrerpolicy="no-referrer"
          />
          <span
            id="nav-account-loading-spinner"
            class="w-4 h-4 border-2 border-[var(--fx-accent-sky)]/30 border-t-[var(--fx-accent-cyan)] rounded-full animate-spin"
            aria-hidden="true"
          ></span>
          <svg
            id="nav-account-person-icon"
            class="hidden w-5 h-5"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M20 21a8 8 0 0 0-16 0" />
            <path d="M12 13a4 4 0 1 0-4-4 4 4 0 0 0 4 4Z" />
          </svg>
          <span
            id="nav-account-email-badge"
            class="hidden absolute bottom-1 right-1 w-4 h-4 rounded-full bg-[var(--fx-bg-canvas)]/90 border border-[var(--fx-border-subtle)] flex items-center justify-center"
            aria-hidden="true"
          >
            <svg
              class="w-2.5 h-2.5 text-[var(--fx-accent-sky)]"
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M4 4h16v16H4z" opacity="0" />
              <path d="M4 6h16v12H4z" />
              <path d="m4 7 8 6 8-6" />
            </svg>
          </span>
          <span
            id="nav-account-signin-text"
            class="hidden font-display text-xs font-bold tracking-[0.12em] uppercase"
            data-i18n="main.sign_in"
          >
          </span>
        </button>
      </nav>
    `;
  }
}
