/**
 * FrontierX Reusable Asset Pipeline and Registry
 *
 * Central typed manifest for original FrontierX map icons, commander emblems,
 * cosmetic avatar frames, territory patterns, and Aegis Command colour palettes.
 * Adding a new asset requires registering a single entry here and placing the
 * corresponding file under resources/frontierx/.
 */

import { assetUrl } from "../AssetUrls";
import type { ColorPalette } from "../CosmeticSchemas";
import type { PlayerPattern } from "../Schemas";
import { encodePatternGrid } from "./PatternEncoder";

export type FrontierXAssetCategory = "icon" | "emblem" | "frame";

export type FrontierXRarity = "common" | "uncommon" | "rare" | "epic";

export interface FrontierXSvgAssetEntry<TId extends string = string> {
  readonly id: TId;
  readonly label: string;
  readonly category: FrontierXAssetCategory;
  readonly path: string;
  readonly rarity?: FrontierXRarity;
  readonly accentColor?: string;
}

export const FRONTIERX_MAP_ICONS = {
  expansion: {
    id: "expansion",
    label: "Expansion Assault",
    category: "icon",
    path: "frontierx/icons/expansion.svg",
  },
  navalTransport: {
    id: "navalTransport",
    label: "Naval Transport",
    category: "icon",
    path: "frontierx/icons/naval-transport.svg",
  },
  alliance: {
    id: "alliance",
    label: "Active Alliance",
    category: "icon",
    path: "frontierx/icons/alliance.svg",
  },
  allianceRequest: {
    id: "allianceRequest",
    label: "Alliance Request",
    category: "icon",
    path: "frontierx/icons/alliance-request.svg",
  },
  allianceFaded: {
    id: "allianceFaded",
    label: "Expiring Alliance",
    category: "icon",
    path: "frontierx/icons/alliance-faded.svg",
  },
  truceBroken: {
    id: "truceBroken",
    label: "Truce Broken",
    category: "icon",
    path: "frontierx/icons/truce-broken.svg",
  },
  capitalCrown: {
    id: "capitalCrown",
    label: "Capital Sovereign",
    category: "icon",
    path: "frontierx/icons/capital-crown.svg",
  },
  targetLock: {
    id: "targetLock",
    label: "Target Lock",
    category: "icon",
    path: "frontierx/icons/target-lock.svg",
  },
  embargo: {
    id: "embargo",
    label: "Trade Embargo",
    category: "icon",
    path: "frontierx/icons/embargo.svg",
  },
} as const satisfies Record<string, FrontierXSvgAssetEntry>;

export type FrontierXMapIconId = keyof typeof FRONTIERX_MAP_ICONS;

export const FRONTIERX_EMBLEMS = {
  aegisCrest: {
    id: "aegisCrest",
    label: "Aegis Crest",
    category: "emblem",
    path: "frontierx/emblems/aegis-crest.svg",
    rarity: "epic",
    accentColor: "#00c8ff",
  },
  orbitalStar: {
    id: "orbitalStar",
    label: "Orbital Star",
    category: "emblem",
    path: "frontierx/emblems/orbital-star.svg",
    rarity: "rare",
    accentColor: "#7cd6ff",
  },
  ironBastion: {
    id: "ironBastion",
    label: "Iron Bastion",
    category: "emblem",
    path: "frontierx/emblems/iron-bastion.svg",
    rarity: "uncommon",
    accentColor: "#0084d1",
  },
  vanguardWings: {
    id: "vanguardWings",
    label: "Vanguard Wings",
    category: "emblem",
    path: "frontierx/emblems/vanguard-wings.svg",
    rarity: "rare",
    accentColor: "#00c8ff",
  },
  tridentFleet: {
    id: "tridentFleet",
    label: "Trident Fleet",
    category: "emblem",
    path: "frontierx/emblems/trident-fleet.svg",
    rarity: "uncommon",
    accentColor: "#1ca0ec",
  },
  solarApex: {
    id: "solarApex",
    label: "Solar Apex",
    category: "emblem",
    path: "frontierx/emblems/solar-apex.svg",
    rarity: "epic",
    accentColor: "#f5b942",
  },
} as const satisfies Record<string, FrontierXSvgAssetEntry>;

