/**
 * TrailPass — boat + nuke trail lines.
 *
 * Owns the dirty-row bookkeeping for partial GPU uploads and the trail
 * fragment shader that draws the colored breadcrumb behind moving units.
 * Trail state itself (R16UI: 0=none, bits 0-11=ownerID, bit 12=nuke trail)
 * is referenced from the caller's array, not copied.
 */

import type { RenderSettings } from "../RenderSettings";
import { getPaletteSize, MAX_TRAIL_COLORS } from "../utils/ColorUtils";
import { createMapQuad, createProgram, shaderSrc } from "../utils/GlUtils";
import { TILE_DEFINES } from "../utils/TileCodec";

import overlayVertSrc from "../shaders/map-overlay/overlay.vert.glsl?raw";
import trailFragSrc from "../shaders/map-overlay/trail.frag.glsl?raw";
import { TileScatterPass } from "./TileScatterPass";

const MAX_TRAIL_SCATTER_PATCHES = 16384;

export class TrailPass {
  private gl: WebGL2RenderingContext;
  private settings: RenderSettings;
  private mapW: number;
  private mapH: number;

  private program: WebGLProgram;
  private uCamera: WebGLUniformLocation;
  private uMapSize: WebGLUniformLocation;
  private uTrailAlpha: WebGLUniformLocation;
  private uTime: WebGLUniformLocation;
  private uAltView: WebGLUniformLocation;

  private vao: WebGLVertexArrayObject;
  private trailTex: WebGLTexture;
  private paletteTex: WebGLTexture;
  private effectTex: WebGLTexture;
  private affiliationTex: WebGLTexture | null = null;
  private altView = false;
  // Anchor animation time at construction (like NukeTelegraphPass/SamRadiusPass)
  // so the value stays small and sin()/fract() don't quantize over long sessions.
  private readonly startTime = performance.now();

  private trailsDirty = false;
  private fullUploadPending = false;
  private activeTileCount = 0;

  /**
   * Reference to the caller-owned trail state (R16UI: 0=none, owner in bits
   * 0-11, nuke bit 12). Every upload entry point provides it, so the pass
   * keeps no copy of its own; the caller's array must stay current until the
   * flush. Null until the first upload.
   */
  private liveTrailRef: Uint16Array | null = null;

  /** Dirty row range fallback for callers that don't supply dirtyTiles. */
  private dirtyRowMin = Infinity;
  private dirtyRowMax = -1;

  /** GPU scatter pass for per-tile trail writes (constant cost regardless of map row span). */
  private scatter: TileScatterPass;

  constructor(
    gl: WebGL2RenderingContext,
    mapW: number,
    mapH: number,
    trailTex: WebGLTexture,
    paletteTex: WebGLTexture,
    effectTex: WebGLTexture,
    settings: RenderSettings,
  ) {
    this.gl = gl;
    this.settings = settings;
    this.mapW = mapW;
    this.mapH = mapH;
    this.trailTex = trailTex;
    this.paletteTex = paletteTex;
    this.effectTex = effectTex;

    this.program = createProgram(
      gl,
      overlayVertSrc,
      shaderSrc(trailFragSrc, {
        PALETTE_SIZE: getPaletteSize(),
        MAX_TRAIL_COLORS,
        ...TILE_DEFINES,
      }),
    );
    this.uCamera = gl.getUniformLocation(this.program, "uCamera")!;
    this.uMapSize = gl.getUniformLocation(this.program, "uMapSize")!;
    this.uTrailAlpha = gl.getUniformLocation(this.program, "uTrailAlpha")!;
    this.uTime = gl.getUniformLocation(this.program, "uTime")!;
    this.uAltView = gl.getUniformLocation(this.program, "uAltView")!;

    gl.useProgram(this.program);
    gl.uniform1i(gl.getUniformLocation(this.program, "uTrailTex"), 0);
    gl.uniform1i(gl.getUniformLocation(this.program, "uPalette"), 1);
    gl.uniform1i(gl.getUniformLocation(this.program, "uAffiliation"), 2);
    gl.uniform1i(gl.getUniformLocation(this.program, "uEffect"), 3);

    this.vao = createMapQuad(gl, mapW, mapH);
    this.scatter = new TileScatterPass(gl, mapW, mapH, trailTex);
  }

  setAltView(active: boolean): void {
    this.altView = active;
  }
  setAffiliationTex(tex: WebGLTexture): void {
    this.affiliationTex = tex;
  }

