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
        class="min-h-11 cursor-pointer rounded px-1 text-xs font-semibold text-sky-200 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-sky-300"
        @click=${() => this.dialog.showModal()}
      >
        ${title}
      </button>
      <dialog
        aria-label=${title}
        class="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[min(27rem,calc(100%-2rem))] overflow-y-auto rounded-xl border border-sky-200/20 bg-surface p-4 text-left text-white shadow-2xl backdrop:bg-black/70 sm:p-6"
      >
        <div class="flex items-center justify-between gap-3">
          <h2 class="text-xl font-semibold">${title}</h2>
          <form method="dialog">
            <button
              type="submit"
              autofocus
              class="min-h-11 cursor-pointer rounded px-2 text-sm text-white/80 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-300"
            >
              ${translateText("common.close")}
            </button>
          </form>
        </div>
        <p class="mt-1 text-sm text-white/80">
          ${translateText("feedback.public_notice")}
        </p>
        <ul class="mt-4 divide-y divide-white/10 border-y border-white/10">
          ${categories.map(
            ({ key, template }) => html`
              <li>
                <a
                  href=${`${issuesUrl}/new?template=${template}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="flex min-h-11 items-center justify-between gap-3 rounded px-2 py-2 text-sm font-semibold text-sky-200 transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-300"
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
          class="mt-2 inline-flex min-h-11 items-center rounded text-sm text-white/80 underline underline-offset-2 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-300"
          >${translateText("feedback.browse_issues")}</a
        >
      </dialog>
    `;
  }
}
