import * as zxing from "@zxing/library";

export type BarcodeFormatId = "code128" | "ean13" | "upca" | "qr";

export type BarcodeFormatMeta = {
  id: BarcodeFormatId;
  label: string;
  placeholder: string;
  rule: string;
};

export const BARCODE_FORMATS: BarcodeFormatMeta[] = [
  {
    id: "code128",
    label: "Code 128",
    placeholder: "BAR-10492831 or SKU",
    rule: "Letters & numbers",
  },
  {
    id: "ean13",
    label: "EAN-13",
    placeholder: "12 or 13 digits",
    rule: "12–13 digits",
  },
  {
    id: "upca",
    label: "UPC-A",
    placeholder: "11 or 12 digits",
    rule: "11–12 digits",
  },
  {
    id: "qr",
    label: "QR Code",
    placeholder: "SKU, code, or link",
    rule: "Any text or URL",
  },
];

export type BarcodeValidationResult = {
  valid: boolean;
  value: string;
  note?: string;
  error?: string;
};

export type LinearBarcodeSpec = {
  kind: "linear";
  format: Exclude<BarcodeFormatId, "qr">;
  value: string;
  bits: string;
  quietModules: number;
  guardIndices?: Set<number>;
  textZones?: {
    leftSide?: string;
    leftGroup?: string;
    rightGroup?: string;
    rightSide?: string;
    centered?: string;
  };
};

export type QrBarcodeSpec = {
  kind: "qr";
  format: "qr";
  value: string;
  matrix: boolean[][];
  quietModules: number;
};

export type BarcodeRenderSpec = LinearBarcodeSpec | QrBarcodeSpec;

export type LabelPrintSize = "small" | "medium" | "large";

export type PrintableBarcodeEntry = {
  id?: string;
  name: string;
  priceLabel?: string;
  barcodeValue: string;
  format?: BarcodeFormatId;
  qty: number;
};

// Standard Code 128 symbol patterns (values 0..106)
const CODE128_PATTERNS: readonly string[] = [
  "212222",
  "222122",
  "222221",
  "121223",
  "121322",
  "131222",
  "122213",
  "122312",
  "132212",
  "221213",
  "221312",
  "231212",
  "112232",
  "122132",
  "122231",
  "113222",
  "123122",
  "123221",
  "223211",
  "221132",
  "221231",
  "213212",
  "223112",
  "312131",
  "311222",
  "321122",
  "321221",
  "312212",
  "322112",
  "322211",
  "212123",
  "212321",
  "232121",
  "111323",
  "131123",
  "131321",
  "112313",
  "132113",
  "132311",
  "211313",
  "231113",
  "231311",
  "112133",
  "112331",
  "132131",
  "113123",
  "113321",
  "133121",
  "313121",
  "211331",
  "231131",
  "213113",
  "213311",
  "213131",
  "311123",
  "311321",
  "331121",
  "312113",
  "312311",
  "332111",
  "314111",
  "221411",
  "431111",
  "111224",
  "111422",
  "121124",
  "121421",
  "141122",
  "141221",
  "112214",
  "112412",
  "122114",
  "122411",
  "142112",
  "142211",
  "241211",
  "221114",
  "413111",
  "241112",
  "134111",
  "111242",
  "121142",
  "121241",
  "114212",
  "124112",
  "124211",
  "411212",
  "421112",
  "421211",
  "212141",
  "214121",
  "412121",
  "111143",
  "111341",
  "131141",
  "114113",
  "114311",
  "411113",
  "411311",
  "113141",
  "114131",
  "311141",
  "411131",
  "211412",
  "211214",
  "211232",
  "2331112",
];

// GS1 EAN-13 / UPC-A digit encodings (L, G, R)
const EAN_L = [
  "0001101",
  "0011001",
  "0010011",
  "0111101",
  "0100011",
  "0110001",
  "0101111",
  "0111011",
  "0110111",
  "0001011",
] as const;

const EAN_G = [
  "0100111",
  "0110011",
  "0011011",
  "0100001",
  "0011101",
  "0111001",
  "0000101",
  "0010001",
  "0001001",
  "0010111",
] as const;

const EAN_R = [
  "1110010",
  "1100110",
  "1101100",
  "1000010",
  "1011100",
  "1001110",
  "1010000",
  "1000100",
  "1001000",
  "1110100",
] as const;

