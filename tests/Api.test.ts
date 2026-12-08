import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getApiBase,
  getAudience,
  getNews,
  getStreams,
} from "../src/client/Api";
import { ClientEnv } from "../src/client/ClientEnv";
import { fetchCosmetics } from "../src/client/Cosmetics";

function setConfig(jwtAudience: string) {
  (window as any).BOOTSTRAP_CONFIG = {
    gameEnv: "prod",
    numWorkers: 1,
    turnstileSiteKey: "x",
    jwtAudience,
    instanceId: "desktop",
    gitCommit: "test",
  };
  ClientEnv.reset();
}

// setConfig sets window.BOOTSTRAP_CONFIG; clear it (and the cached env) after
// every test so a stray value can't leak into a later test.
afterEach(() => {
  delete (window as any).BOOTSTRAP_CONFIG;
  ClientEnv.reset();
});

describe("getApiBase localhost fallback", () => {
  beforeEach(() => {
    localStorage.clear();
    // getAudience() now reads the audience from BOOTSTRAP_CONFIG, so the
    // localhost branch is reached via jwtAudience "localhost".
    setConfig("localhost");
  });

  // API_DOMAIN is forced empty under vitest via the vite.config `define`, so this
  // regression test exercises the fallback branch deterministically regardless of
  // any API_DOMAIN in the host shell / CI.
  it("falls back to http://localhost:8787 on localhost when apiHost is not set and API_DOMAIN is empty", () => {
    expect(getApiBase()).toBe("http://localhost:8787");
  });
});

describe("getAudience / getApiBase from BOOTSTRAP_CONFIG", () => {
  beforeEach(() => ClientEnv.reset());

  it("returns the configured audience (desktop staging)", () => {
    setConfig("openfront.dev");
    expect(getAudience()).toBe("openfront.dev");
    expect(getApiBase()).toBe("https://api.openfront.dev");
  });

  it("returns the configured audience (prod)", () => {
    setConfig("openfront.io");
    expect(getAudience()).toBe("openfront.io");
    expect(getApiBase()).toBe("https://api.openfront.io");
  });
});

describe("FrontierX public API routing", () => {
  it("loads all three feeds from the game host under /api", async () => {
    setConfig("frontierx.dpdns.org");
    expect(getApiBase()).toBe("https://frontierx.dpdns.org/api");
    expect(ClientEnv.jwtIssuer()).toBe("https://frontierx.dpdns.org/api");
    const cosmetics = { patterns: {}, flags: {} };
    const streams = {
      verifiedAt: "1970-01-01T00:00:00.000Z",
      featured: [],
      live: [],
    };
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json(cosmetics))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json(streams));

    try {
      expect(await fetchCosmetics()).toMatchObject(cosmetics);
      expect(await getNews()).toContainEqual(
        expect.objectContaining({ id: "firefox-performance-issues-2026" }),
      );
      expect(await getStreams()).toEqual(streams);
      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
        "https://frontierx.dpdns.org/api/cosmetics.json",
        "https://frontierx.dpdns.org/api/news.json",
        "https://frontierx.dpdns.org/api/streams.json",
      ]);
    } finally {
      fetchMock.mockRestore();
    }
  });
});
