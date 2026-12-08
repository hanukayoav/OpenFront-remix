import { describe, expect, test } from "vitest";
import { getStaticAssetCacheControl } from "../../src/server/StaticAssetCache";

describe("StaticAssetCache", () => {
  test("marks Vite asset namespace as immutable", () => {
    expect(getStaticAssetCacheControl("/assets/index-abc123.js")).toBe(
      "public, max-age=31536000, immutable",
    );
  });

  test("marks custom hashed asset namespace as immutable", () => {
    expect(
      getStaticAssetCacheControl("/_assets/maps/world/manifest.hash.json"),
    ).toBe("public, max-age=31536000, immutable");
  });

  test("does not mark other paths as immutable", () => {
    expect(getStaticAssetCacheControl("/manifest.json")).toBeUndefined();
    expect(getStaticAssetCacheControl("/api/health")).toBeUndefined();
  });

  test.each(["/terms-of-service.html", "/privacy-policy.html", "/legal.css"])(
    "revalidates the current legal asset %s",
    (url) => {
      expect(getStaticAssetCacheControl(url)).toBe("no-cache");
      expect(getStaticAssetCacheControl(`${url}?v=frontierx`)).toBe("no-cache");
    },
  );
});