const EAN13_PARITY = [
  "LLLLLL",
  "LLGLGG",
  "LLGGLG",
  "LLGGGL",
  "LGLLGG",
  "LGGLLG",
  "LGGGLL",
  "LGLGLG",
  "LGLGGL",
  "LGGLGL",
] as const;

function patternToBits(pattern: string): string {
  let out = "";
  for (let i = 0; i < pattern.length; i += 1) {
    const bit = i % 2 === 0 ? "1" : "0";
    const count = Number(pattern[i]);
    out += bit.repeat(count);
  }
  return out;
}

export function computeEan13CheckDigit(digits12: string): string {
  if (!/^\d{12}$/.test(digits12)) {
    throw new Error("EAN-13 requires 12 base digits to compute a check digit.");
  }
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const d = Number(digits12[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  return String((10 - (sum % 10)) % 10);
}

export function computeUpcaCheckDigit(digits11: string): string {
  if (!/^\d{11}$/.test(digits11)) {
    throw new Error("UPC-A requires 11 base digits to compute a check digit.");
  }
  let sum = 0;
  for (let i = 0; i < 11; i += 1) {
    const d = Number(digits11[i]);
    sum += i % 2 === 0 ? d * 3 : d;
  }
  return String((10 - (sum % 10)) % 10);
}

export function normalizeAndValidateBarcode(
  format: BarcodeFormatId,
  rawValue: string,
): BarcodeValidationResult {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return { valid: false, value: "", error: "Enter or generate a code" };
  }

  if (format === "ean13") {
    const clean = trimmed.replace(/\s+/g, "");
    if (!/^\d+$/.test(clean)) {
      return { valid: false, value: clean, error: "EAN-13 uses digits only" };
    }
    if (clean.length === 12) {
      const check = computeEan13CheckDigit(clean);
      return {
        valid: true,
        value: `${clean}${check}`,
        note: `Check digit ${check} added`,
      };
    }
    if (clean.length === 13) {
      const expected = computeEan13CheckDigit(clean.slice(0, 12));
      if (clean[12] !== expected) {
        return {
          valid: false,
          value: clean,
          error: `Check digit should be ${expected}`,
        };
      }
      return { valid: true, value: clean };
    }
    return {
      valid: false,
      value: clean,
      error: `Need 12 or 13 digits (${clean.length})`,
    };
  }

  if (format === "upca") {
    const clean = trimmed.replace(/\s+/g, "");
    if (!/^\d+$/.test(clean)) {
      return { valid: false, value: clean, error: "UPC-A uses digits only" };
    }
    if (clean.length === 11) {
      const check = computeUpcaCheckDigit(clean);
      return {
        valid: true,
        value: `${clean}${check}`,
        note: `Check digit ${check} added`,
      };
    }
    if (clean.length === 12) {
      const expected = computeUpcaCheckDigit(clean.slice(0, 11));
      if (clean[11] !== expected) {
        return {
          valid: false,
          value: clean,
          error: `Check digit should be ${expected}`,
        };
      }
      return { valid: true, value: clean };
    }
    return {
      valid: false,
      value: clean,
      error: `Need 11 or 12 digits (${clean.length})`,
    };
  }

  if (format === "code128") {
    for (let i = 0; i < trimmed.length; i += 1) {
      const code = trimmed.charCodeAt(i);
      if (code < 32 || code > 126) {
        return {
          valid: false,
          value: trimmed,
          error: "Code 128 supports standard ASCII characters only",
        };
      }
    }
    if (trimmed.length > 48) {
      return {
        valid: false,
        value: trimmed,
        error: "Keep Code 128 within 48 characters",
      };
    }
    return { valid: true, value: trimmed };
  }

  // QR code
  if (trimmed.length > 500) {
    return { valid: false, value: trimmed, error: "QR content too long (max 500)" };
  }
  return { valid: true, value: trimmed };
}

export function detectBarcodeFormat(rawValue: string): BarcodeFormatId {
  const value = rawValue.trim();
  if (/^\d{13}$/.test(value)) {
    const check = computeEan13CheckDigit(value.slice(0, 12));
    if (value[12] === check) return "ean13";
  }
  if (/^\d{12}$/.test(value)) {
    const check = computeUpcaCheckDigit(value.slice(0, 11));
    if (value[11] === check) return "upca";
  }
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 32 || code > 126) return "qr";
  }
  if (value.length > 36) return "qr";
  return "code128";
}

