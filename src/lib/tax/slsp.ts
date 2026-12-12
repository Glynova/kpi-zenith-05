// BIR Summary List of Sales (SLS) and Summary List of Purchases (SLP)
// in the RELIEF-style .DAT layout.
// One detail line per counterparty TIN; documents without a 9-digit TIN
// are excluded from details and header totals.

export type SlsSale = {
  buyer_tin?: string | null;
  buyer_name?: string | null;
  buyer_address?: string | null;
  vat_exempt_amount?: number | null;
  zero_rated_amount?: number | null;
  vatable_amount?: number | null;
  vat_amount?: number | null;
};

export type SlpPurchase = {
  supplier_tin?: string | null;
  supplier_name?: string | null;
  supplier_address?: string | null;
  vat_exempt_amount?: number | null;
  zero_rated_amount?: number | null;
  services_amount?: number | null;
  capital_goods_amount?: number | null;
  other_goods_amount?: number | null;
  input_vat_amount?: number | null;
};

export type SlsOwner = {
  tin: string;
  registered_name: string;
  trade_name?: string | null;
  address?: string | null;
  rdo_code?: string | null;
};

const digits = (t: string | null | undefined) =>
  String(t ?? "")
    .replace(/\D/g, "")
    .slice(0, 9);
const q = (v: unknown) => {
  const text = String(v ?? "");
  const significant = text.replace(/^[\t\r\n ]+/, "");
  const safe = /^[=+\-@]/.test(significant) ? `'${text}` : text;
  return `"${safe.replace(/"/g, "").toUpperCase().slice(0, 50)}"`;
};
const n = (v: number) => (Math.round(v * 100) / 100).toFixed(2);

/** periodEnd as YYYY-MM-DD; returns MM/DD/YYYY. */
const mdY = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;

export function buildSlsDat(owner: SlsOwner, sales: SlsSale[], periodEnd: string) {
  const groups = new Map<
    string,
    { name: string; addr: string; ex: number; zr: number; tx: number; vat: number }
  >();
  let skipped = 0;
  for (const s of sales) {
    const tin = digits(s.buyer_tin);
    if (tin.length !== 9) {
      skipped++;
      continue;
    }
    const g = groups.get(tin) ?? {
      name: s.buyer_name ?? "",
      addr: s.buyer_address ?? "",
      ex: 0,
      zr: 0,
      tx: 0,
      vat: 0,
    };
    g.ex += Number(s.vat_exempt_amount ?? 0);
    g.zr += Number(s.zero_rated_amount ?? 0);
    g.tx += Number(s.vatable_amount ?? 0);
    g.vat += Number(s.vat_amount ?? 0);
    groups.set(tin, g);
  }
  const tot = { ex: 0, zr: 0, tx: 0, vat: 0 };
  const ownerTin = digits(owner.tin);
  const period = mdY(periodEnd);
  const details = [...groups.entries()].map(([tin, g]) => {
    tot.ex += g.ex;
    tot.zr += g.zr;
    tot.tx += g.tx;
    tot.vat += g.vat;
    return [
      "D",
      "S",
      q(tin),
      q(g.name),
      q(""),
      q(""),
      q(""),
      q(g.addr),
      q(""),
      n(g.ex),
      n(g.zr),
      n(g.tx),
      n(g.vat),
      ownerTin,
      period,
    ].join(",");
  });
  const header = [
    "H",
    "S",
    q(ownerTin),
    q(owner.registered_name),
    q(""),
    q(""),
    q(""),
    q(owner.trade_name ?? ""),
    q(owner.address ?? ""),
    q(""),
    n(tot.ex),
    n(tot.zr),
    n(tot.tx),
    n(tot.vat),
    owner.rdo_code ?? "",
    period,
    "12",
  ].join(",");
  return { content: [header, ...details].join("\r\n") + "\r\n", buyers: groups.size, skipped };
}

export function buildSlpDat(owner: SlsOwner, purchases: SlpPurchase[], periodEnd: string) {
  const groups = new Map<
    string,
    {
      name: string;
      addr: string;
      ex: number;
      zr: number;
      srv: number;
      cap: number;
      oth: number;
      vat: number;
    }
  >();
  let skipped = 0;
  for (const p of purchases) {
    const tin = digits(p.supplier_tin);
    if (tin.length !== 9) {
      skipped++;
      continue;
    }
    const g = groups.get(tin) ?? {
      name: p.supplier_name ?? "",
      addr: p.supplier_address ?? "",
      ex: 0,
      zr: 0,
      srv: 0,
      cap: 0,
      oth: 0,
      vat: 0,
    };
    g.ex += Number(p.vat_exempt_amount ?? 0);
    g.zr += Number(p.zero_rated_amount ?? 0);
    g.srv += Number(p.services_amount ?? 0);
    g.cap += Number(p.capital_goods_amount ?? 0);
    g.oth += Number(p.other_goods_amount ?? 0);
    g.vat += Number(p.input_vat_amount ?? 0);
    groups.set(tin, g);
  }
  const tot = { ex: 0, zr: 0, srv: 0, cap: 0, oth: 0, vat: 0 };
  const ownerTin = digits(owner.tin);
  const period = mdY(periodEnd);
  const details = [...groups.entries()].map(([tin, g]) => {
    tot.ex += g.ex;
    tot.zr += g.zr;
    tot.srv += g.srv;
    tot.cap += g.cap;
    tot.oth += g.oth;
    tot.vat += g.vat;
    return [
      "D",
      "P",
      q(tin),
      q(g.name),
      q(""),
      q(""),
      q(""),
      q(g.addr),
      q(""),
      n(g.ex),
      n(g.zr),
      n(g.srv),
      n(g.cap),
      n(g.oth),
      n(g.vat),
      ownerTin,
      period,
    ].join(",");
  });
  const header = [
    "H",
    "P",
    q(ownerTin),
    q(owner.registered_name),
    q(""),
    q(""),
    q(""),
    q(owner.trade_name ?? ""),
    q(owner.address ?? ""),
    q(""),
    n(tot.ex),
    n(tot.zr),
    n(tot.srv),
    n(tot.cap),
    n(tot.oth),
    n(tot.vat),
    n(0),
    owner.rdo_code ?? "",
    period,
    "12",
  ].join(",");
  return {
    content: [header, ...details].join("\r\n") + "\r\n",
    suppliers: groups.size,
    skipped,
  };
}
