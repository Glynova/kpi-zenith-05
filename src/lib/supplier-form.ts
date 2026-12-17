import { isValidSupplierEmail } from "@/lib/po-workflow";
import { formatPhTin } from "@/lib/tax/withholding";

export interface SupplierFormValues {
  name: string;
  contact: string;
  phone: string;
  email: string;
  address: string;
  tin: string;
  vatRegistered: boolean;
  taxpayerClassification: "individual" | "corporate";
  defaultEwtAtc: string;
}

export interface SupplierUpdatePatch {
  name: string;
  contact: string;
  phone: string;
  email: string;
  address: string;
  tin?: string;
  vatRegistered?: boolean;
  taxpayerClassification?: "individual" | "corporate";
  defaultEwtAtc?: string | null;
}

export type SupplierFormBuildResult =
  { ok: true; patch: SupplierUpdatePatch } | { ok: false; error: string };

export function buildSupplierUpdatePatch(
  values: SupplierFormValues,
  isPhilippines: boolean,
): SupplierFormBuildResult {
  const cleanName = values.name.trim();
  if (!cleanName) {
    return { ok: false, error: "Please enter a supplier name." };
  }

  const cleanEmail = values.email.trim();
  if (cleanEmail && !isValidSupplierEmail(cleanEmail)) {
    return { ok: false, error: "Please enter a valid email address." };
  }

  const patch: SupplierUpdatePatch = {
    name: cleanName,
    contact: values.contact.trim(),
    phone: values.phone.trim(),
    email: cleanEmail,
    address: values.address.trim(),
  };

  if (isPhilippines) {
    const formattedTin = formatPhTin(values.tin);
    patch.tin = formattedTin || values.tin.trim();
    patch.vatRegistered = values.vatRegistered;
    patch.taxpayerClassification =
      values.taxpayerClassification === "individual" ? "individual" : "corporate";
    patch.defaultEwtAtc = values.defaultEwtAtc.trim() || null;
  }

  return { ok: true, patch };
}
