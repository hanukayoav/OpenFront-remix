import { describe, expect, it, vi } from "vitest";
import { BorderComputePass } from "../../../../src/client/render/gl/passes/BorderComputePass";
import { PointLightPass } from "../../../../src/client/render/gl/passes/PointLightPass";
import { RailroadPass } from "../../../../src/client/render/gl/passes/RailroadPass";
import { TerritoryPass } from "../../../../src/client/render/gl/passes/TerritoryPass";
import { UnitPass } from "../../../../src/client/render/gl/passes/UnitPass";
import { FALLOUT_BIT } from "../../../../src/client/render/gl/utils/TileCodec";
import type { UnitState } from "../../../../src/client/render/types";
import { UT_CITY, UT_WARSHIP } from "../../../../src/client/render/types";

function makeUnit(overrides: Partial<UnitState> = {}): UnitState {
  return {
    id: 1,
    unitType: UT_WARSHIP,
    ownerID: 2,
    lastOwnerID: null,
    pos: 12,
    lastPos: 12,
    isActive: true,
    reachedTarget: false,
    retreating: false,
    targetable: true,
    waitTicks: 0,
    markedForDeletion: false,
    health: null,
    underConstruction: false,
    targetUnitId: null,
    targetTile: null,
    troops: 0,
    missileTimerQueue: [],
    level: 1,
    veterancy: 0,
    hasTrainStation: false,
    trainType: null,
    loaded: null,
    constructionStartTick: null,
    ...overrides,
  };
}

