/**
 * WebGL2 context acquisition that demands a GPU-accelerated context.
 *
 * Software-rendered WebGL (SwiftShader/llvmpipe — hardware acceleration off,
 * blocklisted driver, or a locked-down machine) runs the game at ~1fps, which
 * is unplayable. `failIfMajorPerformanceCaveat: true` forces a real GPU
 * context: Chrome returns null instead of silently handing back a software
 * context. We branch on that to gate the user with an actionable message
 * rather than running at 1fps.
 */

import type { WebGLGateStatus } from "../../components/WebGLGate";
import { getPaletteSize } from "./utils/ColorUtils";

export type GLResult =
  | { gl: WebGL2RenderingContext; status: "ok" }
  | {
      gl: WebGL2RenderingContext;
      status: "limited";
      renderer: string;
      maxTextureSize: number;
    }
  | { gl: null; status: "software" | "unsupported"; renderer: string };

export type GLCompatibilityCheck =
  | { ok: true; status: "ok" }
  | {
      ok: true;
      status: "limited";
      renderer: string;
      maxTextureSize: number;
    }
  | { ok: false; status: "software" | "unsupported"; renderer: string };

export interface ShowGLGateOptions {
  onBack?: () => void;
  backLabel?: string;
}

/**
 * Exact WebGL2 context attributes required by MapRenderer. Shared between
 * renderer construction and pre-setup compatibility probing so both enforce
 * identical requirements.
 */
export const MAP_RENDERER_GL_ATTRS: Readonly<WebGLContextAttributes> = {
  alpha: false,
  antialias: false,
  powerPreference: "high-performance",
};

// The renderer unconditionally allocates a PALETTE_SIZE-wide (4096) palette
// texture, so a context whose MAX_TEXTURE_SIZE is below that renders wrong:
// the oversized texImage2D calls fail silently and territory/map areas come
// out black (#4357). In practice this means fingerprinting protection —
// privacy.resistFingerprinting (on by default in LibreWolf, opt-in in
// Firefox) caps MAX_TEXTURE_SIZE at 2048. "limited" still returns the
// context: the player is warned with fix instructions but may continue.
const REQUIRED_TEXTURE_SIZE = getPaletteSize();

// Renderer strings reported by software WebGL backends. Mirrors the detection
// in utilities/Diagnostic.ts.
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|software/i;

/** Read the unmasked GPU renderer string, or "unknown" if unavailable. */
function readRenderer(gl: WebGL2RenderingContext): string {
  const dbg = gl.getExtension("WEBGL_debug_renderer_info");
  return dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : "unknown";
}

/**
 * Acquire a GPU-accelerated WebGL2 context on `canvas`.
 *
 * @param attrs Context attributes to merge with the mandatory
 *   `failIfMajorPerformanceCaveat: true`. A second `getContext("webgl2")`
 *   call on the same canvas returns the already-created context (ignoring
 *   attrs), so these must be the attributes the renderer wants.
 */
export function initGL(
  canvas: HTMLCanvasElement,
  attrs: WebGLContextAttributes = {},
): GLResult {
  // 1. demand a GPU-accelerated context
  const accel = canvas.getContext("webgl2", {
    ...attrs,
    failIfMajorPerformanceCaveat: true,
  });
  if (accel) {
    // failIfMajorPerformanceCaveat does NOT reliably reject a software context
    // when hardware acceleration is turned off in browser settings (as opposed
    // to a blocklisted driver) — Chrome still hands back a SwiftShader context.
    // So inspect the renderer and gate if it's software; the game is unplayable
    // (~1fps) on it either way.
    const renderer = readRenderer(accel);
    if (SOFTWARE_RENDERER.test(renderer)) {
      return { gl: null, status: "software", renderer };
    }
    // Fingerprinting protection caps texture sizes on an otherwise
    // hardware-accelerated context; the map renders with black areas (#4357).
    const maxTextureSize = Number(accel.getParameter(accel.MAX_TEXTURE_SIZE));
    if (maxTextureSize < REQUIRED_TEXTURE_SIZE) {
      return { gl: accel, status: "limited", renderer, maxTextureSize };
    }
    return { gl: accel, status: "ok" };
  }

  // 2. probe what's actually available. A canvas locks to the first context
  // that *succeeds*; the failed (null) call above does NOT lock it, but we use
  // a throwaway canvas here regardless to avoid any chance of context lock-in.
  const probe = document.createElement("canvas").getContext("webgl2");
  if (!probe) return { gl: null, status: "unsupported", renderer: "" };

  // WebGL2 exists but couldn't be obtained accelerated → treat as software.
  const renderer = readRenderer(probe);
  probe.getExtension("WEBGL_lose_context")?.loseContext();
  return { gl: null, status: "software", renderer };
}

