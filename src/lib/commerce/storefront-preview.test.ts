import { describe, expect, it } from "vitest";

import { buildStorefrontPreviewItems } from "./storefront-preview";
import type { StorefrontPreviewProduct, StorefrontPreviewVariant } from "./storefront-preview";

const product = (overrides: Partial<StorefrontPreviewProduct> = {}): StorefrontPreviewProduct => ({
  id: "product-1",
  name: "Shirt",
  sku: "SHIRT-PARENT",
  unit: "piece",
  selling_price: 100,
  status: "active",
  is_sellable: true,
  has_variants: false,
  image_url: null,
  ...overrides,
});

const variant = (overrides: Partial<StorefrontPreviewVariant> = {}): StorefrontPreviewVariant => ({
  id: "variant-1",
  product_id: "product-1",
  name: "Small",
  sku: "SHIRT-S",
  selling_price: 95,
  status: "active",
  ...overrides,
});

describe("buildStorefrontPreviewItems", () => {
  it("keeps simple sellable products as product-level catalog items", () => {
    const items = buildStorefrontPreviewItems([product()], []);

    expect(items).toEqual([
      {
        key: "product-1",
        productId: "product-1",
        variantId: null,
        productName: "Shirt",
        variantName: null,
        title: "Shirt",
        sku: "SHIRT-PARENT",
        unit: "piece",
        price: 100,
        imageUrl: null,
      },
    ]);
  });

  it("shows active variants as separate SKUs and never exposes the parent as a sellable item", () => {
    const items = buildStorefrontPreviewItems(
      [product({ has_variants: true })],
      [
        variant({ id: "small", name: "Small", sku: "SHIRT-S", selling_price: 95 }),
        variant({ id: "archived", name: "Archived", status: "archived" }),
        variant({ id: "large", name: "Large", sku: "SHIRT-L", selling_price: 105 }),
      ],
    );

    expect(items.map(({ variantId, sku, price }) => ({ variantId, sku, price }))).toEqual([
      { variantId: "small", sku: "SHIRT-S", price: 95 },
      { variantId: "large", sku: "SHIRT-L", price: 105 },
    ]);
  });

  it("excludes inactive and non-sellable products", () => {
    const items = buildStorefrontPreviewItems(
      [
        product({ id: "inactive", status: "inactive" }),
        product({ id: "service", is_sellable: false }),
      ],
      [],
    );

    expect(items).toEqual([]);
  });
});
