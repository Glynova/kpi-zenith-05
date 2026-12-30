import { describe, expect, it } from "vitest";
import type { Row } from "@/lib/db";
import {
  createInitialScannerBuffer,
  DEFAULT_SCANNER_CONFIG,
  findProductByBarcodeOrSku,
  processScannerKey,
  sanitizeScannerConfig,
} from "./barcode-scanner";

function feedKeys(
  keys: Array<{ key: string; deltaMs: number; ctrlKey?: boolean }>,
  config = DEFAULT_SCANNER_CONFIG,
) {
  let state = createInitialScannerBuffer();
  let now = 1000;
  let lastMatch: { code: string; avgIntervalMs: number } | null = null;
  let prevented = false;
  for (const item of keys) {
    now += item.deltaMs;
    const step = processScannerKey(state, { key: item.key, ctrlKey: item.ctrlKey, now }, config);
    state = step.nextState;
    if (step.match) lastMatch = step.match;
    if (step.preventDefault) prevented = true;
  }
  return { state, lastMatch, prevented };
}

describe("hardware barcode wedge parser", () => {
  it("captures a fast USB scanner burst terminated by Enter", () => {
    const keys = [
      ..."4800016644801".split("").map((key, idx) => ({ key, deltaMs: idx === 0 ? 0 : 12 })),
      { key: "Enter", deltaMs: 14 },
    ];
    const { lastMatch, prevented, state } = feedKeys(keys);
    expect(lastMatch).toEqual({ code: "4800016644801", avgIntervalMs: 12 });
    expect(prevented).toBe(true);
    expect(state.chars).toEqual([]);
  });

  it("ignores slow manual typing even when followed by Enter", () => {
    const keys = [
      { key: "a", deltaMs: 0 },
      { key: "b", deltaMs: 140 },
      { key: "c", deltaMs: 150 },
      { key: "d", deltaMs: 145 },
      { key: "Enter", deltaMs: 160 },
    ];
    const { lastMatch, prevented } = feedKeys(keys);
    expect(lastMatch).toBeNull();
    expect(prevented).toBe(false);
  });

  it("handles Shift keys inside alphanumeric barcodes without clearing the buffer", () => {
    const keys = [
      { key: "Shift", deltaMs: 0 },
      { key: "S", deltaMs: 8 },
      { key: "K", deltaMs: 10 },
      { key: "U", deltaMs: 10 },
      { key: "-", deltaMs: 9 },
      { key: "4", deltaMs: 11 },
      { key: "2", deltaMs: 10 },
      { key: "Enter", deltaMs: 12 },
    ];
    const { lastMatch } = feedKeys(keys);
    expect(lastMatch?.code).toBe("SKU-42");
  });

  it("supports Tab suffix and Bluetooth tablet slower timing threshold", () => {
    const btConfig = sanitizeScannerConfig({
      suffix: "tab",
      maxInterKeyMs: 120,
      minLength: 4,
    });
    const keys = [
      { key: "8", deltaMs: 0 },
      { key: "9", deltaMs: 85 },
      { key: "0", deltaMs: 95 },
      { key: "1", deltaMs: 90 },
      { key: "Tab", deltaMs: 90 },
    ];
    const { lastMatch, prevented } = feedKeys(keys, btConfig);
    expect(lastMatch).toEqual({ code: "8901", avgIntervalMs: 90 });
    expect(prevented).toBe(true);
  });

  it("rejects short bursts below minLength and clears on Ctrl shortcuts", () => {
    const shortBurst = feedKeys([
      { key: "1", deltaMs: 0 },
      { key: "2", deltaMs: 10 },
      { key: "Enter", deltaMs: 10 },
    ]);
    expect(shortBurst.lastMatch).toBeNull();

    const aborted = feedKeys([
      { key: "1", deltaMs: 0 },
      { key: "2", deltaMs: 10 },
      { key: "k", deltaMs: 10, ctrlKey: true },
      { key: "3", deltaMs: 10 },
      { key: "4", deltaMs: 10 },
      { key: "Enter", deltaMs: 10 },
    ]);
    expect(aborted.lastMatch).toBeNull();
  });
});

describe("findProductByBarcodeOrSku", () => {
  const catalog = [
    {
      id: "p1",
      name: "Iced Latte",
      sku: "LAT-01",
      barcode: "4801111222233",
      product_variants: [{ id: "v1", name: "Large", sku: "LAT-L", barcode: "4801111222240" }],
    },
    {
      id: "p2",
      name: "Croissant",
      sku: "CRO-01",
      barcode: "",
      product_variants: [],
    },
  ] as Row[];

  it("matches exact variant barcode first before parent product", () => {
    const hit = findProductByBarcodeOrSku(catalog, "4801111222240");
    expect(hit?.product.id).toBe("p1");
    expect(hit?.variant?.id).toBe("v1");
  });

  it("matches case-insensitive product SKU with surrounding whitespace", () => {
    const hit = findProductByBarcodeOrSku(catalog, "  cro-01 ");
    expect(hit?.product.id).toBe("p2");
    expect(hit?.variant).toBeNull();
  });

  it("returns null when no catalog item matches", () => {
    expect(findProductByBarcodeOrSku(catalog, "9999999")).toBeNull();
  });
});
