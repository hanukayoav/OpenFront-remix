import {
  ensureGLCompatible,
  GLUnavailableError,
  initGL,
  MAP_RENDERER_GL_ATTRS,
  probeGLSupport,
  showGLGate,
} from "../../src/client/render/gl/initGL";

// WEBGL_debug_renderer_info.UNMASKED_RENDERER_WEBGL
const UNMASKED_RENDERER_WEBGL = 0x9246;
// GL_MAX_TEXTURE_SIZE
const MAX_TEXTURE_SIZE = 0x0d33;

// jsdom has no WebGL, so stand in a minimal fake context. When `renderer` is
// provided the fake exposes WEBGL_debug_renderer_info reporting it.
// `maxTextureSize` defaults to a typical desktop-GPU value.
function fakeContext(
  renderer?: string,
  maxTextureSize = 16384,
): WebGL2RenderingContext {
  return {
    MAX_TEXTURE_SIZE,
    getExtension: (name: string) =>
      name === "WEBGL_debug_renderer_info" && renderer !== undefined
        ? { UNMASKED_RENDERER_WEBGL }
        : null,
    getParameter: (param: number) =>
      param === UNMASKED_RENDERER_WEBGL
        ? renderer
        : param === MAX_TEXTURE_SIZE
          ? maxTextureSize
          : null,
  } as unknown as WebGL2RenderingContext;
}

// initGL distinguishes the accelerated request from the probe by the presence
// of failIfMajorPerformanceCaveat in the attrs, so the stub branches on it.
function stubGetContext(opts: {
  accelerated: WebGL2RenderingContext | null;
  probe: WebGL2RenderingContext | null;
}) {
  return vi
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockImplementation(((_type: string, attrs?: WebGLContextAttributes) =>
      attrs?.failIfMajorPerformanceCaveat
        ? opts.accelerated
        : opts.probe) as any);
}

describe("initGL", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns ok with the accelerated context when the renderer is hardware", () => {
    const accel = fakeContext("Apple M1");
    stubGetContext({ accelerated: accel, probe: fakeContext() });

    const res = initGL(document.createElement("canvas"));

    expect(res.status).toBe("ok");
    expect(res.gl).toBe(accel);
  });

  it("reports software when getContext returns a software renderer (accel off)", () => {
    // failIfMajorPerformanceCaveat doesn't reject SwiftShader when hardware
    // acceleration is disabled in settings, so a context is still returned.
    stubGetContext({
      accelerated: fakeContext("Google SwiftShader"),
      probe: null,
    });

    const res = initGL(document.createElement("canvas"));

    expect(res.status).toBe("software");
    expect(res.gl).toBeNull();
    if (res.status === "software") {
      expect(res.renderer).toBe("Google SwiftShader");
    }
  });

  it("requests the accelerated context with the caller's attrs plus the caveat flag", () => {
    const spy = stubGetContext({ accelerated: fakeContext(), probe: null });

    initGL(document.createElement("canvas"), {
      alpha: false,
      powerPreference: "high-performance",
    });

    expect(spy).toHaveBeenCalledWith("webgl2", {
      alpha: false,
      powerPreference: "high-performance",
      failIfMajorPerformanceCaveat: true,
    });
  });

  it("reports software with the unmasked renderer when only a non-accelerated context exists", () => {
    stubGetContext({ accelerated: null, probe: fakeContext("SwiftShader") });

    const res = initGL(document.createElement("canvas"));

    expect(res.status).toBe("software");
    expect(res.gl).toBeNull();
    if (res.status === "software") {
      expect(res.renderer).toBe("SwiftShader");
    }
  });

  it("reports software with an 'unknown' renderer when the debug extension is unavailable", () => {
    stubGetContext({ accelerated: null, probe: fakeContext() });

    const res = initGL(document.createElement("canvas"));

    expect(res.status).toBe("software");
    if (res.status === "software") {
      expect(res.renderer).toBe("unknown");
    }
  });

  it("reports limited (but still returns the context) when MAX_TEXTURE_SIZE is below the palette size", () => {
    // privacy.resistFingerprinting (LibreWolf default, Firefox opt-in) caps
    // MAX_TEXTURE_SIZE at 2048 on an otherwise hardware-accelerated context;
    // the 4096-wide palette texture then fails silently and the map renders
    // with black areas (#4357). The player is warned but may continue.
    const accel = fakeContext("AMD Radeon", 2048);
    stubGetContext({ accelerated: accel, probe: null });

    const res = initGL(document.createElement("canvas"));

    expect(res.status).toBe("limited");
    expect(res.gl).toBe(accel);
    if (res.status === "limited") {
      expect(res.renderer).toBe("AMD Radeon");
      expect(res.maxTextureSize).toBe(2048);
    }
  });

  it("returns ok when MAX_TEXTURE_SIZE is exactly the palette size", () => {
    const accel = fakeContext("Adreno 640", 4096);
    stubGetContext({ accelerated: accel, probe: null });

    const res = initGL(document.createElement("canvas"));

    expect(res.status).toBe("ok");
    expect(res.gl).toBe(accel);
  });

  it("reports software (not limited) when a software renderer also has capped textures", () => {
    stubGetContext({
      accelerated: fakeContext("Google SwiftShader", 2048),
      probe: null,
    });

    const res = initGL(document.createElement("canvas"));

    expect(res.status).toBe("software");
  });

  it("reports unsupported when no WebGL2 context can be created at all", () => {
    stubGetContext({ accelerated: null, probe: null });

    const res = initGL(document.createElement("canvas"));

    expect(res.status).toBe("unsupported");
    expect(res.gl).toBeNull();
  });
});

