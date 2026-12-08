import fs from "fs";
import path from "path";
import { SaxesParser } from "saxes";
import { type AssetManifest, normalizeAssetPath } from "../core/AssetUrls";
import { getAllFrontierXSvgAssetPaths } from "../core/assets/FrontierXAssets";

export const BRANDING_SVG_ASSETS = [
  "images/FrontierXEmblem.svg",
  "images/FrontierXLogo.svg",
  "images/Favicon.svg",
] as const;

export const ALL_FRONTIERX_SVG_ASSETS: readonly string[] = [
  ...BRANDING_SVG_ASSETS,
  ...getAllFrontierXSvgAssetPaths(),
];

/**
 * Strictly validates that an SVG document is well-formed XML with an `<svg>`
 * root element (catching XML 1.0 syntax errors such as `--` inside comments
 * that cause browsers to fail decoding `image/svg+xml`).
 */
export function assertValidSvgXml(content: string, assetLabel: string): void {
  const parser = new SaxesParser({ xmlns: true });
  const errors: string[] = [];
  let rootTag: string | null = null;

  parser.on("error", (err) => {
    errors.push(err.message);
  });
  parser.on("opentag", (tag) => {
    rootTag ??= tag.local;
  });

  parser.write(content).close();

  if (errors.length > 0) {
    throw new Error(
      `Invalid XML in SVG asset "${assetLabel}": ${errors.join("; ")}`,
    );
  }
  if (rootTag !== "svg") {
    throw new Error(
      `Invalid SVG asset "${assetLabel}": expected <svg> root element, found <${rootTag ?? "none"}>`,
    );
  }
}

export function validateBrandingSvgAssets(
  sourceDirs: string[],
  outDir?: string,
  assetManifest?: AssetManifest,
): void {
  for (const relativePath of ALL_FRONTIERX_SVG_ASSETS) {
    let foundSource = false;
    for (const sourceDir of sourceDirs) {
      const candidate = path.join(sourceDir, relativePath);
      if (!fs.existsSync(candidate)) continue;
      foundSource = true;
      const content = fs.readFileSync(candidate, "utf8");
      assertValidSvgXml(content, candidate);
    }
    if (!foundSource) {
      throw new Error(
        `Required branding SVG asset "${relativePath}" was not found in any source directory`,
      );
    }

    if (outDir && assetManifest) {
      const hashedUrl = assetManifest[relativePath];
      if (!hashedUrl) {
        throw new Error(
          `Required branding SVG asset "${relativePath}" is missing from the built asset manifest`,
        );
      }
      const builtPath = path.join(outDir, normalizeAssetPath(hashedUrl));
      if (!fs.existsSync(builtPath)) {
        throw new Error(
          `Built branding SVG asset "${builtPath}" does not exist`,
        );
      }
      const builtContent = fs.readFileSync(builtPath, "utf8");
      assertValidSvgXml(builtContent, builtPath);
    }
  }
}