function randomDigits(length: number): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += String(bytes[i]! % 10);
  }
  return out;
}

export function generateBarcodeValue(
  format: BarcodeFormatId,
  existingCodes: Iterable<string> = [],
): string {
  const taken = new Set<string>();
  for (const code of existingCodes) {
    const norm = String(code ?? "")
      .trim()
      .toLowerCase();
    if (norm) taken.add(norm);
  }

  for (let attempt = 0; attempt < 200; attempt += 1) {
    let candidate = "";
    if (format === "ean13") {
      // GS1 in-store prefix 200..299
      const prefix = `20${Math.floor(Math.random() * 10)}`;
      const base12 = `${prefix}${randomDigits(9)}`;
      candidate = `${base12}${computeEan13CheckDigit(base12)}`;
    } else if (format === "upca") {
      // GS1 in-store number system '4'
      const base11 = `4${randomDigits(10)}`;
      candidate = `${base11}${computeUpcaCheckDigit(base11)}`;
    } else if (format === "qr") {
      candidate = `QR-${randomDigits(8)}`;
    } else {
      candidate = `BAR-${randomDigits(8)}`;
    }

    if (!taken.has(candidate.toLowerCase())) {
      return candidate;
    }
  }

  const fallbackDigits = String(Date.now()).slice(-11);
  if (format === "ean13") {
    const base12 = `2${fallbackDigits}`.slice(0, 12).padEnd(12, "0");
    return `${base12}${computeEan13CheckDigit(base12)}`;
  }
  if (format === "upca") {
    const base11 = `4${fallbackDigits}`.slice(0, 11).padEnd(11, "0");
    return `${base11}${computeUpcaCheckDigit(base11)}`;
  }
  return `${format === "qr" ? "QR" : "BAR"}-${String(Date.now()).slice(-8)}`;
}

function getZxingQrEncoder(): {
  QRCodeEncoder: typeof zxing.QRCodeEncoder;
  QRCodeDecoderErrorCorrectionLevel: typeof zxing.QRCodeDecoderErrorCorrectionLevel;
} {
  const zxingAny = zxing as unknown as Record<string, unknown>;
  const lib = (
    zxingAny.QRCodeEncoder
      ? zxingAny
      : ((zxingAny.default as Record<string, unknown> | undefined) ?? zxingAny)
  ) as {
    QRCodeEncoder: typeof zxing.QRCodeEncoder;
    QRCodeDecoderErrorCorrectionLevel: typeof zxing.QRCodeDecoderErrorCorrectionLevel;
  };
  return lib;
}