/**
 * Preflight check using the renderer's exact WebGL2 requirements so players
 * learn immediately if their browser lacks GPU-accelerated WebGL2 before
 * spending time configuring a match. Releases the throwaway context right away.
 */
export function probeGLSupport(): GLCompatibilityCheck {
  const canvas = document.createElement("canvas");
  const res = initGL(canvas, MAP_RENDERER_GL_ATTRS);
  if (res.gl) {
    res.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
  if (res.status === "ok") {
    return { ok: true, status: "ok" };
  }
  if (res.status === "limited") {
    return {
      ok: true,
      status: "limited",
      renderer: res.renderer,
      maxTextureSize: res.maxTextureSize,
    };
  }
  return { ok: false, status: res.status, renderer: res.renderer };
}

/**
 * Check WebGL2 compatibility before entering match setup. Returns true when
 * the renderer can run (including "limited", which warns at map start), or
 * false after tracking and displaying the WebGL gate.
 */
export function ensureGLCompatible(options?: ShowGLGateOptions): boolean {
  const res = probeGLSupport();
  if (!res.ok) {
    trackGLInit(res.status, res.renderer);
    showGLGate(res.status, options);
    return false;
  }
  return true;
}

/**
 * Thrown by the renderer when a GPU-accelerated WebGL2 context can't be
 * obtained. Carries the detected status + renderer so the caller can gate the
 * user and log the outcome.
 */
export class GLUnavailableError extends Error {
  constructor(
    readonly glStatus: "software" | "unsupported",
    readonly renderer: string,
  ) {
    super(`WebGL2 unavailable: ${glStatus}`);
    this.name = "GLUnavailableError";
  }
}

/**
 * Report the WebGL2 GPU-init outcome to analytics (Google Tag). Fires on every
 * session so we can size the share of users on a software or missing WebGL2
 * context. `renderer` is the unmasked GPU string for non-ok outcomes, empty
 * otherwise.
 */
export function trackGLInit(
  status: "ok" | "software" | "unsupported" | "limited",
  renderer: string,
  maxTextureSize?: number,
): void {
  window.gtag?.("event", "gl_init", {
    status,
    renderer: status === "ok" ? "" : renderer,
    ...(maxTextureSize !== undefined && {
      max_texture_size: maxTextureSize,
    }),
  });
}

/**
 * Show the full-screen WebGL gate (no GPU-accelerated context). The markup and
 * per-browser fix steps live in the <webgl-gate> Lit component, which is loaded
 * on demand — it's only ever needed in this failure case.
 */
export function showGLGate(
  status: WebGLGateStatus,
  options?: ShowGLGateOptions,
): void {
  const existing = document.querySelector("webgl-gate") as
    | (HTMLElement & {
        status: WebGLGateStatus;
        onBack?: () => void;
        backLabel?: string;
      })
    | null;
  if (existing) {
    existing.status = status;
    existing.onBack = options?.onBack;
    if (options?.backLabel) {
      existing.backLabel = options.backLabel;
    }
    return;
  }
  void import("../../components/WebGLGate").then(({ WebGLGate }) => {
    const current = document.querySelector("webgl-gate") as InstanceType<
      typeof WebGLGate
    > | null;
    if (current) {
      current.status = status;
      current.onBack = options?.onBack;
      if (options?.backLabel) {
        current.backLabel = options.backLabel;
      }
      return;
    }
    const gate = new WebGLGate();
    gate.status = status;
    gate.onBack = options?.onBack;
    if (options?.backLabel) {
      gate.backLabel = options.backLabel;
    }
    document.body.appendChild(gate);
  });
}
