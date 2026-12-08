/**
 * Rebuilds resources/atlases/status-atlas.png using FrontierX vector icons
 * while preserving the exact cell layout defined in status-atlas-meta.json.
 */

import { createCanvas, loadImage } from "canvas";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..", "..");

const metaPath = path.join(
  repoRoot,
  "resources/atlases/status-atlas-meta.json",
);
const atlasPath = path.join(repoRoot, "resources/atlases/status-atlas.png");

const FRONTIERX_SLOT_SVGS = {
  crown: "resources/frontierx/icons/capital-crown.svg",
  traitor: "resources/frontierx/icons/truce-broken.svg",
  alliance: "resources/frontierx/icons/alliance.svg",
  allianceRequest: "resources/frontierx/icons/alliance-request.svg",
  target: "resources/frontierx/icons/target-lock.svg",
  embargo: "resources/frontierx/icons/embargo.svg",
  allianceFaded: "resources/frontierx/icons/alliance-faded.svg",
};

async function rebuildStatusAtlas() {
  const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  const { width, height, cellSize, cols, pad = 16, icons } = meta;

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  if (fs.existsSync(atlasPath)) {
    const existing = await loadImage(atlasPath);
    ctx.drawImage(existing, 0, 0, width, height);
  }

  const innerSize = cellSize - pad * 2;

  for (const [slotName, relSvgPath] of Object.entries(FRONTIERX_SLOT_SVGS)) {
    const index = icons[slotName];
    if (typeof index !== "number") {
      throw new Error(`Missing slot ${slotName} in status-atlas-meta.json`);
    }

    const col = index % cols;
    const row = Math.floor(index / cols);
    const cellX = col * cellSize;
    const cellY = row * cellSize;

    ctx.clearRect(cellX, cellY, cellSize, cellSize);

    const svgFullPath = path.join(repoRoot, relSvgPath);
    const svgRaw = fs.readFileSync(svgFullPath, "utf8");
    const svgSized = svgRaw
      .replace(/width="[^"]*"/, `width="${innerSize}"`)
      .replace(/height="[^"]*"/, `height="${innerSize}"`);

    const img = await loadImage(Buffer.from(svgSized, "utf8"));
    ctx.drawImage(img, cellX + pad, cellY + pad, innerSize, innerSize);
  }

  fs.writeFileSync(atlasPath, canvas.toBuffer("image/png"));
  console.log(
    `Updated ${path.relative(repoRoot, atlasPath)} (${width}x${height})`,
  );
}

rebuildStatusAtlas().catch((err) => {
  console.error(err);
  process.exit(1);
});