describe("GLUnavailableError", () => {
  it("is an Error carrying the status and renderer", () => {
    const err = new GLUnavailableError("software", "SwiftShader");

    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("GLUnavailableError");
    expect(err.glStatus).toBe("software");
    expect(err.renderer).toBe("SwiftShader");
  });
});

describe("probeGLSupport and WebGLGate recovery", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.querySelectorAll("webgl-gate").forEach((el) => el.remove());
  });

  it("probes with MapRenderer's exact WebGL2 attributes and releases the throwaway context", () => {
    const loseContext = vi.fn();
    const accel = {
      ...fakeContext("Apple M1"),
      getExtension: (name: string) =>
        name === "WEBGL_debug_renderer_info"
          ? { UNMASKED_RENDERER_WEBGL }
          : name === "WEBGL_lose_context"
            ? { loseContext }
            : null,
    } as unknown as WebGL2RenderingContext;
    const spy = stubGetContext({ accelerated: accel, probe: null });

    const res = probeGLSupport();

    expect(res).toEqual({ ok: true, status: "ok" });
    expect(spy).toHaveBeenCalledWith("webgl2", {
      ...MAP_RENDERER_GL_ATTRS,
      failIfMajorPerformanceCaveat: true,
    });
    expect(loseContext).toHaveBeenCalledTimes(1);
  });

  it("blocks setup early and provides a Back to Menu button when WebGL2 is software or unsupported", async () => {
    stubGetContext({ accelerated: null, probe: fakeContext("SwiftShader") });
    const onBack = vi.fn();

    const compatible = ensureGLCompatible({ onBack });
    expect(compatible).toBe(false);

    // Wait for dynamic import of WebGLGate and Lit render
    await vi.waitFor(() => {
      expect(document.querySelector("webgl-gate")).not.toBeNull();
    });
    const gate = document.querySelector("webgl-gate") as HTMLElement & {
      updateComplete?: Promise<boolean>;
    };
    await gate.updateComplete;

    expect(gate.textContent).toContain("Hardware acceleration is off");
    const backBtn = gate.querySelector(
      '[data-testid="webgl-gate-back"]',
    ) as HTMLButtonElement | null;
    expect(backBtn).not.toBeNull();
    expect(backBtn?.textContent?.trim()).toBe("Back to Menu");

    backBtn?.click();
    expect(document.querySelector("webgl-gate")).toBeNull();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("renders a dismissible Back to Menu button when showGLGate is called on unsupported WebGL2", async () => {
    const onBack = vi.fn();
    showGLGate("unsupported", { onBack });

    await vi.waitFor(() => {
      expect(document.querySelector("webgl-gate")).not.toBeNull();
    });
    const gate = document.querySelector("webgl-gate") as HTMLElement & {
      updateComplete?: Promise<boolean>;
    };
    await gate.updateComplete;

    expect(gate.textContent).toContain("WebGL2 not supported");
    const backBtn = gate.querySelector(
      '[data-testid="webgl-gate-back"]',
    ) as HTMLButtonElement | null;
    expect(backBtn).not.toBeNull();

    backBtn?.click();
    expect(document.querySelector("webgl-gate")).toBeNull();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("allows setup to proceed when WebGL2 is hardware-accelerated", () => {
    stubGetContext({ accelerated: fakeContext("NVIDIA RTX"), probe: null });

    expect(ensureGLCompatible()).toBe(true);
    expect(document.querySelector("webgl-gate")).toBeNull();
  });
});
