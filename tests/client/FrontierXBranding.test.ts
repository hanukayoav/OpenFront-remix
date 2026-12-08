import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  assertValidSvgXml,
  BRANDING_SVG_ASSETS,
  validateBrandingSvgAssets,
} from "../../src/server/SvgValidation";

describe("FrontierX v1.0.5 Branding Implementation", () => {
  const rootDir = process.cwd();

  it("verifies FrontierXLogo.svg exists in resources and proprietary directories", () => {
    const resLogoPath = path.join(
      rootDir,
      "resources/images/FrontierXLogo.svg",
    );
    const propLogoPath = path.join(
      rootDir,
      "proprietary/images/FrontierXLogo.svg",
    );

    expect(fs.existsSync(resLogoPath)).toBe(true);
    expect(fs.existsSync(propLogoPath)).toBe(true);

    const content = fs.readFileSync(resLogoPath, "utf-8");
    expect(content).toContain("<svg");
    expect(content).toContain("FRONTIER");
    expect(content).toContain("TACTICAL STRATEGY COMBAT");
  });

  it("verifies FrontierXEmblem.svg exists and contains shield & tactical X geometry", () => {
    const emblemPath = path.join(
      rootDir,
      "resources/images/FrontierXEmblem.svg",
    );
    expect(fs.existsSync(emblemPath)).toBe(true);

    const content = fs.readFileSync(emblemPath, "utf-8");
    expect(content).toContain("<svg");
    // Shield armor body
    expect(content).toContain("SHIELD ARMOR BODY");
    // Globe core
    expect(content).toContain("GLOBE / MAP GRID CORE");
    // Faceted X
    expect(content).toContain('THE FACETED TACTICAL "X"');
  });

  it("verifies Favicon.svg contains the Concept A shield favicon", () => {
    const favPath = path.join(rootDir, "proprietary/images/Favicon.svg");
    expect(fs.existsSync(favPath)).toBe(true);

    const content = fs.readFileSync(favPath, "utf-8");
    expect(content).toContain("fav-a-shield");
    expect(content).toContain("fav-a-x");
  });

  it("verifies web manifest is updated to FrontierX", () => {
    const manifestPath = path.join(rootDir, "resources/manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));

    expect(manifest.name).toBe("FrontierX");
    expect(manifest.short_name).toBe("FrontierX");
  });

  it("verifies English locale dictionary sets main.title to FrontierX (ALPHA)", () => {
    const langPath = path.join(rootDir, "resources/lang/en.json");
    const en = JSON.parse(fs.readFileSync(langPath, "utf-8"));

    expect(en.main.title).toBe("FrontierX (ALPHA)");
  });

  it("verifies index.html has FrontierX title and OpenGraph metadata", () => {
    const htmlPath = path.join(rootDir, "index.html");
    const html = fs.readFileSync(htmlPath, "utf-8");

    expect(html).toContain(
      '<title data-i18n="main.title">FrontierX (ALPHA)</title>',
    );
    expect(html).toContain(
      'content="FrontierX | Tactical Strategy Battle Royale"',
    );
    expect(html).not.toContain("http://openfront.io");
    expect(html).toContain("Chakra+Petch");
    expect(html).toContain("Plus+Jakarta+Sans");
    expect(html).toContain("JetBrains+Mono");
  });

  it("verifies navigation components reference FrontierXLogo.svg and alt text", () => {
    const desktopNav = fs.readFileSync(
      path.join(rootDir, "src/client/components/DesktopNavBar.ts"),
      "utf-8",
    );
    expect(desktopNav).toContain("images/FrontierXLogo.svg");
    expect(desktopNav).toContain('alt="FrontierX"');

    const mobileNav = fs.readFileSync(
      path.join(rootDir, "src/client/components/MobileNavBar.ts"),
      "utf-8",
    );
    expect(mobileNav).toContain("images/FrontierXLogo.svg");
    expect(mobileNav).toContain('alt="FrontierX"');

    const playPage = fs.readFileSync(
      path.join(rootDir, "src/client/components/PlayPage.ts"),
      "utf-8",
    );
    expect(playPage).toContain("images/FrontierXLogo.svg");
    expect(playPage).toContain('alt="FrontierX"');
  });

  it("verifies GameStartingModal uses FrontierX branding and preserves AGPL-3.0 attribution", () => {
    const modal = fs.readFileSync(
      path.join(rootDir, "src/client/GameStartingModal.ts"),
      "utf-8",
    );
    expect(modal).toContain("images/FrontierXEmblem.svg");
    expect(modal).toContain("Frontier");
    expect(modal).toContain("DISPLAY_APP_VERSION");
    expect(modal).toContain("game_starting_modal.code_license");
    expect(modal).toContain("OpenFront and Contributors");
    expect(modal).toContain("game_starting_modal.credits");
  });

  it("validates all FrontierX branding SVGs as strict well-formed XML", () => {
    validateBrandingSvgAssets([
      path.join(rootDir, "resources"),
      path.join(rootDir, "proprietary"),
    ]);

    const parser = new DOMParser();
    for (const rel of BRANDING_SVG_ASSETS) {
      for (const dir of ["resources", "proprietary"]) {
        const fullPath = path.join(rootDir, dir, rel);
        if (!fs.existsSync(fullPath)) continue;
        const content = fs.readFileSync(fullPath, "utf-8");
        const doc = parser.parseFromString(content, "image/svg+xml");
        expect(
          doc.querySelector("parsererror"),
          `XML parse error in ${dir}/${rel}`,
        ).toBeNull();
        expect(doc.documentElement.tagName.toLowerCase()).toBe("svg");
      }
    }
  });

  it("rejects malformed SVG comments containing '--' so broken emblems fail the build", () => {
    const brokenSvg =
      '<svg xmlns="http://www.w3.org/2000/svg"><!-- --- Branch 1 --- --></svg>';
    expect(() =>
      assertValidSvgXml(brokenSvg, "FrontierXEmblem.svg"),
    ).toThrowError(/Invalid XML in SVG asset/);
  });

  it("verifies FrontierX signature palette tokens and typography variables in styles.css", () => {
    const cssPath = path.join(rootDir, "src/client/styles.css");
    const css = fs.readFileSync(cssPath, "utf-8");

    expect(css).toContain("--fx-bg-canvas: #060d18;");
    expect(css).toContain("--fx-bg-surface: #0b1626;");
    expect(css).toContain("--fx-accent-primary: #0084d1;");
    expect(css).toContain("--fx-accent-cyan: #00c8ff;");
    expect(css).toContain("--fx-signal-gold: #f5b942;");
    expect(css).toContain("Chakra Petch");
    expect(css).toContain("Plus Jakarta Sans");
    expect(css).toContain("JetBrains Mono");
  });

  it("verifies FrontierX PWA icons exist as valid PNG exports", () => {
    for (const rel of [
      "resources/icons/icon512_rounded.png",
      "resources/icons/icon512_maskable.png",
    ]) {
      const iconPath = path.join(rootDir, rel);
      expect(fs.existsSync(iconPath)).toBe(true);
      const buf = fs.readFileSync(iconPath);
      expect(buf.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    }
  });

  it("verifies user facing English and locale titles use FrontierX branding", () => {
    const langDir = path.join(rootDir, "resources/lang");
    const enRaw = fs.readFileSync(path.join(langDir, "en.json"), "utf-8");
    expect(enRaw).not.toContain("support@openfront.io");
    expect(enRaw).not.toContain("OpenFront.io");

    for (const file of fs.readdirSync(langDir)) {
      if (!file.endsWith(".json") || file === "metadata.json") continue;
      const data = JSON.parse(
        fs.readFileSync(path.join(langDir, file), "utf-8"),
      ) as { main?: { title?: string } };
      if (data.main?.title) {
        expect(
          data.main.title,
          `Expected FrontierX title in ${file}`,
        ).toContain("FrontierX");
      }
    }
  });
});
