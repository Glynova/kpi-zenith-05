import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import type { StaffLoginResult } from "@/lib/staff-auth";

const StaffPinSignInInputSchema = z.object({
  email: z.string().trim().email("Please enter a valid work email address."),
  pin: z.string().trim().min(4, "PIN must be 4 to 6 digits.").max(6, "PIN must be 4 to 6 digits."),
  businessId: z.string().uuid().optional(),
});

export const staffPinSignIn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => StaffPinSignInInputSchema.parse(input))
  .handler(async ({ data }): Promise<StaffLoginResult> => {
    const { runServerStaffPinSignIn } = await import("@/lib/staff-auth.server");
    return runServerStaffPinSignIn(data);
  });
