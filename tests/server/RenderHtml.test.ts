import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  clearAppShellContentCache,
  getAppShellContent,
  renderHtmlContent,
  setAppShellCacheHeaders,
} from "../../src/server/RenderHtml";
import {
  DEFAULT_PUBLIC_HOMEPAGE_URL,
  resolveCanonicalUrl,
} from "../../src/server/ServerEnv";

describe("RenderHtml", () => {
  const originalGitCommit = process.env.GIT_COMMIT;
  let tempDir: string | null = null;

  beforeEach(() => {
    vi.stubEnv("NUM_WORKERS", "1");
    vi.stubEnv("TURNSTILE_SITE_KEY", "test-key");
    vi.stubEnv("DOMAIN", "localhost");
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    process.env.GIT_COMMIT = originalGitCommit;
    clearAppShellContentCache();

    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
      tempDir = null;
    }
  });

  test("reuses cached app shell content", async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "render-html-"));
    const htmlPath = path.join(tempDir, "index.html");
    await fs.writeFile(
      htmlPath,
      "<script>window.GIT_COMMIT = <%- gitCommit %>;</script>",
      "utf8",
    );

    process.env.GIT_COMMIT = "first";
    const first = await getAppShellContent(htmlPath);

    process.env.GIT_COMMIT = "second";
    const second = await getAppShellContent(htmlPath);

    expect(first).toContain('"first"');
    expect(second).toBe(first);
    expect(second).not.toContain('"second"');
  });

  test("sets shared-cache headers for the app shell", () => {
    const headers = new Map<string, string>();
    const response = {
      setHeader(name: string, value: string) {
        headers.set(name, value);
      },
    } as any;

    setAppShellCacheHeaders(response);

    expect(headers.get("Cache-Control")).toBe(
      "public, max-age=0, s-maxage=300, stale-while-revalidate=86400, stale-if-error=86400",
    );
    expect(headers.get("Content-Type")).toBe("text/html");
  });

  test("renders FrontierX canonical and og:url metadata from environment configuration", async () => {
    const indexHtmlPath = path.join(process.cwd(), "index.html");

    vi.stubEnv("DOMAIN", "openfront-2.duckdns.org");
    vi.stubEnv("CDN_BASE", "");
    const renderedProd = await renderHtmlContent(indexHtmlPath);
    expect(renderedProd).toContain(
      '<link rel="canonical" href="https://openfront-2.duckdns.org/" />',
    );
    expect(renderedProd).toContain(
      '<meta property="og:url" content="https://openfront-2.duckdns.org/" />',
    );
    expect(renderedProd).not.toContain('href="https://openfront.io/"');
    expect(renderedProd).not.toContain('content="https://openfront.io/"');
    expect(renderedProd).toMatch(
      /<meta property="og:image" content="https:\/\/openfront-2\.duckdns\.org\/[^"]*GameplayScreenshot[^"]*\.png" \/>/,
    );

    vi.stubEnv("DOMAIN", "localhost");
    const renderedLocal = await renderHtmlContent(indexHtmlPath);
    expect(renderedLocal).toContain(
      `<link rel="canonical" href="${DEFAULT_PUBLIC_HOMEPAGE_URL}" />`,
    );
    expect(renderedLocal).toContain(
      `<meta property="og:url" content="${DEFAULT_PUBLIC_HOMEPAGE_URL}" />`,
    );
  });

  test("resolves canonical URLs across domain, subdomain, and localhost configurations", () => {
    expect(resolveCanonicalUrl("")).toBe(DEFAULT_PUBLIC_HOMEPAGE_URL);
    expect(resolveCanonicalUrl("localhost")).toBe(DEFAULT_PUBLIC_HOMEPAGE_URL);
    expect(resolveCanonicalUrl("127.0.0.1")).toBe(DEFAULT_PUBLIC_HOMEPAGE_URL);
    expect(resolveCanonicalUrl("openfront-2.duckdns.org")).toBe(
      "https://openfront-2.duckdns.org/",
    );
    expect(resolveCanonicalUrl("openfront.dev", "main")).toBe(
      "https://main.openfront.dev/",
    );
    expect(resolveCanonicalUrl("https://openfront-2.duckdns.org/play")).toBe(
      "https://openfront-2.duckdns.org/",
    );
  });
});
