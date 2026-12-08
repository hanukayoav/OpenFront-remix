import { html, LitElement } from "lit";
import { customElement, query } from "lit/decorators.js";
import { translateText } from "../Utils";

const issuesUrl = "https://github.com/hanukayoav/OpenFront-remix/issues";
const categories = [
  { key: "bug", template: "bug_report.md" },
  { key: "feature", template: "feature_request.md" },
  { key: "improvement", template: "feature_improvement.md" },
] as const;

@customElement("player-feedback")
export class PlayerFeedback extends LitElement {
  @query("dialog") private dialog!: HTMLDialogElement;

  createRenderRoot() {
    return this;
  }

  render() {
    const title = translateText("feedback.title");

    return html`
      <button
        type="button"
        aria-haspopup="dialog"
        class="min-h-11 cursor-pointer rounded px-1.5 font-display text-xs font-semibold uppercase tracking-[0.08em] text-[var(--fx-accent-sky)] transition-colors hover:text-[var(--fx-text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--fx-accent-cyan)]"
        @click=${() => this.dialog.showModal()}
      >
        ${title}
      </button>
      <dialog
        aria-label=${title}
        class="fx-panel-elevated fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[min(27rem,calc(100%-2rem))] overflow-y-auto rounded-2xl p-4 text-left text-[var(--fx-text-primary)] shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-xs sm:p-6"
      >
        <div class="flex items-center justify-between gap-3">
          <h2
            class="font-display text-xl font-bold uppercase tracking-[0.04em] text-[var(--fx-text-primary)]"
          >
            ${title}
          </h2>
          <form method="dialog">
            <button
              type="submit"
              autofocus
              class="min-h-11 cursor-pointer rounded px-2 font-display text-sm font-semibold uppercase tracking-[0.06em] text-[var(--fx-text-secondary)] hover:text-[var(--fx-text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--fx-accent-cyan)]"
            >
              ${translateText("common.close")}
            </button>
          </form>
        </div>
        <p class="mt-1 text-sm text-[var(--fx-text-secondary)]">
          ${translateText("feedback.public_notice")}
        </p>
        <ul
          class="mt-4 divide-y divide-[var(--fx-border-subtle)] border-y border-[var(--fx-border-subtle)]"
        >
          ${categories.map(
            ({ key, template }) => html`
              <li>
                <a
                  href=${`${issuesUrl}/new?template=${template}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="flex min-h-11 items-center justify-between gap-3 rounded px-2 py-2 text-sm font-semibold text-[var(--fx-accent-sky)] transition-colors hover:bg-white/5 hover:text-[var(--fx-text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--fx-accent-cyan)]"
                >
                  ${translateText(`feedback.${key}`)}
                  <span aria-hidden="true">↗</span>
                </a>
              </li>
            `,
          )}
        </ul>
        <a
          href=${issuesUrl}
          target="_blank"
          rel="noopener noreferrer"
          class="mt-2 inline-flex min-h-11 items-center rounded text-sm text-[var(--fx-text-secondary)] underline underline-offset-2 hover:text-[var(--fx-text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--fx-accent-cyan)]"
          >${translateText("feedback.browse_issues")}</a
        >
      </dialog>
    `;
  }
}
