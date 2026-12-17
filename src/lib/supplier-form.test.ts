import { describe, expect, it } from "vitest";
import { buildSupplierUpdatePatch, type SupplierFormValues } from "./supplier-form";

function makeValues(overrides: Partial<SupplierFormValues> = {}): SupplierFormValues {
  return {
    name: "Acme Trading Corp",
    contact: "Maria Santos",
    phone: "+63 917 555 0100",
    email: "orders@acme.ph",
    address: "123 Ayala Ave, Makati",
    tin: "123456789000",
    vatRegistered: true,
    taxpayerClassification: "corporate",
    defaultEwtAtc: "WC158",
    ...overrides,
  };
}

describe("buildSupplierUpdatePatch", () => {
  it("validates required supplier name and optional email format", () => {
    expect(buildSupplierUpdatePatch(makeValues({ name: "   " }), false)).toEqual({
      ok: false,
      error: "Please enter a supplier name.",
    });

    expect(buildSupplierUpdatePatch(makeValues({ email: "not-an-email" }), false)).toEqual({
      ok: false,
      error: "Please enter a valid email address.",
    });
  });

  it("builds trimmed contact and address fields without tax fields outside PH", () => {
    const result = buildSupplierUpdatePatch(
      makeValues({
        name: "  Pacific Foods  ",
        contact: "  Juan Dela Cruz ",
        phone: " 09171234567 ",
        email: "",
        address: " 45 Harbor St ",
      }),
      false,
    );

    expect(result).toEqual({
      ok: true,
      patch: {
        name: "Pacific Foods",
        contact: "Juan Dela Cruz",
        phone: "09171234567",
        email: "",
        address: "45 Harbor St",
      },
    });
  });

  it("includes formatted PH BIR tax profile fields when in Philippines", () => {
    const result = buildSupplierUpdatePatch(
      makeValues({
        tin: "123456789000",
        vatRegistered: false,
        taxpayerClassification: "individual",
        defaultEwtAtc: "WI010",
      }),
      true,
    );

    expect(result).toEqual({
      ok: true,
      patch: {
        name: "Acme Trading Corp",
        contact: "Maria Santos",
        phone: "+63 917 555 0100",
        email: "orders@acme.ph",
        address: "123 Ayala Ave, Makati",
        tin: "123-456-789-000",
        vatRegistered: false,
        taxpayerClassification: "individual",
        defaultEwtAtc: "WI010",
      },
    });
  });

  it("allows clearing optional PH tax fields", () => {
    const result = buildSupplierUpdatePatch(
      makeValues({
        tin: "   ",
        defaultEwtAtc: "",
        address: "",
      }),
      true,
    );

    expect(result).toEqual({
      ok: true,
      patch: {
        name: "Acme Trading Corp",
        contact: "Maria Santos",
        phone: "+63 917 555 0100",
        email: "orders@acme.ph",
        address: "",
        tin: "",
        vatRegistered: true,
        taxpayerClassification: "corporate",
        defaultEwtAtc: null,
      },
    });
  });
});
