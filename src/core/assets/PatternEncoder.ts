/**
 * FrontierX Territory Pattern Encoder
 *
 * Companion to PatternDecoder that converts readable 2D pattern grids into
 * compact version 0 base64url strings accepted by PatternDecoder and
 * PatternDataSchema.
 *
 * Grid conventions:
 * '.' or '0' marks a primary colour pixel (bit value 0)
 * '#' or '1' marks a secondary colour pixel (bit value 1)
 */

const BASE64URL_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function encodeBase64Url(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out +=
      BASE64URL_ALPHABET[(n >> 18) & 63] +
      BASE64URL_ALPHABET[(n >> 12) & 63] +
      BASE64URL_ALPHABET[(n >> 6) & 63] +
      BASE64URL_ALPHABET[n & 63];
  }
  const rem = bytes.length - i;
  if (rem === 1) {
    const n = bytes[i] << 16;
    out +=
      BASE64URL_ALPHABET[(n >> 18) & 63] + BASE64URL_ALPHABET[(n >> 12) & 63];
  } else if (rem === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out +=
      BASE64URL_ALPHABET[(n >> 18) & 63] +
      BASE64URL_ALPHABET[(n >> 12) & 63] +
      BASE64URL_ALPHABET[(n >> 6) & 63];
  }
  return out;
}

export function encodePatternGrid(rows: readonly string[], scale = 1): string {
  if (!Number.isInteger(scale) || scale < 0 || scale > 7) {
    throw new Error(
      `Pattern scale must be an integer between 0 and 7: ${scale}`,
    );
  }

  const height = rows.length;
  if (height < 2 || height > 65) {
    throw new Error(`Pattern height must be between 2 and 65: ${height}`);
  }

  const width = rows[0]?.length ?? 0;
  if (width < 2 || width > 129) {
    throw new Error(`Pattern width must be between 2 and 129: ${width}`);
  }

  for (const row of rows) {
    if (row.length !== width) {
      throw new Error("Every row in a pattern grid must share the same width");
    }
  }

  const encodedWidth = width - 2;
  const encodedHeight = height - 2;
  const pixelCount = width * height;
  const dataBytes = (pixelCount + 7) >> 3;
  const bytes = new Uint8Array(3 + dataBytes);

  bytes[0] = 0;
  bytes[1] = (scale & 0x07) | ((encodedWidth & 0x1f) << 3);
  bytes[2] = ((encodedWidth >> 5) & 0x03) | ((encodedHeight & 0x3f) << 2);

  for (let y = 0; y < height; y++) {
    const row = rows[y];
    for (let x = 0; x < width; x++) {
      const ch = row[x];
      if (ch === "#" || ch === "1") {
        const idx = y * width + x;
        bytes[3 + (idx >> 3)] |= 1 << (idx & 7);
      } else if (ch !== "." && ch !== "0" && ch !== " ") {
        throw new Error(`Unsupported pattern cell symbol: ${ch}`);
      }
    }
  }

  return encodeBase64Url(bytes);
}
