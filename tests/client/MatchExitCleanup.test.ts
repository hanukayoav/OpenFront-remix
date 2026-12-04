/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { DualLayerEngine } from "../../src/client/graphics/engine/DualLayerEngine";
import { GameRenderer } from "../../src/client/hud/GameRenderer";
import { RadialMenu } from "../../src/client/hud/layers/RadialMenu";
import { MultiTabDetector } from "../../src/client/MultiTabDetector";
import { MapRenderer } from "../../src/client/render/gl/MapRenderer";
import {
  GoToPositionEvent,
  TransformHandler,
} from "../../src/client/TransformHandler";
import { EventBus } from "../../src/core/EventBus";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.body.innerHTML = "";
  document.head.innerHTML = "";
});

describe("Match exit cleanup regressions", () => {
  it("RadialMenu.destroy() removes menu container, tooltip, style tag, and resize listener", () => {
    const eventBus = new EventBus();
    const removeSpy = vi.spyOn(window, "removeEventListener");

    const menu = new RadialMenu(
      eventBus,
      { id: "root", name: "root", disabled: () => false, subMenu: () => [] },
      {
        disabled: () => false,
        action: () => {},
      },
      { tooltipStyle: ".custom-test-marker { color: red; }" },
    );

    menu.init();
    expect(
      document.body.querySelectorAll(".radial-menu-container").length,
    ).toBe(1);
    expect(document.body.querySelectorAll(".radial-tooltip").length).toBe(1);
    expect(
      Array.from(document.head.querySelectorAll("style")).some((s) =>
        s.textContent?.includes(".custom-test-marker"),
      ),
    ).toBe(true);

    menu.destroy();
    expect(
      document.body.querySelectorAll(".radial-menu-container").length,
    ).toBe(0);
    expect(document.body.querySelectorAll(".radial-tooltip").length).toBe(0);
    expect(
      Array.from(document.head.querySelectorAll("style")).some((s) =>
        s.textContent?.includes(".custom-test-marker"),
      ),
    ).toBe(false);
    expect(removeSpy).toHaveBeenCalledWith("resize", expect.any(Function));

    // Idempotent second call
    expect(() => menu.destroy()).not.toThrow();
  });

  it("TransformHandler.destroy() cancels active goTo camera intervals", () => {
    vi.useFakeTimers();
    const eventBus = new EventBus();
    const canvas = document.createElement("div");
    canvas.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 800,
        height: 600,
        right: 800,
        bottom: 600,
        x: 0,
        y: 0,
        toJSON: () => {},
      }) as DOMRect;

    const fakeGame = {
      width: () => 2000,
      height: () => 1000,
      myPlayer: () => null,
    } as never;

    const handler = new TransformHandler(fakeGame, eventBus, canvas);
    eventBus.emit(new GoToPositionEvent(1500, 800));

    expect(vi.getTimerCount()).toBe(1);
    handler.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("MultiTabDetector.stopMonitoring() removes the exact registered window listeners", () => {
    const added = new Map<string, EventListenerOrEventListenerObject>();
    const removed = new Map<string, EventListenerOrEventListenerObject>();

    vi.spyOn(window, "addEventListener").mockImplementation(
      (type, listener) => {
        added.set(type, listener);
      },
    );
    vi.spyOn(window, "removeEventListener").mockImplementation(
      (type, listener) => {
        removed.set(type, listener);
      },
    );

    const detector = new MultiTabDetector();
    detector.startMonitoring(() => {});
    detector.stopMonitoring();

    expect(added.get("storage")).toBeDefined();
    expect(removed.get("storage")).toBe(added.get("storage"));
    expect(added.get("beforeunload")).toBeDefined();
    expect(removed.get("beforeunload")).toBe(added.get("beforeunload"));
  });

  it("MapRenderer.dispose() closes stored ImageBitmaps and clears layer state", () => {
    const closeA = vi.fn();
    const closeB = vi.fn();
    const fakeCanvas = {
      removeEventListener: vi.fn(),
    };
    const fakeRenderer = {
      dispose: vi.fn(),
    };
    const fakeResizeObs = {
      disconnect: vi.fn(),
    };

    interface MapRendererInternals {
      canvas: typeof fakeCanvas;
      renderer: typeof fakeRenderer | null;
      resizeObs: typeof fakeResizeObs | null;
      storedLayers: unknown[];
      storedLayerImages: Map<string, { close: () => void }>;
      layerVisibility: Map<string, boolean>;
      layerDestroyedMasks: Map<string, Uint8Array>;
      handleContextLost: () => void;
      handleContextRestored: () => void;
      dispose: () => void;
    }

    const instance = Object.create(
      MapRenderer.prototype,
    ) as MapRendererInternals;

    instance.canvas = fakeCanvas;
    instance.renderer = fakeRenderer;
    instance.resizeObs = fakeResizeObs;
    instance.storedLayers = [{ id: "layer-a" }];
    instance.storedLayerImages = new Map([
      ["layer-a", { close: closeA }],
      ["layer-b", { close: closeB }],
    ]);
    instance.layerVisibility = new Map([["layer-a", true]]);
    instance.layerDestroyedMasks = new Map([["layer-a", new Uint8Array(16)]]);
    instance.handleContextLost = () => {};
    instance.handleContextRestored = () => {};

    instance.dispose();

    expect(closeA).toHaveBeenCalledTimes(1);
    expect(closeB).toHaveBeenCalledTimes(1);
    expect(instance.storedLayerImages.size).toBe(0);
    expect(instance.storedLayers).toHaveLength(0);
    expect(instance.layerVisibility.size).toBe(0);
    expect(instance.layerDestroyedMasks.size).toBe(0);
    expect(fakeRenderer.dispose).toHaveBeenCalledTimes(1);
    expect(fakeResizeObs.disconnect).toHaveBeenCalledTimes(1);
  });

  it("DualLayerEngine.destroy() zeroes 2D canvas backing stores and clears entity collections", () => {
    const fakeCtx = new Proxy(
      {
        measureText: () => ({ width: 0 }),
        createRadialGradient: () => ({ addColorStop: vi.fn() }),
        createLinearGradient: () => ({ addColorStop: vi.fn() }),
      },
      {
        get(target, prop) {
          if (prop in target) {
            return target[prop as keyof typeof target];
          }
          return vi.fn();
        },
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      fakeCtx as unknown as CanvasRenderingContext2D,
    );

    const container = document.createElement("div");
    document.body.appendChild(container);

    const engine = new DualLayerEngine({
      container,
      width: 640,
      height: 360,
      devicePixelRatio: 1,
    });
    engine.setUnits([
      {
        id: 1,
        type: "Infantry",
        x: 10,
        y: 10,
        color: "#fff",
        troops: 100,
        isActive: true,
      },
    ]);
    expect(engine.staticCanvas.width).toBe(640);
    expect(engine.dynamicCanvas.height).toBe(360);

    engine.destroy();

    expect(engine.staticCanvas.width).toBe(0);
    expect(engine.staticCanvas.height).toBe(0);
    expect(engine.dynamicCanvas.width).toBe(0);
    expect(engine.dynamicCanvas.height).toBe(0);
    expect(container.querySelectorAll("canvas").length).toBe(0);
  });

  it("GameRenderer.destroy() destroys transformHandler, all layers, and resize listener", () => {
    const destroyTransform = vi.fn();
    const destroyLayer = vi.fn();
    const disposeLayer = vi.fn();

    const transformHandler = {
      destroy: destroyTransform,
      updateCanvasBoundingRect: vi.fn(),
      centerAll: vi.fn(),
    } as unknown as TransformHandler;

    const renderer = new GameRenderer(
      transformHandler,
      {
        attackRatio: 20,
        ghostStructure: null,
        rocketDirectionUp: true,
        upgradeMultiplier: 1,
      },
      [{ destroy: destroyLayer }, { dispose: disposeLayer }],
      { updateTickLayerMetrics: vi.fn() } as never,
    );

    const removeSpy = vi.spyOn(window, "removeEventListener");
    renderer.initialize();
    renderer.destroy();

    expect(destroyTransform).toHaveBeenCalledTimes(1);
    expect(destroyLayer).toHaveBeenCalledTimes(1);
    expect(disposeLayer).toHaveBeenCalledTimes(1);
    expect(removeSpy).toHaveBeenCalledWith("resize", expect.any(Function));

    // Second destroy should be a safe no-op (layers already cleared)
    renderer.destroy();
    expect(destroyLayer).toHaveBeenCalledTimes(1);
    expect(disposeLayer).toHaveBeenCalledTimes(1);
  });
});
