import * as zxing from "@zxing/library";
import { describe, expect, it } from "vitest";

import {
  buildBarcodeLabelsPrintHtml,
  buildBarcodeSpec,
  buildBarcodeSvgMarkup,
  computeEan13CheckDigit,
  computeUpcaCheckDigit,
  detectBarcodeFormat,
  generateBarcodeValue,
  normalizeAndValidateBarcode,
} from "@/lib/barcode";

const zxingAny = zxing as unknown as Record<string, unknown>;
const zxingLib = (
  zxingAny.BitArray ? zxingAny : (zxingAny.default as Record<string, unknown>)
) as typeof zxing;

function toZxingBitArray(bits: string) {
  const arr = new zxingLib.BitArray(bits.length);
  for (let i = 0; i < bits.length; i += 1) {
    if (bits[i] === "1") arr.set(i);
  }
  return arr;
}

describe("barcode engine", () => {
  it("computes and validates standard EAN-13 check digits and decodes via ZXing", () => {
    expect(computeEan13CheckDigit("400638133393")).toBe("1");
    expect(computeEan13CheckDigit("590123412345")).toBe("7");

    const from12 = normalizeAndValidateBarcode("ean13", "400638133393");
    expect(from12).toEqual({
      valid: true,
      value: "4006381333931",
      note: "Check digit 1 added",
    });

    const invalid13 = normalizeAndValidateBarcode("ean13", "4006381333939");
    expect(invalid13.valid).toBe(false);
    expect(invalid13.error).toContain("1");

    const spec = buildBarcodeSpec("ean13", "4006381333931");
    expect(spec?.kind).toBe("linear");
    if (spec?.kind === "linear") {
      expect(spec.bits).toHaveLength(95);
      const quiet = "0".repeat(12);
      const row = toZxingBitArray(`${quiet}${spec.bits}${quiet}`);
      const reader = new zxingLib.EAN13Reader();
      const decoded = reader.decodeRow(0, row, new Map());
      expect(decoded.getText()).toBe("4006381333931");
    }
  });

  it("computes and validates standard UPC-A check digits and decodes via ZXing", () => {
    expect(computeUpcaCheckDigit("03600029145")).toBe("2");
    expect(computeUpcaCheckDigit("01234567890")).toBe("5");

    const from11 = normalizeAndValidateBarcode("upca", "03600029145");
    expect(from11).toEqual({
      valid: true,
      value: "036000291452",
      note: "Check digit 2 added",
    });

    const invalid12 = normalizeAndValidateBarcode("upca", "036000291459");
    expect(invalid12.valid).toBe(false);
    expect(invalid12.error).toContain("2");

    const spec = buildBarcodeSpec("upca", "036000291452");
    expect(spec?.kind).toBe("linear");
    if (spec?.kind === "linear") {
      expect(spec.bits).toHaveLength(95);
      const quiet = "0".repeat(12);
      const row = toZxingBitArray(`${quiet}${spec.bits}${quiet}`);
      const hints = new Map([
        [zxingLib.DecodeHintType.POSSIBLE_FORMATS, [zxingLib.BarcodeFormat.UPC_A]],
      ]);
      const reader = new zxingLib.MultiFormatOneDReader(hints);
      const decoded = reader.decodeRow(0, row, hints);
      expect(decoded.getText()).toBe("036000291452");
    }
  });

  it("encodes Code 128 cleanly and round-trips through ZXing Code128Reader", () => {
    const invalid = normalizeAndValidateBarcode("code128", "ITEM-€");
    expect(invalid.valid).toBe(false);

    const spec = buildBarcodeSpec("code128", "BAR-10492831");
    expect(spec?.kind).toBe("linear");
    if (spec?.kind === "linear") {
      const quiet = "0".repeat(12);
      const row = toZxingBitArray(`${quiet}${spec.bits}${quiet}`);
      const reader = new zxingLib.Code128Reader();
      const decoded = reader.decodeRow(0, row, new Map());
      expect(decoded.getText()).toBe("BAR-10492831");
    }
  });

  it("encodes QR matrices and SVG markup cleanly", () => {
    const spec = buildBarcodeSpec("qr", "https://daraven.com/item/123");
    expect(spec?.kind).toBe("qr");
    if (spec?.kind === "qr") {
      expect(spec.matrix.length).toBeGreaterThanOrEqual(21);
      expect(spec.matrix.length).toBe(spec.matrix[0]?.length);
    }

    const rendered = buildBarcodeSvgMarkup({
      format: "qr",
      value: "QR-99887766",
    });
    expect(rendered).not.toBeNull();
    expect(rendered?.svg).toContain("<svg");
    expect(rendered?.svg).toContain('fill="#FFFFFF"');
    expect(rendered?.svg).toContain("<path");
  });

  it("generates collision-free codes across formats and detects retail formats", () => {
    const ean = generateBarcodeValue("ean13", []);
    expect(ean).toMatch(/^20\d{11}$/);
    expect(normalizeAndValidateBarcode("ean13", ean).valid).toBe(true);
    expect(detectBarcodeFormat(ean)).toBe("ean13");

    const upc = generateBarcodeValue("upca", [ean]);
    expect(upc).toMatch(/^4\d{11}$/);
    expect(normalizeAndValidateBarcode("upca", upc).valid).toBe(true);
    expect(detectBarcodeFormat(upc)).toBe("upca");

    const c128 = generateBarcodeValue("code128", [ean, upc]);
    expect(c128).toMatch(/^BAR-\d{8}$/);
    expect(detectBarcodeFormat(c128)).toBe("code128");
  });

  it("builds printable HTML labels containing scannable SVG barcodes", () => {
    const html = buildBarcodeLabelsPrintHtml({
      shopName: "Corner Mart",
      size: "medium",
      entries: [
        {
          name: "Iced Coffee",
          priceLabel: "₱95.00",
          barcodeValue: "4006381333931",
          qty: 2,
        },
      ],
    });
    expect(html).toContain("Corner Mart");
    expect(html).toContain("Iced Coffee");
    expect(html).toContain("<svg");
    expect(html.match(/class="lbl"/g)).toHaveLength(2);
  });
});
