export type NationEntityType =
  | "un_member"
  | "un_observer"
  | "map_region"
  | "map_territory"
  | "map_disputed_representation";

export type IntelligenceTier = "S" | "A" | "B" | "C";

export type NationSpawnSource =
  | "world_manifest"
  | "capital"
  | "interior_fallback";

export interface NationRatings {
  economy: number;
  groundForce: number;
  navy: number;
  airForce: number;
  industry: number;
  intelligence: number;
}

export interface NationStartingStats {
  troops: number;
  gold: number;
  income: number;
  warships: number;
}

export interface ProposedIntelligenceTrait {
  id: string;
  label: string;
  description: string;
}

export interface NationRosterEntry {
  index: number;
  id: string;
  name: string;
  rank: number;
  entityType: NationEntityType;
  parentId: string | null;
  flag: string;
  overallScore: number;
  ratings: NationRatings;
  intelligenceTier: IntelligenceTier;
  proposedIntelligenceTrait: ProposedIntelligenceTrait | null;
  starting: NationStartingStats;
  playable: boolean;
  tileCount: number;
  spawn: [number, number] | null;
  spawnSource: NationSpawnSource | null;
  bbox: [number, number, number, number] | null;
  warshipSpawns: Array<[number, number]>;
  unplayableReason?: string;
  warshipPlacementNote?: string;
  representationNote?: string;
}

export interface NationsDatasetTotals {
  countries: number;
  playable: number;
  unplayable: number;
  landTiles: number;
  ownedLandTiles: number;
  neutralLandTiles: number;
}

export interface NationsProposedMechanic {
  status: string;
  defaultEnabled: boolean;
  description: string;
}

export interface NationsDataset {
  schemaVersion: string;
  scenario: string;
  label: string;
  scenarioDate: string;
  scenarioMonth: string;
  mapId: string;
  width: number;
  height: number;
  proposedMechanics: {
    airForce: NationsProposedMechanic;
    intelligence: NationsProposedMechanic;
  };
  totals: NationsDatasetTotals;
  countries: NationRosterEntry[];
}

export type NationsSortKey =
  | "overall"
  | "economy"
  | "groundForce"
  | "navy"
  | "airForce"
  | "industry"
  | "intelligence";

export type SortDirection = "asc" | "desc";

export const NATIONS_SCENARIO_ID = "frontierx-nations-2026-12" as const;
export const NATIONS_TICKS_PER_MINUTE = 600; // 10 ticks/sec * 60 sec

const RLE_MAGIC_0 = 0x46; // 'F'
const RLE_MAGIC_1 = 0x58; // 'X'
const RLE_MAGIC_2 = 0x4e; // 'N'
const RLE_MAGIC_3 = 0x31; // '1'

export interface DecodedOwnershipGrid {
  width: number;
  height: number;
  grid: Uint8Array;
}

/**
 * Decodes an FXN1 RLE-compressed country ownership grid into a flat Uint8Array
 * of length width * height (0 = water or neutral land, 1..207 = country index).
 */
export function decodeNationsOwnershipRle(
  buffer: Uint8Array,
): DecodedOwnershipGrid {
  if (
    buffer.length < 12 ||
    buffer[0] !== RLE_MAGIC_0 ||
    buffer[1] !== RLE_MAGIC_1 ||
    buffer[2] !== RLE_MAGIC_2 ||
    buffer[3] !== RLE_MAGIC_3
  ) {
    throw new Error("Invalid Nations ownership RLE header");
  }

  const view = new DataView(
    buffer.buffer,
    buffer.byteOffset,
    buffer.byteLength,
  );
  const width = view.getUint16(4, true);
  const height = view.getUint16(6, true);
  const runCount = view.getUint32(8, true);

  const expectedBodyBytes = 12 + runCount * 3;
  if (buffer.length < expectedBodyBytes) {
    throw new Error(
      `Truncated Nations ownership RLE buffer: expected ${expectedBodyBytes} bytes, got ${buffer.length}`,
    );
  }

  const totalPixels = width * height;
  const grid = new Uint8Array(totalPixels);
  let pos = 0;
  let offset = 12;

  for (let i = 0; i < runCount; i++) {
    const value = buffer[offset];
    const count = buffer[offset + 1] | (buffer[offset + 2] << 8);
    offset += 3;
    const end = pos + count;
    if (end > totalPixels) {
      throw new Error(
        `Nations ownership RLE overflow at run ${i}: ${end} > ${totalPixels}`,
      );
    }
    if (value !== 0) {
      grid.fill(value, pos, end);
    }
    pos = end;
  }

  if (pos !== totalPixels) {
    throw new Error(
      `Nations ownership RLE length mismatch: decoded ${pos} pixels, expected ${totalPixels}`,
    );
  }

  return { width, height, grid };
}

export function getNationById(
  dataset: NationsDataset,
  countryId: string,
): NationRosterEntry | undefined {
  return dataset.countries.find((c) => c.id === countryId);
}

export function getNationByIndex(
  dataset: NationsDataset,
  index: number,
): NationRosterEntry | undefined {
  if (index <= 0 || index > dataset.countries.length) {
    return undefined;
  }
  const direct = dataset.countries[index - 1];
  if (direct && direct.index === index) {
    return direct;
  }
  return dataset.countries.find((c) => c.index === index);
}

export function getPlayableNations(
  dataset: NationsDataset,
): NationRosterEntry[] {
  return dataset.countries.filter((c) => c.playable && c.spawn !== null);
}

export function nationPlayerId(countryId: string): string {
  return `nation-${countryId}`;
}

export function filterNationsByQuery(
  countries: readonly NationRosterEntry[],
  rawQuery: string,
): NationRosterEntry[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return [...countries];
  }
  return countries.filter(
    (c) =>
      c.name.toLowerCase().includes(query) ||
      c.id.toLowerCase().includes(query) ||
      String(c.rank) === query,
  );
}

export function sortNations(
  countries: readonly NationRosterEntry[],
  sortBy: NationsSortKey,
  direction: SortDirection,
): NationRosterEntry[] {
  const mult = direction === "asc" ? 1 : -1;
  return [...countries].sort((a, b) => {
    if (sortBy === "overall") {
      // Overall rank 1 is highest, so ascending rank = descending score
      return (a.rank - b.rank) * mult;
    }
    const diff = a.ratings[sortBy] - b.ratings[sortBy];
    if (diff !== 0) {
      return diff * mult;
    }
    // Deterministic tie-break: preserve original overall rank order
    return a.rank - b.rank;
  });
}