  // ---------------------------------------------------------------------------
  // Trail data upload
  // ---------------------------------------------------------------------------

  /** Live-game path: reference the game's own trail array directly. */
  setLiveRef(trailState: Uint16Array): void {
    this.liveTrailRef = trailState;
    let count = 0;
    for (let i = 0; i < trailState.length; i++) {
      if (trailState[i] !== 0) count++;
    }
    this.activeTileCount = count;
    this.scatter.clear();
    this.fullUploadPending = true;
    this.dirtyRowMin = Infinity;
    this.dirtyRowMax = -1;
    this.trailsDirty = true;
  }

  /** Live trail delta: queue per-tile scatter patches (or fall back to dirty rows). */
  applyLiveDelta(
    trailState: Uint16Array,
    dirtyRowMin: number,
    dirtyRowMax: number,
    dirtyTiles?: readonly number[],
    activeTileCount?: number,
  ): void {
    this.liveTrailRef = trailState;
    this.activeTileCount = activeTileCount ?? 1;

    if (dirtyTiles !== undefined) {
      if (dirtyTiles.length === 0) return;
      if (!this.fullUploadPending) {
        if (
          this.scatter.count + dirtyTiles.length >
          MAX_TRAIL_SCATTER_PATCHES
        ) {
          this.fullUploadPending = true;
          this.scatter.clear();
        } else {
          const w = this.mapW;
          for (let i = 0; i < dirtyTiles.length; i++) {
            const ref = dirtyTiles[i];
            const x = ref % w;
            const y = (ref - x) / w;
            this.scatter.push(x, y, trailState[ref]);
          }
        }
      }
      this.trailsDirty = true;
      return;
    }

    if (dirtyRowMax >= 0) {
      if (!this.fullUploadPending) {
        this.dirtyRowMin = Math.min(this.dirtyRowMin, dirtyRowMin);
        this.dirtyRowMax = Math.max(this.dirtyRowMax, dirtyRowMax);
      }
      this.trailsDirty = true;
    }
  }

  /** Flush trail texture to GPU. Called once per render frame in uploadTextures. */
  flushTexture(): void {
    if (!this.trailsDirty) return;
    const src = this.liveTrailRef;
    if (src === null) return; // dirty is only ever set alongside the ref

    if (this.fullUploadPending) {
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.trailTex);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        this.mapW,
        this.mapH,
        gl.RED_INTEGER,
        gl.UNSIGNED_SHORT,
        src,
      );
      this.scatter.clear();
      this.fullUploadPending = false;
    } else if (this.scatter.count > 0) {
      this.scatter.flush();
    } else if (this.dirtyRowMax >= 0) {
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.trailTex);
      const minRow = this.dirtyRowMin;
      const rowCount = this.dirtyRowMax - minRow + 1;
      const offset = minRow * this.mapW;
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        minRow,
        this.mapW,
        rowCount,
        gl.RED_INTEGER,
        gl.UNSIGNED_SHORT,
        src.subarray(offset, offset + rowCount * this.mapW),
      );
    }

    this.dirtyRowMin = Infinity;
    this.dirtyRowMax = -1;
    this.trailsDirty = false;
  }

  /** Draw trail overlay. Blending must be enabled by caller. */
  draw(cameraMatrix: Float32Array): void {
    if (this.activeTileCount === 0 && !this.trailsDirty) return;
    const gl = this.gl;
    if (this.trailsDirty) {
      // Defensive fallback if draw() was called without uploadTextures() first:
      // scatter.flush() alters FBO/viewport/blend, so restore them if used.
      const usesScatter = !this.fullUploadPending && this.scatter.count > 0;
      const prevViewport = usesScatter
        ? (gl.getParameter(gl.VIEWPORT) as Int32Array)
        : null;
      this.flushTexture();
      if (prevViewport) {
        gl.viewport(
          prevViewport[0],
          prevViewport[1],
          prevViewport[2],
          prevViewport[3],
        );
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      }
    }
    if (this.activeTileCount === 0) return;

    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
    gl.uniform2f(this.uMapSize, this.mapW, this.mapH);
    gl.uniform1f(this.uTrailAlpha, this.settings.mapOverlay.trailAlpha);
    gl.uniform1f(this.uTime, (performance.now() - this.startTime) / 1000);
    gl.uniform1i(this.uAltView, this.altView ? 1 : 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.trailTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
    if (this.affiliationTex) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.affiliationTex);
    }
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.effectTex);

    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vao);
    this.scatter.dispose();
  }
}
