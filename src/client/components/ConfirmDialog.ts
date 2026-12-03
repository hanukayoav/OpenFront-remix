import { html, LitElement, render as litRender } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  activateModal,
  deactivateModal,
  focusFirstElement,
  focusTopmostModal,
  isTopmostModal,
  keepFocusInside,
  restoreFocus,
  trapFocusKeyDown,
} from "../hud/layers/ModalFocusTrap";
import { translateText } from "../Utils";

/**
 * A reusable inline confirmation / acknowledgement dialog.
 *
 * Usage:
 * ```html
 * <confirm-dialog
 *   .message=${"Are you sure?"}
 *   variant="danger"
 *   @confirm=${() => doThing()}
 *   @cancel=${() => {}}
 * ></confirm-dialog>
 * ```
 *
 * For ban-style flows, add a textarea:
 * ```html
 * <confirm-dialog
 *   .message=${"Ban this player?"}
 *   variant="warning"
 *   textareaPlaceholder="Reason (optional)"
 *   @confirm=${(e) => ban(e.detail.text)}
 *   @cancel=${() => {}}
 * ></confirm-dialog>
 * ```
 */
@customElement("confirm-dialog")
export class ConfirmDialog extends LitElement {
  @property() heading = "";
  @property() message = "";
  @property() variant: "danger" | "warning" = "danger";
  @property() textareaPlaceholder = "";
  @property() confirmText = "";
  @property({ type: Boolean }) disabled = false;
  @property({ type: Boolean }) showClose = false;
  @property({ type: Boolean }) wide = false;
  @property() buttons: "confirmCancel" | "confirmOnly" | "none" =
    "confirmCancel";

  @state() private text = "";

  private readonly modalToken = Symbol("confirm-dialog");
  private portal: HTMLDivElement | null = null;
  private previouslyFocusedElement: HTMLElement | null = null;

  createRenderRoot() {
    return this;
  }

  private getDialogPanel(): HTMLElement | null {
    return this.portal?.querySelector<HTMLElement>('[role="dialog"]') ?? null;
  }

  private handleKeyDown = (event: KeyboardEvent) => {
    if (!isTopmostModal(this.modalToken)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.handleCancel();
      return;
    }
    trapFocusKeyDown(event, this.getDialogPanel());
  };

  private handleFocusIn = (event: FocusEvent) => {
    if (!isTopmostModal(this.modalToken)) return;
    keepFocusInside(event, this.getDialogPanel());
  };

  connectedCallback() {
    super.connectedCallback();
    this.previouslyFocusedElement =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    this.portal = document.createElement("div");
    document.body.appendChild(this.portal);
    activateModal(this.modalToken, () => this.getDialogPanel());
    window.addEventListener("keydown", this.handleKeyDown, true);
    document.addEventListener("focusin", this.handleFocusIn, true);
    void this.updateComplete.then(() => {
      if (this.isConnected && isTopmostModal(this.modalToken)) {
        focusFirstElement(this.getDialogPanel());
      }
    });
  }

  disconnectedCallback() {
    window.removeEventListener("keydown", this.handleKeyDown, true);
    document.removeEventListener("focusin", this.handleFocusIn, true);
    deactivateModal(this.modalToken);
    super.disconnectedCallback();
    if (this.portal) {
      litRender(html``, this.portal);
      this.portal.remove();
      this.portal = null;
    }
    const toRestore = this.previouslyFocusedElement;
    this.previouslyFocusedElement = null;
    if (!restoreFocus(toRestore)) {
      focusTopmostModal();
    }
  }

  render() {
    if (this.portal) {
      litRender(this.renderOverlay(), this.portal);
    }
    return html``;
  }

  private renderOverlay() {
    const isDanger = this.variant === "danger";
    const borderColor = isDanger ? "border-red-500/50" : "border-amber-500/50";
    const cardBg = "bg-surface";
    const textColor = isDanger ? "text-red-300" : "text-amber-300";
    const btnClass = isDanger
      ? "bg-red-600 text-white hover:bg-red-700"
      : "bg-amber-600 text-white hover:bg-amber-700";

    return html`
      <div
        data-confirm-dialog-overlay="true"
        class="fixed inset-0 z-[10020] flex items-center justify-center bg-black/80"
        @click=${(e: Event) => {
          if (e.target === e.currentTarget) this.handleCancel();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label=${this.heading || this.message}
          tabindex="-1"
          class="relative mx-4 w-full ${this.wide
            ? "max-w-md"
            : "max-w-sm"} p-6 rounded-2xl border ${borderColor} ${cardBg} shadow-2xl focus:outline-none"
        >
          ${this.showClose
            ? html`<button
                type="button"
                aria-label=${translateText("common.close")}
                @click=${() => this.handleCancel()}
                class="absolute top-3 right-3 flex h-8 w-8 items-center justify-center rounded-lg text-xl leading-none text-white/50 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 transition-all"
              >
                ×
              </button>`
            : ""}
          ${this.heading
            ? html`<h2 class="text-lg font-bold text-white mb-2 pr-8">
                ${this.heading}
              </h2>`
            : ""}
          <p class="text-sm font-medium ${textColor} mb-5">${this.message}</p>
          ${this.textareaPlaceholder
            ? html`<textarea
                .value=${this.text}
                @input=${(e: Event) =>
                  (this.text = (e.target as HTMLTextAreaElement).value)}
                maxlength="200"
                rows="2"
                placeholder="${this.textareaPlaceholder}"
                class="w-full px-3 py-2 mb-4 bg-white/5 border border-white/10 rounded-lg text-white placeholder-white/30 focus:outline-none focus:ring-2 focus:ring-amber-500/50 text-sm resize-none"
              ></textarea>`
            : ""}
          ${this.buttons === "none"
            ? ""
            : html`<div class="flex gap-3">
                ${this.buttons === "confirmCancel"
                  ? html`<button
                      type="button"
                      @click=${() => this.handleCancel()}
                      ?disabled=${this.disabled}
                      class="flex-1 px-4 py-2.5 text-xs font-bold uppercase tracking-wider rounded-xl bg-white/5 text-white/60 border border-white/10 hover:bg-white/10 hover:text-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 transition-all disabled:opacity-50 disabled:pointer-events-none"
                    >
                      ${translateText("common.cancel")}
                    </button>`
                  : ""}
                <button
                  type="button"
                  @click=${() => this.handleConfirm()}
                  ?disabled=${this.disabled}
                  class="flex-1 px-4 py-2.5 text-xs font-bold uppercase tracking-wider rounded-xl ${btnClass} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 transition-all disabled:opacity-50 disabled:pointer-events-none border-0"
                >
                  ${this.confirmText || translateText("common.confirm")}
                </button>
              </div>`}
        </div>
      </div>
    `;
  }

  private handleConfirm() {
    this.dispatchEvent(
      new CustomEvent("confirm", { detail: { text: this.text } }),
    );
    this.text = "";
  }

  private handleCancel() {
    this.dispatchEvent(new CustomEvent("cancel"));
    this.text = "";
  }
}
