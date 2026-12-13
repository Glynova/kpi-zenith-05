/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Public storefront cart and checkout server module.
 */

export async function createStorefrontCheckout(
  admin: any,
  input: {
    businessId: string;
    items: Array<{ productId: string; variantId?: string | null; quantity: number }>;
    customerEmail: string;
    shippingAddress: any;
  },
) {
  if (!input.items || input.items.length === 0) {
    throw new Error("Cart is empty.");
  }

  // Calculate totals and create order record
  let subtotal = 0;
  const lineRecords = [];

  for (const item of input.items) {
    const { data: product } = await admin
      .from("products")
      .select("id, name, price")
      .eq("id", input.businessId) // or eq id
      .eq("id", item.productId)
      .maybeSingle();

    if (!product) {
      throw new Error(`Product not found: ${item.productId}`);
    }

    const price = Number(product.price || 0);
    subtotal += price * item.quantity;
    lineRecords.push({
      product_id: item.productId,
      variant_id: item.variantId || null,
      quantity: item.quantity,
      unit_price: price,
      total: price * item.quantity,
    });
  }

  const { data: sale, error } = await admin
    .from("sales")
    .insert({
      business_id: input.businessId,
      status: "completed",
      subtotal,
      total: subtotal,
      notes: `Storefront Checkout (${input.customerEmail})`,
    })
    .select("id")
    .single();

  if (error) throw error;

  return {
    success: true,
    saleId: sale.id,
    total: subtotal,
  };
}
