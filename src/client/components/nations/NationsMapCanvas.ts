import { html, LitElement } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { assetUrl } from "../../../core/AssetUrls";
import {
  getNationById,
  getNationByIndex,
  NationRosterEntry,
  NationsDataset,
} from "../../../core/nations/NationsTypes";
import { translateText } from "../../Utils";

function computeCountryColor(index: number): [number, number, number] {
  if (index === 0) {
    return [112, 120, 132]; // Neutral Terra Nullius land
  }
  const hue = ((index * 137.508) % 360) / 360;
  const sat = 0.44 + (0.24 * ((index * 7) % 3)) / 2;
  const val = 0.56 + (0.24 * ((index * 11) % 4)) / 3;
  const c = val * sat;
  const x = c * (1 - Math.abs(((hue * 6) % 2) - 1));
  const m = val - c;
  const h6 = Math.floor(hue * 6) % 6;
  let r: number;
  let g: number;
  let b: number;
  if (h6 === 0) [r, g, b] = [c, x, 0];
  else if (h6 === 1) [r, g, b] = [x, c, 0];
  else if (h6 === 2) [r, g, b] = [0, c, x];
  else if (h6 === 3) [r, g, b] = [0, x, c];
  else if (h6 === 4) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

@customElement("nations-map-canvas")
export class NationsMapCanvas extends LitElement {
  createRenderRoot() {
    return this;
  }

  @property({ attribute: false }) nationsData: NationsDataset | null = null;
  @property({ attribute: false }) ownershipGrid: Uint8Array | null = null;
  @property({ attribute: false }) terrainBin: Uint8Array | null = null;
  @property({ type: String }) selectedCountryId: string = "USA";

  @state() private hoveredCountry: NationRosterEntry | null = null;
  @state() private hoverScreenX = 0;
  @state() private hoverScreenY = 0;

  private canvasEl: HTMLCanvasElement | null = null;
  private baseMapCanvas: HTMLCanvasElement | null = null;
  private highlightCanvas: HTMLCanvasElement | null = null;
  private highlightForIndex = -1;
  private baseMapBuilt = false;

  // Viewport transform in map coordinates (2000x1000)
  private viewCenterX = 1000;
  private viewCenterY = 500;
  private zoom = 1;
  private isDragging = false;
  private didDrag = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragOriginCenterX = 1000;
  private dragOriginCenterY = 500;
  private activePointerId: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private lastFocusedCountryId: string | null = null;

  protected firstUpdated(): void {
    this.canvasEl = this.querySelector("canvas");
    if (this.canvasEl) {
      this.resizeObserver = new ResizeObserver(() => {
        this.syncCanvasSize();
        this.draw();
      });
      this.resizeObserver.observe(this.canvasEl);
      this.syncCanvasSize();
    }
    this.ensureBaseMap();
    this.focusSelectedIfChanged();
    this.draw();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.baseMapCanvas) {
      this.baseMapCanvas.width = 0;
      this.baseMapCanvas.height = 0;
      this.baseMapCanvas = null;
    }
    if (this.highlightCanvas) {
      this.highlightCanvas.width = 0;
      this.highlightCanvas.height = 0;
      this.highlightCanvas = null;
    }
    this.baseMapBuilt = false;
    this.highlightForIndex = -1;
  }

  protected updated(changed: Map<string, unknown>): void {
    if (
      changed.has("nationsData") ||
      changed.has("ownershipGrid") ||
      changed.has("terrainBin")
    ) {
      this.baseMapBuilt = false;
      this.highlightForIndex = -1;
      this.ensureBaseMap();
    }
    if (changed.has("selectedCountryId")) {
      this.focusSelectedIfChanged();
    }
    this.draw();
  }

  public focusSelectedCountry(): void {
    if (!this.nationsData) return;
    const country = getNationById(this.nationsData, this.selectedCountryId);
    if (!country || !country.playable || !country.bbox) {
      this.resetView();
      return;
    }
    const [minX, minY, maxX, maxY] = country.bbox;
    const bw = Math.max(20, maxX - minX + 1);
    const bh = Math.max(20, maxY - minY + 1);
    // Handle seam-wrapping countries (e.g. Fiji / Russia / Siberia) cleanly by centering on spawn
    if (bw > this.nationsData.width * 0.5 && country.spawn) {
      this.viewCenterX = country.spawn[0];
      this.viewCenterY = country.spawn[1];
      this.zoom = 2.5;
    } else {
      this.viewCenterX = (minX + maxX) / 2;
      this.viewCenterY = (minY + maxY) / 2;
      const fitX = this.nationsData.width / (bw * 2.4);
      const fitY = this.nationsData.height / (bh * 2.4);
      this.zoom = Math.max(1.15, Math.min(9, Math.min(fitX, fitY)));
    }
    this.clampCamera();
    this.draw();
  }

  public resetView(): void {
    const w = this.nationsData?.width ?? 2000;
    const h = this.nationsData?.height ?? 1000;
    this.viewCenterX = w / 2;
    this.viewCenterY = h / 2;
    this.zoom = 1;
    this.draw();
  }

  public zoomBy(factor: number): void {
    this.zoom = Math.max(1, Math.min(12, this.zoom * factor));
    this.clampCamera();
    this.draw();
  }

  private focusSelectedIfChanged(): void {
    if (!this.nationsData || !this.selectedCountryId) return;
    if (this.lastFocusedCountryId === this.selectedCountryId) return;
    this.lastFocusedCountryId = this.selectedCountryId;
    this.focusSelectedCountry();
  }

  private syncCanvasSize(): void {
    const canvas = this.canvasEl;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const nextW = Math.max(1, Math.round(rect.width * dpr));
    const nextH = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== nextW || canvas.height !== nextH) {
      canvas.width = nextW;
      canvas.height = nextH;
    }
  }

  private ensureBaseMap(): void {
    if (
      this.baseMapBuilt ||
      !this.nationsData ||
      !this.ownershipGrid ||
      !this.terrainBin
    ) {
      return;
    }
    const { width, height } = this.nationsData;
    const grid = this.ownershipGrid;
    const terrain = this.terrainBin;
    if (grid.length !== width * height || terrain.length !== width * height) {
      return;
    }

    const offscreen = document.createElement("canvas");
    offscreen.width = width;
    offscreen.height = height;
    const ctx = offscreen.getContext("2d");
    if (!ctx) return;

    const imgData = ctx.createImageData(width, height);
    const rgba = imgData.data;

    const paletteR = new Uint8Array(256);
    const paletteG = new Uint8Array(256);
    const paletteB = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      const [r, g, b] = computeCountryColor(i);
      paletteR[i] = r;
      paletteG[i] = g;
      paletteB[i] = b;
    }

    for (let y = 0; y < height; y++) {
      const rowOffset = y * width;
      for (let x = 0; x < width; x++) {
        const idx = rowOffset + x;
        const tByte = terrain[idx];
        const isLand = (tByte & 0x80) !== 0 && (tByte & 0x1f) !== 31;
        const p = idx * 4;

        if (!isLand) {
          const isOcean = (tByte & 0x20) !== 0;
          const depth = tByte & 0x1f;
          if (isOcean) {
            const shade = Math.min(14, depth);
            rgba[p] = 15 + Math.round((14 - shade) * 0.8);
            rgba[p + 1] = 35 + Math.round((14 - shade) * 1.6);
            rgba[p + 2] = 64 + Math.round((14 - shade) * 2.2);
          } else {
            // Rivers, lakes, inland water
            rgba[p] = 28;
            rgba[p + 1] = 64;
            rgba[p + 2] = 104;
          }
          rgba[p + 3] = 255;
          continue;
        }

        const owner = grid[idx];
        const rightDiff =
          x + 1 < width &&
          (terrain[idx + 1] & 0x80) !== 0 &&
          grid[idx + 1] !== owner;
        const downDiff =
          y + 1 < height &&
          (terrain[idx + width] & 0x80) !== 0 &&
          grid[idx + width] !== owner;
        const isShore = (tByte & 0x40) !== 0;

        if (rightDiff || downDiff) {
          rgba[p] = 18;
          rgba[p + 1] = 24;
          rgba[p + 2] = 34;
        } else {
          const mag = tByte & 0x1f;
          const elevBoost = mag >= 20 ? 18 : mag >= 10 ? 8 : 0;
          const shoreDim = isShore ? -14 : 0;
          const delta = elevBoost + shoreDim;
          rgba[p] = Math.max(0, Math.min(255, paletteR[owner] + delta));
          rgba[p + 1] = Math.max(0, Math.min(255, paletteG[owner] + delta));
          rgba[p + 2] = Math.max(0, Math.min(255, paletteB[owner] + delta));
        }
        rgba[p + 3] = 255;
      }
    }

    ctx.putImageData(imgData, 0, 0);
    this.baseMapCanvas = offscreen;
    this.baseMapBuilt = true;
  }

  private ensureHighlightLayer(country: NationRosterEntry | undefined): void {
    if (!this.nationsData || !this.ownershipGrid) return;
    const targetIdx = country && country.playable ? country.index : 0;
    if (this.highlightForIndex === targetIdx) return;
    this.highlightForIndex = targetIdx;

    if (targetIdx === 0 || !country?.bbox) {
      this.highlightCanvas = null;
      return;
    }

    const { width, height } = this.nationsData;
    const grid = this.ownershipGrid;
    const [minX, minY, maxX, maxY] = country.bbox;
    const padX0 = Math.max(0, minX - 2);
    const padY0 = Math.max(0, minY - 2);
    const padX1 = Math.min(width - 1, maxX + 2);
    const padY1 = Math.min(height - 1, maxY + 2);
    const cw = padX1 - padX0 + 1;
    const ch = padY1 - padY0 + 1;

    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const imgData = ctx.createImageData(cw, ch);
    const rgba = imgData.data;

    for (let ly = 0; ly < ch; ly++) {
      const gy = padY0 + ly;
      const rowOff = gy * width;
      for (let lx = 0; lx < cw; lx++) {
        const gx = padX0 + lx;
        const idx = rowOff + gx;
        const p = (ly * cw + lx) * 4;
        if (grid[idx] === targetIdx) {
          const isEdge =
            gx === 0 ||
            gx === width - 1 ||
            gy === 0 ||
            gy === height - 1 ||
            grid[idx - 1] !== targetIdx ||
            grid[idx + 1] !== targetIdx ||
            grid[idx - width] !== targetIdx ||
            grid[idx + width] !== targetIdx;
          if (isEdge) {
            rgba[p] = 255;
            rgba[p + 1] = 248;
            rgba[p + 2] = 176;
            rgba[p + 3] = 255;
          } else {
            rgba[p] = 0;
            rgba[p + 1] = 200;
            rgba[p + 2] = 255;
            rgba[p + 3] = 128;
          }
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
    this.highlightCanvas = canvas;
  }

  private getViewportMetrics(): {
    scale: number;
    drawX: number;
    drawY: number;
    drawW: number;
    drawH: number;
  } | null {
    const canvas = this.canvasEl;
    if (!canvas || !this.nationsData) return null;
    const { width: mapW, height: mapH } = this.nationsData;
    const cw = canvas.width;
    const ch = canvas.height;
    const baseScale = Math.min(cw / mapW, ch / mapH);
    const scale = baseScale * this.zoom;
    const drawW = mapW * scale;
    const drawH = mapH * scale;
    const drawX = cw / 2 - this.viewCenterX * scale;
    const drawY = ch / 2 - this.viewCenterY * scale;
    return { scale, drawX, drawY, drawW, drawH };
  }

  private clampCamera(): void {
    const canvas = this.canvasEl;
    if (!canvas || !this.nationsData) return;
    const { width: mapW, height: mapH } = this.nationsData;
    const baseScale = Math.min(canvas.width / mapW, canvas.height / mapH);
    const scale = baseScale * this.zoom;
    const halfVisW = canvas.width / (2 * scale);
    const halfVisH = canvas.height / (2 * scale);

    if (halfVisW >= mapW / 2) {
      this.viewCenterX = mapW / 2;
    } else {
      this.viewCenterX = Math.max(
        halfVisW,
        Math.min(mapW - halfVisW, this.viewCenterX),
      );
    }

    if (halfVisH >= mapH / 2) {
      this.viewCenterY = mapH / 2;
    } else {
      this.viewCenterY = Math.max(
        halfVisH,
        Math.min(mapH - halfVisH, this.viewCenterY),
      );
    }
  }

  private clientToMapCoords(
    clientX: number,
    clientY: number,
  ): { x: number; y: number } | null {
    const canvas = this.canvasEl;
    const metrics = this.getViewportMetrics();
    if (!canvas || !metrics || !this.nationsData) return null;
    const rect = canvas.getBoundingClientRect();
    const dprX = canvas.width / Math.max(1, rect.width);
    const dprY = canvas.height / Math.max(1, rect.height);
    const px = (clientX - rect.left) * dprX;
    const py = (clientY - rect.top) * dprY;
    const mx = Math.floor((px - metrics.drawX) / metrics.scale);
    const my = Math.floor((py - metrics.drawY) / metrics.scale);
    if (
      mx < 0 ||
      mx >= this.nationsData.width ||
      my < 0 ||
      my >= this.nationsData.height
    ) {
      return null;
    }
    return { x: mx, y: my };
  }

  private draw(): void {
    const canvas = this.canvasEl;
    if (!canvas || !this.nationsData) return;
    if (!this.baseMapCanvas) {
      this.ensureBaseMap();
    }
    if (!this.baseMapCanvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    this.clampCamera();
    const metrics = this.getViewportMetrics();
    if (!metrics) return;

    ctx.fillStyle = "#0a1628";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.imageSmoothingEnabled = this.zoom < 2.5;
    ctx.drawImage(
      this.baseMapCanvas,
      metrics.drawX,
      metrics.drawY,
      metrics.drawW,
      metrics.drawH,
    );

    const selected = getNationById(this.nationsData, this.selectedCountryId);
    this.ensureHighlightLayer(selected);

    if (selected?.playable && selected.bbox && this.highlightCanvas) {
      const padX0 = Math.max(0, selected.bbox[0] - 2);
      const padY0 = Math.max(0, selected.bbox[1] - 2);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        this.highlightCanvas,
        metrics.drawX + padX0 * metrics.scale,
        metrics.drawY + padY0 * metrics.scale,
        this.highlightCanvas.width * metrics.scale,
        this.highlightCanvas.height * metrics.scale,
      );

      // Draw spawn marker beacon
      if (selected.spawn) {
        const sx = metrics.drawX + (selected.spawn[0] + 0.5) * metrics.scale;
        const sy = metrics.drawY + (selected.spawn[1] + 0.5) * metrics.scale;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        ctx.save();
        ctx.beginPath();
        ctx.arc(sx, sy, 8 * dpr, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(0, 200, 255, 0.28)";
        ctx.fill();
        ctx.lineWidth = 1.5 * dpr;
        ctx.strokeStyle = "#00c8ff";
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(sx, sy, 3.2 * dpr, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.lineWidth = 1.2 * dpr;
        ctx.strokeStyle = "#0a1628";
        ctx.stroke();
        ctx.restore();
      }

      // Draw starting warship markers for selected country
      if (selected.warshipSpawns.length > 0) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        ctx.save();
        for (const [wx, wy] of selected.warshipSpawns) {
          const px = metrics.drawX + (wx + 0.5) * metrics.scale;
          const py = metrics.drawY + (wy + 0.5) * metrics.scale;
          ctx.beginPath();
          ctx.arc(px, py, 3 * dpr, 0, Math.PI * 2);
          ctx.fillStyle = "#ffd700";
          ctx.fill();
          ctx.lineWidth = 1 * dpr;
          ctx.strokeStyle = "#0a1628";
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  private lookupCountryAt(
    clientX: number,
    clientY: number,
  ): NationRosterEntry | null {
    if (!this.nationsData || !this.ownershipGrid) return null;
    const pt = this.clientToMapCoords(clientX, clientY);
    if (!pt) return null;
    const idx = this.ownershipGrid[pt.y * this.nationsData.width + pt.x];
    if (idx === 0) return null;
    return getNationByIndex(this.nationsData, idx) ?? null;
  }

  private handlePointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    this.activePointerId = e.pointerId;
    this.isDragging = true;
    this.didDrag = false;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.dragOriginCenterX = this.viewCenterX;
    this.dragOriginCenterY = this.viewCenterY;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  private handlePointerMove = (e: PointerEvent) => {
    const canvas = this.canvasEl;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    this.hoverScreenX = e.clientX - rect.left;
    this.hoverScreenY = e.clientY - rect.top;

    if (this.isDragging && this.activePointerId === e.pointerId) {
      const dx = e.clientX - this.dragStartX;
      const dy = e.clientY - this.dragStartY;
      if (Math.hypot(dx, dy) > 4) {
        this.didDrag = true;
      }
      const metrics = this.getViewportMetrics();
      if (metrics && this.didDrag) {
        const dprX = canvas.width / Math.max(1, rect.width);
        const dprY = canvas.height / Math.max(1, rect.height);
        this.viewCenterX = this.dragOriginCenterX - (dx * dprX) / metrics.scale;
        this.viewCenterY = this.dragOriginCenterY - (dy * dprY) / metrics.scale;
        this.clampCamera();
        this.draw();
      }
      return;
    }

    this.hoveredCountry = this.lookupCountryAt(e.clientX, e.clientY);
  };

  private handlePointerUp = (e: PointerEvent) => {
    if (this.activePointerId !== e.pointerId) return;
    const wasDrag = this.didDrag;
    this.isDragging = false;
    this.activePointerId = null;
    if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    }
    if (!wasDrag) {
      const clicked = this.lookupCountryAt(e.clientX, e.clientY);
      if (clicked) {
        this.lastFocusedCountryId = clicked.id;
        this.dispatchEvent(
          new CustomEvent("nation-selected", {
            detail: { countryId: clicked.id },
            bubbles: true,
            composed: true,
          }),
        );
      }
    }
  };

  private handlePointerLeave = () => {
    this.hoveredCountry = null;
  };

  private handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.25 : 0.8;
    const before = this.clientToMapCoords(e.clientX, e.clientY);
    this.zoom = Math.max(1, Math.min(12, this.zoom * factor));
    if (before && this.zoom > 1.01) {
      // Gently pull toward cursor on zoom-in
      const blend = factor > 1 ? 0.25 : 0;
      this.viewCenterX += (before.x - this.viewCenterX) * blend;
      this.viewCenterY += (before.y - this.viewCenterY) * blend;
    }
    this.clampCamera();
    this.draw();
  };

  render() {
    return html`
      <div
        class="relative w-full h-[220px] sm:h-[320px] lg:h-[380px] rounded-xl overflow-hidden border border-white/15 bg-[#0a1628] select-none"
      >
        <canvas
          class="w-full h-full block touch-none ${this.hoveredCountry
            ? "cursor-pointer"
            : "cursor-grab active:cursor-grabbing"}"
          @pointerdown=${this.handlePointerDown}
          @pointermove=${this.handlePointerMove}
          @pointerup=${this.handlePointerUp}
          @pointerleave=${this.handlePointerLeave}
          @wheel=${this.handleWheel}
        ></canvas>

        <!-- Map zoom & focus controls -->
        <div
          class="absolute top-2.5 right-2.5 flex flex-col gap-1.5 z-10"
          role="group"
        >
          <button
            type="button"
            class="w-8 h-8 rounded-lg bg-black/75 hover:bg-malibu-blue/40 border border-white/15 text-white text-sm font-bold flex items-center justify-center backdrop-blur-md transition-colors cursor-pointer"
            title=${translateText("nations.zoom_in")}
            aria-label=${translateText("nations.zoom_in")}
            @click=${() => this.zoomBy(1.4)}
          >
            +
          </button>
          <button
            type="button"
            class="w-8 h-8 rounded-lg bg-black/75 hover:bg-malibu-blue/40 border border-white/15 text-white text-sm font-bold flex items-center justify-center backdrop-blur-md transition-colors cursor-pointer"
            title=${translateText("nations.zoom_out")}
            aria-label=${translateText("nations.zoom_out")}
            @click=${() => this.zoomBy(1 / 1.4)}
          >
            −
          </button>
          <button
            type="button"
            class="w-8 h-8 rounded-lg bg-black/75 hover:bg-malibu-blue/40 border border-white/15 text-white text-xs font-bold flex items-center justify-center backdrop-blur-md transition-colors cursor-pointer"
            title=${translateText("nations.focus_country")}
            aria-label=${translateText("nations.focus_country")}
            @click=${() => this.focusSelectedCountry()}
          >
            ◎
          </button>
          <button
            type="button"
            class="w-8 h-8 rounded-lg bg-black/75 hover:bg-malibu-blue/40 border border-white/15 text-white text-xs font-bold flex items-center justify-center backdrop-blur-md transition-colors cursor-pointer"
            title=${translateText("nations.reset_zoom")}
            aria-label=${translateText("nations.reset_zoom")}
            @click=${() => this.resetView()}
          >
            ↺
          </button>
        </div>

        <!-- Hover tooltip -->
        ${this.hoveredCountry
          ? html`
              <div
                class="pointer-events-none absolute z-20 flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-black/85 border border-white/20 shadow-lg backdrop-blur-md text-xs text-white whitespace-nowrap"
                style="left: ${Math.min(
                  Math.max(8, this.hoverScreenX + 12),
                  (this.canvasEl?.clientWidth ?? 400) - 180,
                )}px; top: ${Math.max(8, this.hoverScreenY - 36)}px;"
              >
                <img
                  src=${assetUrl(`flags/${this.hoveredCountry.flag}.svg`)}
                  alt=""
                  class="w-5 h-3.5 object-cover rounded-[2px] border border-white/20 shrink-0"
                />
                <span class="font-bold">${this.hoveredCountry.name}</span>
                <span class="text-white/60 tabular-nums"
                  >#${this.hoveredCountry.rank}</span
                >
              </div>
            `
          : null}

        <!-- Subtle bottom controls hint -->
        <div
          class="pointer-events-none absolute bottom-2 left-2.5 px-2.5 py-1 rounded-md bg-black/65 border border-white/10 text-[11px] text-white/70 backdrop-blur-sm hidden sm:block"
        >
          ${translateText("nations.map_hint_controls")}
        </div>
      </div>
    `;
  }
}
