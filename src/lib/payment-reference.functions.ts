/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { ReceiptAiExtractionResult } from "@/lib/payment-reference";
import { canCollectQrPayment } from "@/lib/qrph-core";

export const extractPaymentReferenceFromReceiptImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        businessId: z.string().uuid(),
        mimeType: z.enum(["image/png", "image/jpeg", "image/webp"]),
        imageBase64: z.string().min(16).max(8_500_000),
        expectedAmountPhp: z.number().nonnegative().optional(),
        paymentKind: z.enum(["ewallet", "card"]).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<ReceiptAiExtractionResult> => {
    const supabase = context.supabase as any;
    const { data: role, error: roleError } = await supabase.rpc("business_role", {
      _business_id: data.businessId,
    });
    if (roleError || !canCollectQrPayment(String(role ?? ""))) {
      throw new Error("You don't have permission to verify payments for this business.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertServerActiveSubscription } = await import("@/lib/subscription-guard.server");
    await assertServerActiveSubscription(supabaseAdmin as any, data.businessId);

    const { extractReceiptReferenceWithGemini } = await import("@/lib/payment-reference.server");
    return extractReceiptReferenceWithGemini({
      imageBase64: data.imageBase64,
      mimeType: data.mimeType,
      expectedAmountPhp: data.expectedAmountPhp,
      paymentKind: data.paymentKind,
    });
  });
