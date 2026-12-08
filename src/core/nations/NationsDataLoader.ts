import { assetUrl } from "../AssetUrls";
import {
  DecodedOwnershipGrid,
  decodeNationsOwnershipRle,
  NationsDataset,
} from "./NationsTypes";

export interface NationsDataLoader {
  loadDataset(): Promise<NationsDataset>;
  loadOwnershipGrid(): Promise<DecodedOwnershipGrid>;
}

const DATASET_ASSET_PATH = "nations/nations-2026-12.json";
const OWNERSHIP_ASSET_PATH = "nations/ownership-world.rle";

function resolveRuntimeAssetUrl(assetPath: string): string {
  const raw = assetUrl(assetPath);

  // Blob-based Web Workers cannot reliably fetch root-relative URLs.
  // Resolve against the worker origin or configured CDN origin.
  if (typeof window === "undefined" && raw.startsWith("/")) {
    const workerOrigin =
      typeof self !== "undefined" && self.location?.origin
        ? self.location.origin
        : undefined;
    const cdnOrigin = (globalThis as unknown as { __CDN_BASE__?: string })
      .__CDN_BASE__;
    const origin = workerOrigin ?? cdnOrigin ?? "";
    if (origin) {
      try {
        return new URL(raw, origin).href;
      } catch {
        return raw;
      }
    }
  }
  return raw;
}

export class FetchNationsDataLoader implements NationsDataLoader {
  private datasetPromise: Promise<NationsDataset> | null = null;
  private gridPromise: Promise<DecodedOwnershipGrid> | null = null;
  private cachedDataset: NationsDataset | null = null;

  public getCachedDataset(): NationsDataset | null {
    return this.cachedDataset;
  }

  public loadDataset(): Promise<NationsDataset> {
    this.datasetPromise ??= (async () => {
      try {
        const url = resolveRuntimeAssetUrl(DATASET_ASSET_PATH);
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(
            `Failed to load Nations dataset from ${url}: ${response.status} ${response.statusText}`,
          );
        }
        const data = (await response.json()) as NationsDataset;
        this.cachedDataset = data;
        return data;
      } catch (err) {
        this.datasetPromise = null;
        throw err;
      }
    })();
    return this.datasetPromise;
  }

  public loadOwnershipGrid(): Promise<DecodedOwnershipGrid> {
    this.gridPromise ??= (async () => {
      try {
        const url = resolveRuntimeAssetUrl(OWNERSHIP_ASSET_PATH);
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(
            `Failed to load Nations ownership grid from ${url}: ${response.status} ${response.statusText}`,
          );
        }
        const buf = new Uint8Array(await response.arrayBuffer());
        return decodeNationsOwnershipRle(buf);
      } catch (err) {
        this.gridPromise = null;
        throw err;
      }
    })();
    return this.gridPromise;
  }
}

export const defaultNationsDataLoader = new FetchNationsDataLoader();