export function buildBarcodeSpec(
  format: BarcodeFormatId,
  rawValue: string,
): BarcodeRenderSpec | null {
  const validation = normalizeAndValidateBarcode(format, rawValue);
  if (!validation.valid) return null;
  const value = validation.value;

  if (format === "code128") {
    const startCode = 104; // Start B
    let checksum = startCode;
    const patterns: string[] = [CODE128_PATTERNS[startCode]!];

    for (let i = 0; i < value.length; i += 1) {
      const symbolVal = value.charCodeAt(i) - 32;
      checksum += symbolVal * (i + 1);
      patterns.push(CODE128_PATTERNS[symbolVal]!);
    }

    const checkSymbol = checksum % 103;
    patterns.push(CODE128_PATTERNS[checkSymbol]!);
    patterns.push(CODE128_PATTERNS[106]!); // Stop

    return {
      kind: "linear",
      format: "code128",
      value,
      bits: patterns.map(patternToBits).join(""),
      quietModules: 10,
      textZones: { centered: value },
    };
  }

  if (format === "ean13") {
    const parity = EAN13_PARITY[Number(value[0])]!;
    let bits = "101"; // Left guard (0..2)
    for (let i = 1; i <= 6; i += 1) {
      const d = Number(value[i]);
      bits += parity[i - 1] === "L" ? EAN_L[d]! : EAN_G[d]!;
    }
    bits += "01010"; // Center guard (45..49)
    for (let i = 7; i <= 12; i += 1) {
      bits += EAN_R[Number(value[i])]!;
    }
    bits += "101"; // Right guard (92..94)

    const guardIndices = new Set<number>([0, 2, 46, 48, 92, 94]);
    return {
      kind: "linear",
      format: "ean13",
      value,
      bits,
      quietModules: 11,
      guardIndices,
      textZones: {
        leftSide: value[0],
        leftGroup: value.slice(1, 7),
        rightGroup: value.slice(7, 13),
      },
    };
  }

  if (format === "upca") {
    let bits = "101";
    for (let i = 0; i < 6; i += 1) {
      bits += EAN_L[Number(value[i])]!;
    }
    bits += "01010";
    for (let i = 6; i < 12; i += 1) {
      bits += EAN_R[Number(value[i])]!;
    }
    bits += "101";

    // UPC-A extends left guard, first digit, center guard, last digit, and right guard
    const guardIndices = new Set<number>();
    for (const idx of [0, 2, 46, 48, 92, 94]) guardIndices.add(idx);
    for (let i = 3; i < 10; i += 1) {
      if (bits[i] === "1") guardIndices.add(i);
    }
    for (let i = 85; i < 92; i += 1) {
      if (bits[i] === "1") guardIndices.add(i);
    }

    return {
      kind: "linear",
      format: "upca",
      value,
      bits,
      quietModules: 9,
      guardIndices,
      textZones: {
        leftSide: value[0],
        leftGroup: value.slice(1, 6),
        rightGroup: value.slice(6, 11),
        rightSide: value[11],
      },
    };
  }

  // QR Code
  const { QRCodeEncoder, QRCodeDecoderErrorCorrectionLevel } = getZxingQrEncoder();
  const hints = new Map();
  const qr = QRCodeEncoder.encode(value, QRCodeDecoderErrorCorrectionLevel.M, hints);
  const byteMatrix = qr.getMatrix();
  const w = byteMatrix.getWidth();
  const h = byteMatrix.getHeight();
  const matrix: boolean[][] = [];
  for (let y = 0; y < h; y += 1) {
    const row: boolean[] = [];
    for (let x = 0; x < w; x += 1) {
      row.push(byteMatrix.get(x, y) === 1);
    }
    matrix.push(row);
  }

  return {
    kind: "qr",
    format: "qr",
    value,
    matrix,
    quietModules: 4,
  };
}

export type LinearSvgGeometry = {
  kind: "linear";
  viewBoxWidth: number;
  viewBoxHeight: number;
  barHeight: number;
  guardHeight: number;
  moduleWidth: number;
  quietPx: number;
  bars: Array<{ x: number; w: number; h: number }>;
  spec: LinearBarcodeSpec;
};

export type QrSvgGeometry = {
  kind: "qr";
  viewBoxSize: number;
  pathData: string;
  spec: QrBarcodeSpec;
};

export function buildSvgGeometry(
  spec: BarcodeRenderSpec,
  options?: { compact?: boolean },
): LinearSvgGeometry | QrSvgGeometry {
  if (spec.kind === "qr") {
    const q = spec.quietModules;
    const size = spec.matrix.length;
    const viewBoxSize = size + q * 2;
    const parts: string[] = [];

    for (let y = 0; y < size; y += 1) {
      const row = spec.matrix[y]!;
      let x = 0;
      while (x < size) {
        if (!row[x]) {
          x += 1;
          continue;
        }
        let run = 1;
        while (x + run < size && row[x + run]) {
          run += 1;
        }
        parts.push(`M${x + q} ${y + q}h${run}v1h-${run}z`);
        x += run;
      }
    }

    return {
      kind: "qr",
      viewBoxSize,
      pathData: parts.join(""),
      spec,
    };
  }

  const moduleWidth = 2;
  const quietPx = spec.quietModules * moduleWidth;
  const barHeight = options?.compact ? 44 : 76;
  const guardHeight = spec.guardIndices ? barHeight + (options?.compact ? 6 : 10) : barHeight;
  const viewBoxWidth = spec.bits.length * moduleWidth + quietPx * 2;
  const viewBoxHeight = guardHeight + (options?.compact ? 18 : 26);

  const bars: Array<{ x: number; w: number; h: number }> = [];
  let i = 0;
  while (i < spec.bits.length) {
    if (spec.bits[i] !== "1") {
      i += 1;
      continue;
    }
    const isGuard = Boolean(spec.guardIndices?.has(i));
    let run = 1;
    while (
      i + run < spec.bits.length &&
      spec.bits[i + run] === "1" &&
      Boolean(spec.guardIndices?.has(i + run)) === isGuard
    ) {
      run += 1;
    }
    bars.push({
      x: quietPx + i * moduleWidth,
      w: run * moduleWidth,
      h: isGuard ? guardHeight : barHeight,
    });
    i += run;
  }

  return {
    kind: "linear",
    viewBoxWidth,
    viewBoxHeight,
    barHeight,
    guardHeight,
    moduleWidth,
    quietPx,
    bars,
    spec,
  };
}