export type FrontierXEmblemId = keyof typeof FRONTIERX_EMBLEMS;

export const FRONTIERX_FRAMES = {
  none: {
    id: "none",
    label: "Standard Ring",
    category: "frame",
    path: "frontierx/frames/frame-none.svg",
    rarity: "common",
    accentColor: "#7d95b3",
  },
  aegisCyan: {
    id: "aegisCyan",
    label: "Aegis Cyan",
    category: "frame",
    path: "frontierx/frames/frame-aegis-cyan.svg",
    rarity: "rare",
    accentColor: "#00c8ff",
  },
  commandBrass: {
    id: "commandBrass",
    label: "Command Brass",
    category: "frame",
    path: "frontierx/frames/frame-command-brass.svg",
    rarity: "epic",
    accentColor: "#f5b942",
  },
  obsidianHex: {
    id: "obsidianHex",
    label: "Obsidian Hex",
    category: "frame",
    path: "frontierx/frames/frame-obsidian-hex.svg",
    rarity: "uncommon",
    accentColor: "#0084d1",
  },
  vanguardDual: {
    id: "vanguardDual",
    label: "Vanguard Prestige",
    category: "frame",
    path: "frontierx/frames/frame-vanguard-dual.svg",
    rarity: "epic",
    accentColor: "#f5b942",
  },
} as const satisfies Record<string, FrontierXSvgAssetEntry>;

export type FrontierXFrameId = keyof typeof FRONTIERX_FRAMES;

export interface FrontierXColorPaletteEntry extends ColorPalette {
  readonly id: FrontierXPaletteId;
  readonly label: string;
}

export const FRONTIERX_COLOR_PALETTES = {
  aegis_cyan: {
    id: "aegis_cyan",
    name: "aegis_cyan",
    label: "Aegis Cyan",
    primaryColor: "#0b1626",
    secondaryColor: "#00c8ff",
  },
  command_brass: {
    id: "command_brass",
    name: "command_brass",
    label: "Command Brass",
    primaryColor: "#0b1626",
    secondaryColor: "#f5b942",
  },
  obsidian_steel: {
    id: "obsidian_steel",
    name: "obsidian_steel",
    label: "Obsidian Steel",
    primaryColor: "#060d18",
    secondaryColor: "#3fa9f5",
  },
  vanguard_crimson: {
    id: "vanguard_crimson",
    name: "vanguard_crimson",
    label: "Vanguard Crimson",
    primaryColor: "#14101c",
    secondaryColor: "#ef4444",
  },
} as const;

export type FrontierXPaletteId = keyof typeof FRONTIERX_COLOR_PALETTES;

export interface FrontierXPatternEntry {
  readonly id: FrontierXPatternId;
  readonly name: FrontierXPatternId;
  readonly label: string;
  readonly rarity: FrontierXRarity;
  readonly defaultPalette: FrontierXPaletteId;
  readonly patternData: string;
}

