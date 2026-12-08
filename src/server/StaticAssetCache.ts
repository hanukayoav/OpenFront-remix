const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";
export const LEGAL_PUBLIC_FILES: ReadonlySet<string> = new Set([
  "legal.css",
  "privacy-policy.html",
  "terms-of-service.html",
]);

function stripQueryString(urlPath: string): string {
  return urlPath.split("?", 1)[0];
}

export function getStaticAssetCacheControl(
  urlPath: string | undefined,
): string | undefined {
  if (!urlPath) {
    return undefined;
  }

  const normalizedPath = stripQueryString(urlPath);
  if (
    normalizedPath.startsWith("/") &&
    LEGAL_PUBLIC_FILES.has(normalizedPath.slice(1))
  ) {
    return "no-cache";
  }
  if (
    normalizedPath.startsWith("/assets/") ||
    normalizedPath.startsWith("/_assets/")
  ) {
    return IMMUTABLE_CACHE_CONTROL;
  }

  return undefined;
}

export function applyStaticAssetCacheControl(
  setHeader: (name: string, value: string) => void,
  urlPath: string | undefined,
): void {
  const cacheControl = getStaticAssetCacheControl(urlPath);
  if (cacheControl) {
    setHeader("Cache-Control", cacheControl);
  }
}
