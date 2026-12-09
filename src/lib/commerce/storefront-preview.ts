export type StorefrontPreviewProduct = {
  id: string;
  name: string;
  sku: string | null;
  unit: string;
  selling_price: number;
  status: string;
  is_sellable: boolean;
  has_variants: boolean;
  image_url: string | null;
};

export type StorefrontPreviewVariant = {
  id: string;
  product_id: string;
  name: string;
  sku: string | null;
  selling_price: number;
  status: string;
};

export type StorefrontPreviewItem = {
  key: string;
  productId: string;
  variantId: string | null;
  productName: string;
  variantName: string | null;
  title: string;
  sku: string | null;
  unit: string;
  price: number;
  imageUrl: string | null;
};

/** Build a catalog preview without treating parent stock as a sellable variant. */
export function buildStorefrontPreviewItems(
  products: StorefrontPreviewProduct[],
  variants: StorefrontPreviewVariant[],
): StorefrontPreviewItem[] {
  const activeVariantsByProduct = new Map<string, StorefrontPreviewVariant[]>();
  for (const variant of variants) {
    if (variant.status !== "active") continue;
    const current = activeVariantsByProduct.get(variant.product_id) ?? [];
    current.push(variant);
    activeVariantsByProduct.set(variant.product_id, current);
  }

  return products
    .filter((product) => product.status === "active" && product.is_sellable)
    .flatMap<StorefrontPreviewItem>((product) => {
      if (product.has_variants) {
        return (activeVariantsByProduct.get(product.id) ?? []).map((variant) => ({
          key: `${product.id}:${variant.id}`,
          productId: product.id,
          variantId: variant.id,
          productName: product.name,
          variantName: variant.name,
          title: `${product.name} — ${variant.name}`,
          sku: variant.sku,
          unit: product.unit,
          price: Number(variant.selling_price),
          imageUrl: product.image_url,
        }));
      }

      return [
        {
          key: product.id,
          productId: product.id,
          variantId: null,
          productName: product.name,
          variantName: null,
          title: product.name,
          sku: product.sku,
          unit: product.unit,
          price: Number(product.selling_price),
          imageUrl: product.image_url,
        },
      ];
    });
}
