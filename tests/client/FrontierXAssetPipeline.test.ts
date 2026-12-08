import fs from "fs";
import { base64url } from "jose";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import "../../src/client/components/AvatarCustomizer";
import {
  AvatarCustomizer,
  FRONTIERX_LOADOUT_CHANGED_EVENT,
} from "../../src/client/components/AvatarCustomizer";
import {
  AvatarSystem,
  DEFAULT_AVATAR_CONFIG,
  loadAvatarConfig,
  saveAvatarConfig,
} from "../../src/client/graphics/engine/AvatarSystem";
import {
  FRONTIERX_EMBLEM_LIST,
  FRONTIERX_FRAME_LIST,
  FRONTIERX_MAP_ICONS,
  FRONTIERX_PALETTE_LIST,
  FRONTIERX_PATTERN_LIST,
  getAllFrontierXSvgAssetPaths,
  getFrontierXEmblemUrl,
  getFrontierXFrameUrl,
  getFrontierXIconUrl,
  getFrontierXPlayerPattern,
} from "../../src/core/assets/FrontierXAssets";
import { encodePatternGrid } from "../../src/core/assets/PatternEncoder";
import { PatternDataSchema } from "../../src/core/CosmeticSchemas";
import { PatternDecoder } from "../../src/core/PatternDecoder";
import {
  buildPublicAssetManifest,
  clearPublicAssetManifestCache,
  getProprietaryDir,
  getResourcesDir,
} from "../../src/server/PublicAssetManifest";
import {
  ALL_FRONTIERX_SVG_ASSETS,
  assertValidSvgXml,
  validateBrandingSvgAssets,
} from "../../src/server/SvgValidation";

