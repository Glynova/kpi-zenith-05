import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DEFAULT_USD_TO_PHP_FALLBACK } from "@/lib/billing";
import { getUsdToPhpRateInfo, resetFxCacheForTests } from "@/lib/fx.server";

describe("fx.server USD -> PHP exchange rate resolver", () => {
  const prevRate = process.env["USD_TO_PHP_RATE"];

  beforeEach(() => {
    resetFxCacheForTests();
    delete process.env["USD_TO_PHP_RATE"];
  });

  afterEach(() => {
    resetFxCacheForTests();
    if (prevRate === undefined) delete process.env["USD_TO_PHP_RATE"];
    else process.env["USD_TO_PHP_RATE"] = prevRate;
  });

  it("uses USD_TO_PHP_RATE env override when valid", async () => {
    process.env["USD_TO_PHP_RATE"] = "59.42";
    const info = await getUsdToPhpRateInfo();
    expect(info.source).toBe("env");
    expect(info.rate).toBe(59.42);
  });

  it("ignores invalid USD_TO_PHP_RATE values and uses fallback in test environment", async () => {
    process.env["USD_TO_PHP_RATE"] = "not-a-number";
    const info = await getUsdToPhpRateInfo();
    expect(info.source).toBe("fallback");
    expect(info.rate).toBe(DEFAULT_USD_TO_PHP_FALLBACK);
  });

  it("returns reference fallback cleanly when no env override is configured in tests", async () => {
    const info = await getUsdToPhpRateInfo();
    expect(info.source).toBe("fallback");
    expect(info.rate).toBe(58);
  });
});
