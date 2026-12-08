/**
 * FrontierX Avatar Customiser Component
 *
 * Provides a compact, responsive lobby UI for customising the player avatar
 * (skin tone, shirt colour, hair colour), commander emblem, cosmetic frame,
 * and FrontierX territory pattern with a live canvas preview.
 */

import { LitElement, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import {
  FRONTIERX_EMBLEM_LIST,
  FRONTIERX_FRAME_LIST,
  FRONTIERX_PALETTE_LIST,
  FRONTIERX_PATTERN_LIST,
  type FrontierXEmblemId,
  type FrontierXFrameId,
  type FrontierXPaletteId,
  type FrontierXPatternId,
  getFrontierXEmblemUrl,
  getFrontierXFrameUrl,
  getFrontierXPlayerPattern,
} from "../../core/assets/FrontierXAssets";
import {
  AVATAR_HAIR_PRESETS,
  AVATAR_SHIRT_PRESETS,
  AVATAR_SKIN_PRESETS,
  AvatarColorConfig,
  AvatarSystem,
  loadAvatarConfig,
  saveAvatarConfig,
} from "../graphics/engine/AvatarSystem";
import { generatePreviewDataUrl } from "./PatternPreview";

export const FRONTIERX_LOADOUT_CHANGED_EVENT = "frontierx-loadout-changed";

@customElement("avatar-customizer")
export class AvatarCustomizer extends LitElement {
  @state() private config: AvatarColorConfig = loadAvatarConfig();
  @state() private activeTab: "avatar" | "insignia" = "avatar";
  private previewCanvas: HTMLCanvasElement | null = null;
  private previewCtx: CanvasRenderingContext2D | null = null;
  private animFrameId: number | null = null;
  private previewTick = 0;
  private avatarSystem = new AvatarSystem();

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    this.startPreviewLoop();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this.animFrameId !== null) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
  }

  firstUpdated() {
    this.previewCanvas = this.querySelector<HTMLCanvasElement>(
      "#avatar-preview-canvas",
    );
    if (this.previewCanvas) {
      this.previewCtx = this.previewCanvas.getContext("2d");
    }
  }

  private startPreviewLoop() {
    const loop = () => {
      const hidden =
        (typeof this.checkVisibility === "function" &&
          !this.checkVisibility()) ||
        this.closest(".hidden, [hidden]") !== null;
      if (!hidden) {
        this.previewTick++;
        this.drawPreview();
      }
      this.animFrameId = requestAnimationFrame(loop);
    };
    this.animFrameId = requestAnimationFrame(loop);
  }

  private drawPreview() {
    if (!this.previewCanvas || !this.previewCtx) {
      this.previewCanvas = this.querySelector<HTMLCanvasElement>(
        "#avatar-preview-canvas",
      );
      if (this.previewCanvas) {
        this.previewCtx = this.previewCanvas.getContext("2d");
      }
      if (!this.previewCtx) return;
    }

    const ctx = this.previewCtx;
    const w = this.previewCanvas!.width;
    const h = this.previewCanvas!.height;

    ctx.clearRect(0, 0, w, h);

    // Obsidian command backdrop for live preview
    const grad = ctx.createRadialGradient(
      w / 2,
      h * 0.4,
      4,
      w / 2,
      h / 2,
      w * 0.48,
    );
    grad.addColorStop(0, "rgba(18, 35, 59, 0.95)");
    grad.addColorStop(1, "rgba(6, 13, 24, 0.96)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w * 0.44, 0, Math.PI * 2);
    ctx.fill();

    // Render interactive avatar using AvatarSystem drawing logic
    this.avatarSystem.drawAvatar(
      ctx,
      {
        id: "preview",
        playerId: 0,
        capitalX: w / 2,
        capitalY: h / 2 + 12,
        state: "idle",
        stateTimerMs: 0,
        targetX: w / 2,
        targetY: h / 2,
        config: this.config,
      },
      this.previewTick,
    );
  }

  private updateConfig(patch: Partial<AvatarColorConfig>) {
    this.config = { ...this.config, ...patch };
    saveAvatarConfig(this.config);
    this.dispatchUpdate();
  }

  private setSkin(color: string) {
    this.updateConfig({ skinTone: color });
  }

  private setShirt(color: string) {
    this.updateConfig({ shirtColor: color });
  }

  private setHair(color: string) {
    this.updateConfig({ hairColor: color });
  }

  private setEmblem(emblemId: FrontierXEmblemId) {
    this.updateConfig({ emblemId });
  }

  private setFrame(frameId: FrontierXFrameId) {
    this.updateConfig({ frameId });
  }

  private setPattern(patternId: FrontierXPatternId) {
    this.updateConfig({ patternId });
  }

  private setPalette(paletteId: FrontierXPaletteId) {
    this.updateConfig({ paletteId });
  }

  private dispatchUpdate() {
    this.dispatchEvent(
      new CustomEvent("avatar-customized", {
        detail: this.config,
        bubbles: true,
        composed: true,
      }),
    );
    window.dispatchEvent(
      new CustomEvent(FRONTIERX_LOADOUT_CHANGED_EVENT, {
        detail: this.config,
      }),
    );
  }

  render() {
    const activeEmblemId: FrontierXEmblemId =
      this.config.emblemId ?? "aegisCrest";
    const activeFrameId: FrontierXFrameId = this.config.frameId ?? "aegisCyan";
    const activePatternId: FrontierXPatternId =
      this.config.patternId ?? "aegis_hex";
    const activePaletteId: FrontierXPaletteId =
      this.config.paletteId ?? "aegis_cyan";

    return html`
      <div
        id="avatar-customizer-root"
        class="fx-panel rounded-xl p-3.5 flex flex-col sm:flex-row items-center gap-4 text-[var(--fx-text-primary)]"
      >
        <!-- Character Live Preview with FrontierX Frame and Emblem -->
        <div class="flex flex-col items-center gap-1.5 shrink-0">
          <div class="relative w-[72px] h-[72px] flex items-center justify-center">
            <canvas
              id="avatar-preview-canvas"
              width="64"
              height="64"
              class="rounded-full shadow-md shadow-black/40"
            ></canvas>
            <img
              src=${getFrontierXFrameUrl(activeFrameId)}
              alt=""
              aria-hidden="true"
              draggable="false"
              class="pointer-events-none absolute inset-0 w-full h-full object-contain"
            />
            <span
              class="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[var(--fx-bg-canvas)] border border-[var(--fx-border-strong)] p-0.5 flex items-center justify-center shadow-md"
              title="Commander Emblem"
            >
              <img
                src=${getFrontierXEmblemUrl(activeEmblemId)}
                alt=""
                aria-hidden="true"
                draggable="false"
                class="w-full h-full object-contain"
              />
            </span>
          </div>
          <span
            class="font-display text-[10px] tracking-[0.12em] text-[var(--fx-accent-sky)] font-semibold uppercase"
            >Capital Avatar</span
          >
        </div>

        <!-- Customiser Tabs and Selectors -->
        <div class="flex flex-col gap-2.5 flex-1 min-w-0 w-full">
          <div class="flex items-center gap-1.5 border-b border-[var(--fx-border-subtle)] pb-1.5">
            <button
              type="button"
              @click=${() => (this.activeTab = "avatar")}
              class="px-2.5 py-1 rounded-md font-display text-[11px] font-bold uppercase tracking-[0.09em] transition-colors cursor-pointer ${this
                .activeTab === "avatar"
                ? "bg-[var(--fx-accent-primary)]/25 text-[var(--fx-accent-cyan)] border border-[var(--fx-border-strong)]"
                : "text-[var(--fx-text-muted)] hover:text-[var(--fx-text-primary)] border border-transparent"}"
            >
              Commander
            </button>
            <button
              type="button"
              @click=${() => (this.activeTab = "insignia")}
              class="px-2.5 py-1 rounded-md font-display text-[11px] font-bold uppercase tracking-[0.09em] transition-colors cursor-pointer ${this
                .activeTab === "insignia"
                ? "bg-[var(--fx-accent-primary)]/25 text-[var(--fx-accent-cyan)] border border-[var(--fx-border-strong)]"
                : "text-[var(--fx-text-muted)] hover:text-[var(--fx-text-primary)] border border-transparent"}"
            >
              Emblem, Frame & Pattern
            </button>
          </div>

          ${this.activeTab === "avatar"
            ? html`
                <!-- Skin Tone Row -->
                <div class="flex items-center gap-2">
                  <span
                    class="font-display text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--fx-text-secondary)] w-14 shrink-0"
                    >Skin:</span
                  >
                  <div class="flex items-center gap-1.5 flex-wrap">
                    ${AVATAR_SKIN_PRESETS.map(
                      (color) => html`
                        <button
                          type="button"
                          title="${color}"
                          style="background-color: ${color};"
                          class="w-5 h-5 rounded-full cursor-pointer transition-transform hover:scale-110 active:scale-95 ${this
                            .config.skinTone === color
                            ? "ring-2 ring-[var(--fx-accent-cyan)] ring-offset-1 ring-offset-[#0b1626] scale-110"
                            : "opacity-85 hover:opacity-100"}"
                          @click=${() => this.setSkin(color)}
                        ></button>
                      `,
                    )}
                  </div>
                </div>

                <!-- Shirt Colour Row -->
                <div class="flex items-center gap-2">
                  <span
                    class="font-display text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--fx-text-secondary)] w-14 shrink-0"
                    >Shirt:</span
                  >
                  <div class="flex items-center gap-1.5 flex-wrap">
                    ${AVATAR_SHIRT_PRESETS.map(
                      (color) => html`
                        <button
                          type="button"
                          title="${color}"
                          style="background-color: ${color};"
                          class="w-5 h-5 rounded-full cursor-pointer transition-transform hover:scale-110 active:scale-95 ${this
                            .config.shirtColor === color
                            ? "ring-2 ring-[var(--fx-accent-cyan)] ring-offset-1 ring-offset-[#0b1626] scale-110"
                            : "opacity-85 hover:opacity-100"}"
                          @click=${() => this.setShirt(color)}
                        ></button>
                      `,
                    )}
                  </div>
                </div>

                <!-- Hair Colour Row -->
                <div class="flex items-center gap-2">
                  <span
                    class="font-display text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--fx-text-secondary)] w-14 shrink-0"
                    >Hair:</span
                  >
                  <div class="flex items-center gap-1.5 flex-wrap">
                    ${AVATAR_HAIR_PRESETS.map(
                      (color) => html`
                        <button
                          type="button"
                          title="${color}"
                          style="background-color: ${color};"
                          class="w-5 h-5 rounded-full cursor-pointer transition-transform hover:scale-110 active:scale-95 ${this
                            .config.hairColor === color
                            ? "ring-2 ring-[var(--fx-accent-cyan)] ring-offset-1 ring-offset-[#0b1626] scale-110"
                            : "opacity-85 hover:opacity-100"}"
                          @click=${() => this.setHair(color)}
                        ></button>
                      `,
                    )}
                  </div>
                </div>
              `
            : html`
                <!-- Commander Emblem Row -->
                <div class="flex items-center gap-2">
                  <span
                    class="font-display text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--fx-text-secondary)] w-14 shrink-0"
                    >Emblem:</span
                  >
                  <div class="flex items-center gap-1.5 flex-wrap">
                    ${FRONTIERX_EMBLEM_LIST.map(
                      (emblem) => html`
                        <button
                          type="button"
                          title=${emblem.label}
                          aria-label=${emblem.label}
                          aria-pressed=${activeEmblemId === emblem.id
                            ? "true"
                            : "false"}
                          @click=${() => this.setEmblem(emblem.id)}
                          class="w-7 h-7 p-1 rounded-lg bg-[var(--fx-bg-canvas)]/75 border cursor-pointer transition-all hover:scale-105 ${activeEmblemId ===
                          emblem.id
                            ? "border-[var(--fx-accent-cyan)] shadow-[var(--fx-shadow-glow-sm)]"
                            : "border-[var(--fx-border-subtle)] opacity-80 hover:opacity-100"}"
                        >
                          <img
                            src=${getFrontierXEmblemUrl(emblem.id)}
                            alt=${emblem.label}
                            draggable="false"
                            class="w-full h-full object-contain"
                          />
                        </button>
                      `,
                    )}
                  </div>
                </div>

                <!-- Cosmetic Frame Row -->
                <div class="flex items-center gap-2">
                  <span
                    class="font-display text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--fx-text-secondary)] w-14 shrink-0"
                    >Frame:</span
                  >
                  <div class="flex items-center gap-1.5 flex-wrap">
                    ${FRONTIERX_FRAME_LIST.map(
                      (frame) => html`
                        <button
                          type="button"
                          title=${frame.label}
                          aria-label=${frame.label}
                          aria-pressed=${activeFrameId === frame.id
                            ? "true"
                            : "false"}
                          @click=${() => this.setFrame(frame.id)}
                          class="w-7 h-7 p-1 rounded-lg bg-[var(--fx-bg-canvas)]/75 border cursor-pointer transition-all hover:scale-105 ${activeFrameId ===
                          frame.id
                            ? "border-[var(--fx-signal-gold)] shadow-[0_0_10px_rgba(245,185,66,0.3)]"
                            : "border-[var(--fx-border-subtle)] opacity-80 hover:opacity-100"}"
                        >
                          <img
                            src=${getFrontierXFrameUrl(frame.id)}
                            alt=${frame.label}
                            draggable="false"
                            class="w-full h-full object-contain"
                          />
                        </button>
                      `,
                    )}
                  </div>
                </div>

                <!-- Built In Territory Pattern and Palette Row -->
                <div class="flex items-center gap-2 flex-wrap">
                  <span
                    class="font-display text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--fx-text-secondary)] w-14 shrink-0"
                    >Pattern:</span
                  >
                  <div class="flex items-center gap-1.5 flex-wrap">
                    ${FRONTIERX_PATTERN_LIST.map((pattern) => {
                      const previewUrl = generatePreviewDataUrl(
                        getFrontierXPlayerPattern(pattern.id, activePaletteId),
                        32,
                        32,
                      );
                      return html`
                        <button
                          type="button"
                          title=${pattern.label}
                          aria-label=${pattern.label}
                          aria-pressed=${activePatternId === pattern.id
                            ? "true"
                            : "false"}
                          @click=${() => this.setPattern(pattern.id)}
                          class="w-7 h-7 overflow-hidden rounded-md border cursor-pointer transition-all hover:scale-105 ${activePatternId ===
                          pattern.id
                            ? "border-[var(--fx-accent-cyan)] ring-1 ring-[var(--fx-accent-cyan)]"
                            : "border-[var(--fx-border-subtle)] opacity-85 hover:opacity-100"}"
                        >
                          <img
                            src=${previewUrl}
                            alt=${pattern.label}
                            draggable="false"
                            class="w-full h-full object-cover [image-rendering:pixelated]"
                          />
                        </button>
                      `;
                    })}
                    <span
                      aria-hidden="true"
                      class="h-4 w-px bg-[var(--fx-border-subtle)] mx-0.5"
                    ></span>
                    ${FRONTIERX_PALETTE_LIST.map(
                      (palette) => html`
                        <button
                          type="button"
                          title=${palette.label}
                          aria-label=${palette.label}
                          aria-pressed=${activePaletteId === palette.id
                            ? "true"
                            : "false"}
                          @click=${() => this.setPalette(palette.id)}
                          style="background: linear-gradient(135deg, ${palette.primaryColor} 45%, ${palette.secondaryColor} 55%);"
                          class="w-5 h-5 rounded-full cursor-pointer transition-transform hover:scale-110 ${activePaletteId ===
                          palette.id
                            ? "ring-2 ring-[var(--fx-accent-cyan)] ring-offset-1 ring-offset-[#0b1626] scale-110"
                            : "opacity-85 hover:opacity-100"}"
                        ></button>
                      `,
                    )}
                  </div>
                </div>
              `}
        </div>
      </div>
    `;
  }
}