describe("FrontierX Phase 2 Asset Pipeline and Original Art", () => {
  const rootDir = process.cwd();

  afterEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
    clearPublicAssetManifestCache();
  });

  it("verifies every registered FrontierX SVG icon, emblem, and frame exists and parses as strict XML", () => {
    const paths = getAllFrontierXSvgAssetPaths();
    expect(paths.length).toBe(
      Object.keys(FRONTIERX_MAP_ICONS).length +
        FRONTIERX_EMBLEM_LIST.length +
        FRONTIERX_FRAME_LIST.length,
    );

    const parser = new DOMParser();
    for (const relPath of paths) {
      const fullPath = path.join(rootDir, "resources", relPath);
      expect(fs.existsSync(fullPath), `Missing SVG asset: ${relPath}`).toBe(
        true,
      );
      const xml = fs.readFileSync(fullPath, "utf8");
      assertValidSvgXml(xml, relPath);
      const doc = parser.parseFromString(xml, "image/svg+xml");
      expect(doc.querySelector("parsererror")).toBeNull();
      expect(doc.documentElement.tagName.toLowerCase()).toBe("svg");
    }

    validateBrandingSvgAssets([
      getResourcesDir(rootDir),
      getProprietaryDir(rootDir),
    ]);
    expect(ALL_FRONTIERX_SVG_ASSETS.length).toBeGreaterThanOrEqual(
      paths.length + 3,
    );
  });

  it("resolves typed URLs cleanly for icons, emblems, and frames", () => {
    expect(getFrontierXIconUrl("expansion")).toContain(
      "frontierx/icons/expansion.svg",
    );
    expect(getFrontierXIconUrl("truceBroken")).toContain(
      "frontierx/icons/truce-broken.svg",
    );
    expect(getFrontierXEmblemUrl("aegisCrest")).toContain(
      "frontierx/emblems/aegis-crest.svg",
    );
    expect(getFrontierXFrameUrl("commandBrass")).toContain(
      "frontierx/frames/frame-command-brass.svg",
    );
  });

  it("hashes all frontierx assets inside PublicAssetManifest", () => {
    const manifest = buildPublicAssetManifest([
      getResourcesDir(rootDir),
      getProprietaryDir(rootDir),
    ]);
    for (const relPath of getAllFrontierXSvgAssetPaths()) {
      expect(
        manifest[relPath],
        `Missing hashed manifest entry for ${relPath}`,
      ).toMatch(/^\/_assets\/frontierx\/.+\.[a-f0-9]{12}\.svg$/);
    }
  });

  it("encodes and decodes FrontierX territory patterns cleanly against PatternDataSchema", () => {
    const sampleGrid = ["#.#.", ".#.#", "#.#.", ".#.#"];
    const encoded = encodePatternGrid(sampleGrid, 0);
    expect(PatternDataSchema.safeParse(encoded).success).toBe(true);

    const decoder = new PatternDecoder(
      { name: "sample", patternData: encoded },
      base64url.decode,
    );
    expect(decoder.width).toBe(4);
    expect(decoder.height).toBe(4);
    expect(decoder.scale).toBe(0);
    expect(decoder.isPrimary(0, 0)).toBe(false);
    expect(decoder.isPrimary(1, 0)).toBe(true);
    expect(decoder.isPrimary(0, 1)).toBe(true);
    expect(decoder.isPrimary(1, 1)).toBe(false);

    for (const pattern of FRONTIERX_PATTERN_LIST) {
      expect(
        PatternDataSchema.safeParse(pattern.patternData).success,
        `Pattern ${pattern.id} failed PatternDataSchema validation`,
      ).toBe(true);

      for (const palette of FRONTIERX_PALETTE_LIST) {
        const resolved = getFrontierXPlayerPattern(pattern.id, palette.id);
        expect(resolved.name).toBe(pattern.name);
        expect(resolved.colorPalette?.primaryColor).toBe(palette.primaryColor);
        expect(resolved.colorPalette?.secondaryColor).toBe(
          palette.secondaryColor,
        );
      }
    }
  });

  it("verifies status-atlas.png exists as a valid PNG matching metadata dimensions", () => {
    const metaPath = path.join(
      rootDir,
      "resources/atlases/status-atlas-meta.json",
    );
    const pngPath = path.join(rootDir, "resources/atlases/status-atlas.png");
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as {
      width: number;
      height: number;
    };
    const buf = fs.readFileSync(pngPath);
    expect(buf.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    expect(width).toBe(meta.width);
    expect(height).toBe(meta.height);
  });

  it("persists FrontierX emblem, frame, and pattern config safely with legacy fallback", () => {
    localStorage.setItem(
      "openfront_avatar_customization",
      JSON.stringify({
        skinTone: "#fed7aa",
        shirtColor: "#ef4444",
        hairColor: "#18181b",
        emblemId: "invalid_emblem",
        frameId: "invalid_frame",
      }),
    );

    const migrated = loadAvatarConfig();
    expect(migrated.shirtColor).toBe("#ef4444");
    expect(migrated.emblemId).toBe(DEFAULT_AVATAR_CONFIG.emblemId);
    expect(migrated.frameId).toBe(DEFAULT_AVATAR_CONFIG.frameId);
    expect(migrated.patternId).toBe(DEFAULT_AVATAR_CONFIG.patternId);

    const system = new AvatarSystem();
    system.setConfig({
      emblemId: "solarApex",
      frameId: "commandBrass",
      patternId: "bastion_plate",
      paletteId: "command_brass",
    });

    const reloaded = loadAvatarConfig();
    expect(reloaded.emblemId).toBe("solarApex");
    expect(reloaded.frameId).toBe("commandBrass");
    expect(reloaded.patternId).toBe("bastion_plate");
    expect(reloaded.paletteId).toBe("command_brass");
  });

  it("allows selecting FrontierX emblems, frames, and patterns in AvatarCustomizer", async () => {
    saveAvatarConfig({ ...DEFAULT_AVATAR_CONFIG });
    const el = new AvatarCustomizer();
    document.body.appendChild(el);
    await el.updateComplete;

    let loadoutEvents = 0;
    const onLoadout = () => {
      loadoutEvents++;
    };
    window.addEventListener(FRONTIERX_LOADOUT_CHANGED_EVENT, onLoadout);

    try {
      const insigniaTab = Array.from(el.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Emblem, Frame & Pattern"),
      );
      expect(insigniaTab).toBeDefined();
      insigniaTab!.click();
      await el.updateComplete;

      const solarBtn = el.querySelector<HTMLButtonElement>(
        'button[aria-label="Solar Apex"]',
      );
      expect(solarBtn).not.toBeNull();
      solarBtn!.click();
      await el.updateComplete;

      const brassFrameBtn = el.querySelector<HTMLButtonElement>(
        'button[aria-label="Command Brass"]',
      );
      expect(brassFrameBtn).not.toBeNull();
      brassFrameBtn!.click();
      await el.updateComplete;

      expect(loadoutEvents).toBeGreaterThanOrEqual(2);
      const saved = loadAvatarConfig();
      expect(saved.emblemId).toBe("solarApex");
      expect(saved.frameId).toBe("commandBrass");
    } finally {
      window.removeEventListener(FRONTIERX_LOADOUT_CHANGED_EVENT, onLoadout);
    }
  });
});