export const FRONTIERX_TERRITORY_PATTERNS = {
  aegis_hex: {
    id: "aegis_hex",
    name: "aegis_hex",
    label: "Aegis Hex",
    rarity: "rare",
    defaultPalette: "aegis_cyan",
    patternData: encodePatternGrid(
      [
        "..####..",
        ".#....#.",
        "#......#",
        "#......#",
        ".#....#.",
        "..####..",
        "#......#",
        "#......#",
      ],
      1,
    ),
  },
  frontier_chevron: {
    id: "frontier_chevron",
    name: "frontier_chevron",
    label: "Frontier Chevron",
    rarity: "uncommon",
    defaultPalette: "aegis_cyan",
    patternData: encodePatternGrid(
      [
        "...##...",
        "..####..",
        ".##..##.",
        "##....##",
        "#......#",
        "........",
        "...##...",
        "..####..",
      ],
      1,
    ),
  },
  orbital_grid: {
    id: "orbital_grid",
    name: "orbital_grid",
    label: "Orbital Grid",
    rarity: "common",
    defaultPalette: "obsidian_steel",
    patternData: encodePatternGrid(
      [
        "########",
        "#......#",
        "#..##..#",
        "#..##..#",
        "#......#",
        "#......#",
        "#......#",
        "#......#",
      ],
      1,
    ),
  },
  bastion_plate: {
    id: "bastion_plate",
    name: "bastion_plate",
    label: "Bastion Plate",
    rarity: "rare",
    defaultPalette: "command_brass",
    patternData: encodePatternGrid(
      [
        "######..",
        "#....#..",
        "#....#..",
        "######..",
        "..######",
        "..#....#",
        "..#....#",
        "..######",
      ],
      1,
    ),
  },
  meridian_stripe: {
    id: "meridian_stripe",
    name: "meridian_stripe",
    label: "Meridian Stripe",
    rarity: "common",
    defaultPalette: "command_brass",
    patternData: encodePatternGrid(
      [
        "##......",
        ".##.....",
        "..##....",
        "...##...",
        "....##..",
        ".....##.",
        "......##",
        "#......#",
      ],
      1,
    ),
  },
  vanguard_cross: {
    id: "vanguard_cross",
    name: "vanguard_cross",
    label: "Vanguard Cross",
    rarity: "epic",
    defaultPalette: "vanguard_crimson",
    patternData: encodePatternGrid(
      [
        "#......#",
        ".#....#.",
        "..#..#..",
        "...##...",
        "...##...",
        "..#..#..",
        ".#....#.",
        "#......#",
      ],
      1,
    ),
  },
} as const;

export type FrontierXPatternId = keyof typeof FRONTIERX_TERRITORY_PATTERNS;

export const FRONTIERX_EMBLEM_LIST: readonly FrontierXSvgAssetEntry<FrontierXEmblemId>[] =
  Object.values(FRONTIERX_EMBLEMS);

export const FRONTIERX_FRAME_LIST: readonly FrontierXSvgAssetEntry<FrontierXFrameId>[] =
  Object.values(FRONTIERX_FRAMES);

export const FRONTIERX_PATTERN_LIST: readonly FrontierXPatternEntry[] =
  Object.values(FRONTIERX_TERRITORY_PATTERNS);

export const FRONTIERX_PALETTE_LIST: readonly FrontierXColorPaletteEntry[] =
  Object.values(FRONTIERX_COLOR_PALETTES);

export function isFrontierXEmblemId(
  value: unknown,
): value is FrontierXEmblemId {
  return typeof value === "string" && value in FRONTIERX_EMBLEMS;
}

export function isFrontierXFrameId(value: unknown): value is FrontierXFrameId {
  return typeof value === "string" && value in FRONTIERX_FRAMES;
}

export function isFrontierXPatternId(
  value: unknown,
): value is FrontierXPatternId {
  return typeof value === "string" && value in FRONTIERX_TERRITORY_PATTERNS;
}

export function isFrontierXPaletteId(
  value: unknown,
): value is FrontierXPaletteId {
  return typeof value === "string" && value in FRONTIERX_COLOR_PALETTES;
}

export function getFrontierXIconUrl(id: FrontierXMapIconId): string {
  return assetUrl(FRONTIERX_MAP_ICONS[id].path);
}

export function getFrontierXEmblemUrl(id: FrontierXEmblemId): string {
  return assetUrl(FRONTIERX_EMBLEMS[id].path);
}

export function getFrontierXFrameUrl(id: FrontierXFrameId): string {
  return assetUrl(FRONTIERX_FRAMES[id].path);
}

export function getFrontierXPlayerPattern(
  patternId: FrontierXPatternId,
  paletteId?: FrontierXPaletteId,
): PlayerPattern {
  const entry = FRONTIERX_TERRITORY_PATTERNS[patternId];
  const palette = FRONTIERX_COLOR_PALETTES[paletteId ?? entry.defaultPalette];
  return {
    name: entry.name,
    patternData: entry.patternData,
    colorPalette: {
      name: palette.name,
      primaryColor: palette.primaryColor,
      secondaryColor: palette.secondaryColor,
    },
  };
}

export function getAllFrontierXSvgAssetPaths(): string[] {
  return [
    ...Object.values(FRONTIERX_MAP_ICONS).map((entry) => entry.path),
    ...Object.values(FRONTIERX_EMBLEMS).map((entry) => entry.path),
    ...Object.values(FRONTIERX_FRAMES).map((entry) => entry.path),
  ];
}