describe("Deferred GPU upload & empty-pass skip regressions", () => {
  it("BorderComputePass defers relationTex upload into draw() and uploads only activeRows", () => {
    const texSubImage2D = vi.fn();
    const drawArrays = vi.fn();
    const gl = {
      TEXTURE0: 0x84c0,
      TEXTURE1: 0x84c1,
      TEXTURE_2D: 0x0de1,
      RED_INTEGER: 0x8d94,
      UNSIGNED_BYTE: 0x1401,
      FRAMEBUFFER: 0x8d40,
      BLEND: 0x0be2,
      TRIANGLES: 0x0004,
      activeTexture: vi.fn(),
      bindTexture: vi.fn(),
      texSubImage2D,
      bindFramebuffer: vi.fn(),
      viewport: vi.fn(),
      disable: vi.fn(),
      useProgram: vi.fn(),
      uniform2f: vi.fn(),
      uniform1ui: vi.fn(),
      uniform1i: vi.fn(),
      bindVertexArray: vi.fn(),
      drawArrays,
    };

    const pass = Object.create(
      BorderComputePass.prototype,
    ) as BorderComputePass;
    Object.assign(pass, {
      gl,
      settings: { mapOverlay: { highlightThicken: 1 } },
      mapW: 16,
      mapH: 16,
      program: {},
      vao: {},
      borderFbo: {},
      relationTex: {},
      _tileTex: {},
      uMapSize: {},
      uHighlightOwner: {},
      uHighlightThicken: {},
      highlightOwner: 0,
      globalDirty: false,
      pendingRelationsData: null,
      pendingRelationsSize: 0,
      pendingRelationsRows: 0,
      relationsDirty: false,
      lastUploadedRelationRows: 0,
      scatter: { count: 0, clear: vi.fn(), flush: vi.fn() },
    });

    const data = new Uint8Array(64 * 64);
    pass.updateRelations(data, 64, 10);
    pass.updateRelations(data, 64, 12);
    // Coalesced: zero synchronous GL uploads during worker tick dispatch
    expect(texSubImage2D).not.toHaveBeenCalled();

    pass.draw();
    expect(texSubImage2D).toHaveBeenCalledTimes(1);
    const call = texSubImage2D.mock.calls[0];
    expect(call[4]).toBe(64); // width
    expect(call[5]).toBe(12); // height = activeRows
    expect((call[8] as Uint8Array).length).toBe(64 * 12);
    expect(drawArrays).toHaveBeenCalledTimes(1);
  });

  it("PointLightPass skips packing and bufferSubData until draw() runs", () => {
    const bufferSubData = vi.fn();
    const drawArraysInstanced = vi.fn();
    const gl = {
      ARRAY_BUFFER: 0x8892,
      TRIANGLES: 0x0004,
      bindBuffer: vi.fn(),
      bufferSubData,
      useProgram: vi.fn(),
      uniformMatrix3fv: vi.fn(),
      uniform1f: vi.fn(),
      uniform1fv: vi.fn(),
      bindVertexArray: vi.fn(),
      drawArraysInstanced,
    };

    const pass = Object.create(PointLightPass.prototype) as PointLightPass;
    Object.assign(pass, {
      gl,
      settings: {
        lighting: { lightRadiusMultiplier: 1, falloffPower: 2 },
        lightConfigs: {},
      },
      mapW: 16,
      lightProg: {},
      uLightCam: {},
      uRadiusMultiplier: {},
      uRadiusArr: {},
      uIntensityArr: {},
      uFalloffPower: {},
      lightVao: {},
      lightBuf: {},
      lightData: new Float32Array(60),
      lightCount: 0,
      lightsDirty: false,
      lastUnitsRef: null,
      typeToIdx: new Map([[UT_CITY, 0]]),
      typeConfigs: [{ r: 1, g: 0.85, b: 0.5, radius: 18, intensity: 1.2 }],
      typeNames: [UT_CITY],
      radiusArr: new Float32Array(64),
      intensityArr: new Float32Array(64),
      paletteData: new Float32Array(64),
      smoothSegs: [],
      lastUnitsUpdateMs: 0,
      tickIntervalMs: 100,
    });

    const units = new Map<number, UnitState>([
      [1, makeUnit({ id: 1, unitType: UT_CITY, pos: 5 })],
    ]);
    pass.updateLights(units);
    expect(bufferSubData).not.toHaveBeenCalled();

    pass.draw(new Float32Array(9));
    expect(bufferSubData).toHaveBeenCalledTimes(1);
    expect(drawArraysInstanced).toHaveBeenCalledTimes(1);
    expect(drawArraysInstanced.mock.calls[0][3]).toBe(1);
  });

  it("UnitPass defers ground bufferSubData from updateUnits() to drawGround()", () => {
    const bufferSubData = vi.fn();
    const drawArraysInstanced = vi.fn();
    const gl = {
      ARRAY_BUFFER: 0x8892,
      TRIANGLES: 0x0004,
      TEXTURE0: 0x84c0,
      TEXTURE1: 0x84c1,
      TEXTURE2: 0x84c2,
      TEXTURE3: 0x84c3,
      TEXTURE_2D: 0x0de1,
      bindBuffer: vi.fn(),
      bufferSubData,
      useProgram: vi.fn(),
      uniformMatrix3fv: vi.fn(),
      uniform1f: vi.fn(),
      uniform1i: vi.fn(),
      uniform3f: vi.fn(),
      activeTexture: vi.fn(),
      bindTexture: vi.fn(),
      bindVertexArray: vi.fn(),
      drawArraysInstanced,
    };

    const buf = new ArrayBuffer(16 * 16);
    const pass = Object.create(UnitPass.prototype) as UnitPass;
    Object.assign(pass, {
      gl,
      settings: {
        unit: {
          unitSize: 1,
          flickerSpeed: 1,
          angryR: 1,
          angryG: 0,
          angryB: 0,
          hBombGlowScale: 1,
          hBombGlowR: 1,
          hBombGlowG: 1,
          hBombGlowB: 1,
          hBombGlowStrength: 1,
          hBombGlowInner: 0.5,
          untargetableAlpha: 0.5,
        },
      },
      program: {},
      uCamera: {},
      uTick: {},
      uTime: {},
      uUnitSize: {},
      uFlickerSpeed: {},
      uAngryColor: {},
      uAltView: {},
      uHBombGlowScale: {},
      uHBombGlowColor: {},
      uHBombGlowStrength: {},
      uHBombGlowInner: {},
      uUntargetableAlpha: {},
      affiliationTex: null,
      altView: false,
      groundVao: {},
      groundBuf: {
        buffer: {},
        float32: new Float32Array(buf),
        uint8: new Uint8Array(buf),
        ensureCapacity: vi.fn(),
      },
      groundCount: 0,
      groundDirty: false,
      missileVao: {},
      missileBuf: {
        buffer: {},
        float32: new Float32Array(16),
        uint8: new Uint8Array(64),
        ensureCapacity: vi.fn(),
      },
      missileCount: 0,
      missileDirty: false,
      smoothSegs: [],
      lastUnitsUpdateMs: 0,
      tickIntervalMs: 100,
      paletteTex: {},
      effectTex: {},
      atlasTex: {},
      frameTick: 0,
      lastGameTick: -1,
      startTime: 0,
      typeToAtlasCol: new Map([[UT_WARSHIP, 2]]),
      mapW: 16,
      localPlayerID: 0,
      friendlyOwners: new Set<number>(),
      structures: new Map(),
    });

    pass.updateUnits(new Map([[1, makeUnit()]]), 1);
    expect(bufferSubData).not.toHaveBeenCalled();

    pass.drawGround(new Float32Array(9));
    expect(bufferSubData).toHaveBeenCalledTimes(1);
    expect(drawArraysInstanced).toHaveBeenCalledTimes(1);

    // Second frame without new tick does not re-upload
    pass.drawGround(new Float32Array(9));
    expect(bufferSubData).toHaveBeenCalledTimes(1);
    expect(drawArraysInstanced).toHaveBeenCalledTimes(2);
  });

  it("TerritoryPass tracks exact falloutTileCount across setLiveRef and drip buckets", () => {
    const pass = Object.create(TerritoryPass.prototype) as TerritoryPass;
    Object.assign(pass, {
      mapW: 4,
      mapH: 4,
      cpuTileState: new Uint16Array(16),
      tilesDirty: false,
      falloutTouched: false,
      falloutTileCount: 0,
      fullUploadPending: false,
      scatter: { clear: vi.fn(), push: vi.fn() },
      borderPatchConsumer: null,
      nBuckets: 1,
      dripBuckets: [[]],
      currentBucket: 0,
    });

    const tiles = new Uint16Array(16);
    pass.setLiveRef(tiles);
    expect(pass.hasFallout()).toBe(false);
    expect(pass.consumeFalloutTouched()).toBe(false);

    // Add fallout to 2 tiles via delta
    tiles[3] = FALLOUT_BIT | 1;
    tiles[7] = FALLOUT_BIT | 2;
    pass.applyLiveDelta(tiles, [3, 7]);
    pass.drainDripBucket();
    expect(pass.hasFallout()).toBe(true);
    expect(pass.consumeFalloutTouched()).toBe(true);

    // Clear fallout on both tiles
    tiles[3] = 1;
    tiles[7] = 2;
    pass.applyLiveDelta(tiles, [3, 7]);
    pass.flushAllDripBuckets();
    expect(pass.hasFallout()).toBe(false);
    expect(pass.consumeFalloutTouched()).toBe(true);
  });

  it("RailroadPass skips drawArrays when no railroads or ghost tiles exist", () => {
    const drawArrays = vi.fn();
    const gl = {
      TEXTURE0: 0x84c0,
      TEXTURE1: 0x84c1,
      TEXTURE2: 0x84c2,
      TEXTURE3: 0x84c3,
      TEXTURE4: 0x84c4,
      TEXTURE_2D: 0x0de1,
      RED_INTEGER: 0x8d94,
      UNSIGNED_BYTE: 0x1401,
      TRIANGLES: 0x0004,
      activeTexture: vi.fn(),
      bindTexture: vi.fn(),
      texSubImage2D: vi.fn(),
      useProgram: vi.fn(),
      uniformMatrix3fv: vi.fn(),
      uniform2f: vi.fn(),
      uniform1f: vi.fn(),
      uniform3f: vi.fn(),
      bindVertexArray: vi.fn(),
      drawArrays,
    };

    const pass = Object.create(RailroadPass.prototype) as RailroadPass;
    Object.assign(pass, {
      gl,
      mapW: 8,
      mapH: 8,
      settings: {
        railroad: {
          railMinZoom: 1,
          railFadeRange: 0,
          railDetailZoom: 2,
          railAlpha: 1,
          railThickness: 1,
        },
      },
      program: {},
      railroadTex: {},
      ghostRailTex: {},
      tileTex: {},
      paletteTex: {},
      terrainTex: {},
      vao: {},
      uCamera: {},
      uMapSize: {},
      uZoom: {},
      uRailDetailZoom: {},
      uRailAlpha: {},
      uRailFade: {},
      uRailThickness: {},
      uGhostOwnerID: {},
      uLocalPlayerID: {},
      uLocalRailColor: {},
      liveRailroadRef: null,
      railroadDirty: false,
      hasRailroads: false,
      ghostTiles: new Map<number, number>(),
      ghostOps: [],
      ghostOwnerID: 0,
      localPlayerID: 0,
      localRailColor: [0.75, 0.75, 0.75],
    });

    pass.draw(new Float32Array(9), 2);
    expect(drawArrays).not.toHaveBeenCalled();

    const state = new Uint8Array(64);
    state[5] = 1;
    pass.uploadRailroadState(state);
    pass.draw(new Float32Array(9), 2);
    expect(drawArrays).toHaveBeenCalledTimes(1);
  });
});