function escapeXml(value: string): string {
  return value.replace(
    /[&<>'"]/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&apos;", '"': "&quot;" })[ch]!,
  );
}

export function buildBarcodeSvgMarkup(params: {
  format: BarcodeFormatId;
  value: string;
  compact?: boolean;
  includeText?: boolean;
}): { svg: string; width: number; height: number; normalizedValue: string } | null {
  const spec = buildBarcodeSpec(params.format, params.value);
  if (!spec) return null;
  const includeText = params.includeText !== false;
  const geom = buildSvgGeometry(spec, { compact: params.compact });

  if (geom.kind === "qr") {
    const px = params.compact ? 120 : 240;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${geom.viewBoxSize} ${geom.viewBoxSize}" width="${px}" height="${px}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#FFFFFF"/><path d="${geom.pathData}" fill="#000000"/></svg>`;
    return { svg, width: px, height: px, normalizedValue: spec.value };
  }

  const topPad = params.compact ? 6 : 10;
  const totalH = includeText ? geom.viewBoxHeight + topPad : geom.barHeight + topPad * 2;
  const rects = geom.bars
    .map((b) => `<rect x="${b.x}" y="${topPad}" width="${b.w}" height="${b.h}" fill="#000000"/>`)
    .join("");

  let labels = "";
  if (includeText) {
    const fontSize = params.compact ? 11 : 15;
    const yText = topPad + geom.barHeight + (params.compact ? 14 : 20);
    const fontAttr = `font-family="'Plus Jakarta Sans','Montserrat',sans-serif" font-size="${fontSize}" font-weight="700" fill="#000000"`;

    const linearSpec = geom.spec;
    if (linearSpec.textZones?.centered) {
      labels = `<text x="${geom.viewBoxWidth / 2}" y="${yText}" text-anchor="middle" ${fontAttr}>${escapeXml(linearSpec.textZones.centered)}</text>`;
    } else if (linearSpec.format === "ean13" && linearSpec.textZones) {
      const m = geom.moduleWidth;
      const q = geom.quietPx;
      const leftCenter = q + (3 + 21) * m;
      const rightCenter = q + (3 + 42 + 5 + 21) * m;
      labels =
        `<text x="${q - 6}" y="${yText}" text-anchor="end" ${fontAttr}>${escapeXml(linearSpec.textZones.leftSide ?? "")}</text>` +
        `<text x="${leftCenter}" y="${yText}" text-anchor="middle" ${fontAttr}>${escapeXml(linearSpec.textZones.leftGroup ?? "")}</text>` +
        `<text x="${rightCenter}" y="${yText}" text-anchor="middle" ${fontAttr}>${escapeXml(linearSpec.textZones.rightGroup ?? "")}</text>`;
    } else if (linearSpec.format === "upca" && linearSpec.textZones) {
      const m = geom.moduleWidth;
      const q = geom.quietPx;
      const leftCenter = q + (3 + 7 + 17.5) * m;
      const rightCenter = q + (3 + 42 + 5 + 17.5) * m;
      const rightEnd = q + 95 * m + 6;
      labels =
        `<text x="${q - 6}" y="${yText}" text-anchor="end" ${fontAttr}>${escapeXml(linearSpec.textZones.leftSide ?? "")}</text>` +
        `<text x="${leftCenter}" y="${yText}" text-anchor="middle" ${fontAttr}>${escapeXml(linearSpec.textZones.leftGroup ?? "")}</text>` +
        `<text x="${rightCenter}" y="${yText}" text-anchor="middle" ${fontAttr}>${escapeXml(linearSpec.textZones.rightGroup ?? "")}</text>` +
        `<text x="${rightEnd}" y="${yText}" text-anchor="start" ${fontAttr}>${escapeXml(linearSpec.textZones.rightSide ?? "")}</text>`;
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${geom.viewBoxWidth} ${totalH}" width="${geom.viewBoxWidth}" height="${totalH}"><rect width="100%" height="100%" fill="#FFFFFF"/>${rects}${labels}</svg>`;
  return {
    svg,
    width: geom.viewBoxWidth,
    height: totalH,
    normalizedValue: spec.value,
  };
}

export function sanitizeDownloadFilename(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "barcode";
}

export function downloadBarcodeSvg(svgMarkup: string, filenameBase: string): void {
  if (typeof document === "undefined") return;
  const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${sanitizeDownloadFilename(filenameBase)}.svg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function downloadBarcodePng(
  svgMarkup: string,
  filenameBase: string,
  scale = 3,
): Promise<void> {
  if (typeof document === "undefined") return;
  const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not render barcode image"));
      el.src = url;
    });

    const w = Math.max(120, Math.round((img.naturalWidth || 300) * scale));
    const h = Math.max(120, Math.round((img.naturalHeight || 140) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable");

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Failed to encode PNG"))),
        "image/png",
      );
    });

    const pngUrl = URL.createObjectURL(pngBlob);
    const a = document.createElement("a");
    a.href = pngUrl;
    a.download = `${sanitizeDownloadFilename(filenameBase)}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(pngUrl);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function buildBarcodeLabelsPrintHtml(params: {
  shopName: string;
  size: LabelPrintSize;
  entries: PrintableBarcodeEntry[];
}): string {
  const esc = (v: string) =>
    v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

  const dims =
    params.size === "small"
      ? { w: "154px", p: "8px", title: "11px", price: "14px", qrH: "56px", barH: "36px" }
      : params.size === "large"
        ? { w: "252px", p: "14px", title: "14px", price: "20px", qrH: "92px", barH: "58px" }
        : { w: "196px", p: "10px", title: "12px", price: "17px", qrH: "72px", barH: "46px" };

  const cardsHtml = params.entries
    .flatMap((entry) => {
      const code = entry.barcodeValue.trim();
      const format = entry.format ?? (code ? detectBarcodeFormat(code) : "code128");
      const rendered = code
        ? buildBarcodeSvgMarkup({ format, value: code, compact: true, includeText: true })
        : null;
      const isQr = format === "qr";
      const count = Math.min(200, Math.max(0, Math.round(entry.qty)));

      return Array.from({ length: count }, () => {
        const barcodeBlock = rendered
          ? `<div class="bc ${isQr ? "bc-qr" : "bc-linear"}">${rendered.svg}</div>`
          : code
            ? `<div class="code">${esc(code)}</div>`
            : "";

        return `<div class="lbl">
          <div class="shop">${esc(params.shopName || "Daraven")}</div>
          <div class="name">${esc(entry.name)}</div>
          ${entry.priceLabel ? `<div class="price">${esc(entry.priceLabel)}</div>` : ""}
          ${barcodeBlock}
        </div>`;
      });
    })
    .join("");

  return `<!doctype html><html><head><meta charset="utf-8" />
    <title>Barcode labels</title>
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;600;700&display=swap" />
    <style>
      *{box-sizing:border-box}
      body{font-family:'Plus Jakarta Sans',ui-sans-serif,system-ui,sans-serif;margin:14px;color:#0F172A;background:#FFFFFF}
      .grid{display:flex;flex-wrap:wrap;gap:10px}
      .lbl{width:${dims.w};border:1.5px solid #CBD5E1;border-radius:10px;padding:${dims.p};page-break-inside:avoid;background:#FFFFFF}
      .shop{font-family:'Montserrat',ui-sans-serif,system-ui,sans-serif;font-size:9px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:.05em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .name{font-size:${dims.title};font-weight:700;margin-top:2px;line-height:1.25;color:#0F172A}
      .price{font-size:${dims.price};font-weight:700;margin-top:3px;font-variant-numeric:tabular-nums;color:#0F172A}
      .bc{margin-top:6px;background:#FFFFFF;display:flex;justify-content:center;align-items:center}
      .bc-linear svg{width:100%;height:${dims.barH};display:block}
      .bc-qr svg{width:${dims.qrH};height:${dims.qrH};display:block}
      .code{font-size:10px;font-family:'Plus Jakarta Sans',ui-sans-serif,system-ui,sans-serif;font-variant-numeric:tabular-nums;color:#475569;margin-top:5px}
      @media print{body{margin:8px}.lbl{border-color:#94A3B8}}
    </style></head><body><div class="grid">${cardsHtml}</div></body></html>`;
}
