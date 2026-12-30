import type { CountryCode } from "./tax/types";

export type CountryCatalogEntry = {
  code: string;
  name: string;
  packCountryCode: CountryCode;
  defaultCurrency: string;
  defaultTimezone: string;
};

export type CurrencyCatalogEntry = {
  code: string;
  name: string;
  symbol: string;
  label: string;
};

export type TimezoneCatalogEntry = {
  id: string;
  offsetLabel: string;
  label: string;
};

const EXPLICIT_CURRENCY_SYMBOLS: Record<string, string> = {
  PHP: "₱",
  USD: "$",
  SGD: "S$",
  EUR: "€",
  GBP: "£",
  JPY: "¥",
  CNY: "¥",
  KRW: "₩",
  INR: "₹",
  THB: "฿",
  VND: "₫",
  MYR: "RM",
  IDR: "Rp",
  AUD: "A$",
  CAD: "C$",
  NZD: "NZ$",
  HKD: "HK$",
  TWD: "NT$",
  CHF: "CHF",
  BRL: "R$",
  ZAR: "R",
  PLN: "zł",
  TRY: "₺",
  ILS: "₪",
  NGN: "₦",
  UAH: "₴",
};

/**
 * Curated per-country default [currency, IANA timezone] across all ISO 3166-1 alpha-2 regions.
 * Countries not listed in a statutory tax pack automatically use the generic "XX" VAT/GST pack
 * with their country name preserved as jurisdictionName.
 */
const COUNTRY_DEFAULTS: Record<string, [string, string]> = {
  AD: ["EUR", "Europe/Andorra"],
  AE: ["AED", "Asia/Dubai"],
  AF: ["AFN", "Asia/Kabul"],
  AG: ["XCD", "America/Antigua"],
  AI: ["XCD", "America/Anguilla"],
  AL: ["ALL", "Europe/Tirane"],
  AM: ["AMD", "Asia/Yerevan"],
  AO: ["AOA", "Africa/Luanda"],
  AQ: ["USD", "Antarctica/McMurdo"],
  AR: ["ARS", "America/Argentina/Buenos_Aires"],
  AS: ["USD", "Pacific/Pago_Pago"],
  AT: ["EUR", "Europe/Vienna"],
  AU: ["AUD", "Australia/Sydney"],
  AW: ["AWG", "America/Aruba"],
  AX: ["EUR", "Europe/Mariehamn"],
  AZ: ["AZN", "Asia/Baku"],
  BA: ["BAM", "Europe/Sarajevo"],
  BB: ["BBD", "America/Barbados"],
  BD: ["BDT", "Asia/Dhaka"],
  BE: ["EUR", "Europe/Brussels"],
  BF: ["XOF", "Africa/Ouagadougou"],
  BG: ["BGN", "Europe/Sofia"],
  BH: ["BHD", "Asia/Bahrain"],
  BI: ["BIF", "Africa/Bujumbura"],
  BJ: ["XOF", "Africa/Porto-Novo"],
  BL: ["EUR", "America/St_Barthelemy"],
  BM: ["BMD", "Atlantic/Bermuda"],
  BN: ["BND", "Asia/Brunei"],
  BO: ["BOB", "America/La_Paz"],
  BQ: ["USD", "America/Kralendijk"],
  BR: ["BRL", "America/Sao_Paulo"],
  BS: ["BSD", "America/Nassau"],
  BT: ["BTN", "Asia/Thimphu"],
  BV: ["NOK", "UTC"],
  BW: ["BWP", "Africa/Gaborone"],
  BY: ["BYN", "Europe/Minsk"],
  BZ: ["BZD", "America/Belize"],
  CA: ["CAD", "America/Toronto"],
  CC: ["AUD", "Indian/Cocos"],
  CD: ["CDF", "Africa/Kinshasa"],
  CF: ["XAF", "Africa/Bangui"],
  CG: ["XAF", "Africa/Brazzaville"],
  CH: ["CHF", "Europe/Zurich"],
  CI: ["XOF", "Africa/Abidjan"],
  CK: ["NZD", "Pacific/Rarotonga"],
  CL: ["CLP", "America/Santiago"],
  CM: ["XAF", "Africa/Douala"],
  CN: ["CNY", "Asia/Shanghai"],
  CO: ["COP", "America/Bogota"],
  CR: ["CRC", "America/Costa_Rica"],
  CU: ["CUP", "America/Havana"],
  CV: ["CVE", "Atlantic/Cape_Verde"],
  CW: ["ANG", "America/Curacao"],
  CX: ["AUD", "Indian/Christmas"],
  CY: ["EUR", "Asia/Nicosia"],
  CZ: ["CZK", "Europe/Prague"],
  DE: ["EUR", "Europe/Berlin"],
  DJ: ["DJF", "Africa/Djibouti"],
  DK: ["DKK", "Europe/Copenhagen"],
  DM: ["XCD", "America/Dominica"],
  DO: ["DOP", "America/Santo_Domingo"],
  DZ: ["DZD", "Africa/Algiers"],
  EC: ["USD", "America/Guayaquil"],
  EE: ["EUR", "Europe/Tallinn"],
  EG: ["EGP", "Africa/Cairo"],
  EH: ["MAD", "Africa/El_Aaiun"],
  ER: ["ERN", "Africa/Asmara"],
  ES: ["EUR", "Europe/Madrid"],
  ET: ["ETB", "Africa/Addis_Ababa"],
  FI: ["EUR", "Europe/Helsinki"],
  FJ: ["FJD", "Pacific/Fiji"],
  FK: ["FKP", "Atlantic/Stanley"],
  FM: ["USD", "Pacific/Pohnpei"],
  FO: ["DKK", "Atlantic/Faroe"],
  FR: ["EUR", "Europe/Paris"],
  GA: ["XAF", "Africa/Libreville"],
  GB: ["GBP", "Europe/London"],
  GD: ["XCD", "America/Grenada"],
  GE: ["GEL", "Asia/Tbilisi"],
  GF: ["EUR", "America/Cayenne"],
  GG: ["GBP", "Europe/Guernsey"],
  GH: ["GHS", "Africa/Accra"],
  GI: ["GIP", "Europe/Gibraltar"],
  GL: ["DKK", "America/Nuuk"],
  GM: ["GMD", "Africa/Banjul"],
  GN: ["GNF", "Africa/Conakry"],
  GP: ["EUR", "America/Guadeloupe"],
  GQ: ["XAF", "Africa/Malabo"],
  GR: ["EUR", "Europe/Athens"],
  GS: ["GBP", "Atlantic/South_Georgia"],
  GT: ["GTQ", "America/Guatemala"],
  GU: ["USD", "Pacific/Guam"],
  GW: ["XOF", "Africa/Bissau"],
  GY: ["GYD", "America/Guyana"],
  HK: ["HKD", "Asia/Hong_Kong"],
  HM: ["AUD", "UTC"],
  HN: ["HNL", "America/Tegucigalpa"],
  HR: ["EUR", "Europe/Zagreb"],
  HT: ["HTG", "America/Port-au-Prince"],
  HU: ["HUF", "Europe/Budapest"],
  ID: ["IDR", "Asia/Jakarta"],
  IE: ["EUR", "Europe/Dublin"],
  IL: ["ILS", "Asia/Jerusalem"],
  IM: ["GBP", "Europe/Isle_of_Man"],
  IN: ["INR", "Asia/Kolkata"],
  IO: ["USD", "Indian/Chagos"],
  IQ: ["IQD", "Asia/Baghdad"],
  IR: ["IRR", "Asia/Tehran"],
  IS: ["ISK", "Atlantic/Reykjavik"],
  IT: ["EUR", "Europe/Rome"],
  JE: ["GBP", "Europe/Jersey"],
  JM: ["JMD", "America/Jamaica"],
  JO: ["JOD", "Asia/Amman"],
  JP: ["JPY", "Asia/Tokyo"],
  KE: ["KES", "Africa/Nairobi"],
  KG: ["KGS", "Asia/Bishkek"],
  KH: ["KHR", "Asia/Phnom_Penh"],
  KI: ["AUD", "Pacific/Tarawa"],
  KM: ["KMF", "Indian/Comoro"],
  KN: ["XCD", "America/St_Kitts"],
  KP: ["KPW", "Asia/Pyongyang"],
  KR: ["KRW", "Asia/Seoul"],
  KW: ["KWD", "Asia/Kuwait"],
  KY: ["KYD", "America/Cayman"],
  KZ: ["KZT", "Asia/Almaty"],
  LA: ["LAK", "Asia/Vientiane"],
  LB: ["LBP", "Asia/Beirut"],
  LC: ["XCD", "America/St_Lucia"],
  LI: ["CHF", "Europe/Vaduz"],
  LK: ["LKR", "Asia/Colombo"],
  LR: ["LRD", "Africa/Monrovia"],
  LS: ["LSL", "Africa/Maseru"],
  LT: ["EUR", "Europe/Vilnius"],
  LU: ["EUR", "Europe/Luxembourg"],
  LV: ["EUR", "Europe/Riga"],
  LY: ["LYD", "Africa/Tripoli"],
  MA: ["MAD", "Africa/Casablanca"],
  MC: ["EUR", "Europe/Monaco"],
  MD: ["MDL", "Europe/Chisinau"],
  ME: ["EUR", "Europe/Podgorica"],
  MF: ["EUR", "America/Marigot"],
  MG: ["MGA", "Indian/Antananarivo"],
  MH: ["USD", "Pacific/Majuro"],
  MK: ["MKD", "Europe/Skopje"],
  ML: ["XOF", "Africa/Bamako"],
  MM: ["MMK", "Asia/Yangon"],
  MN: ["MNT", "Asia/Ulaanbaatar"],
  MO: ["MOP", "Asia/Macau"],
  MP: ["USD", "Pacific/Saipan"],
  MQ: ["EUR", "America/Martinique"],
  MR: ["MRU", "Africa/Nouakchott"],
  MS: ["XCD", "America/Montserrat"],
  MT: ["EUR", "Europe/Malta"],
  MU: ["MUR", "Indian/Mauritius"],
  MV: ["MVR", "Indian/Maldives"],
  MW: ["MWK", "Africa/Blantyre"],
  MX: ["MXN", "America/Mexico_City"],
  MY: ["MYR", "Asia/Kuala_Lumpur"],
  MZ: ["MZN", "Africa/Maputo"],
  NA: ["NAD", "Africa/Windhoek"],
  NC: ["XPF", "Pacific/Noumea"],
  NE: ["XOF", "Africa/Niamey"],
  NF: ["AUD", "Pacific/Norfolk"],
  NG: ["NGN", "Africa/Lagos"],
  NI: ["NIO", "America/Managua"],
  NL: ["EUR", "Europe/Amsterdam"],
  NO: ["NOK", "Europe/Oslo"],
  NP: ["NPR", "Asia/Kathmandu"],
  NR: ["AUD", "Pacific/Nauru"],
  NU: ["NZD", "Pacific/Niue"],
  NZ: ["NZD", "Pacific/Auckland"],
  OM: ["OMR", "Asia/Muscat"],
  PA: ["PAB", "America/Panama"],
  PE: ["PEN", "America/Lima"],
  PF: ["XPF", "Pacific/Tahiti"],
  PG: ["PGK", "Pacific/Port_Moresby"],
  PH: ["PHP", "Asia/Manila"],
  PK: ["PKR", "Asia/Karachi"],
  PL: ["PLN", "Europe/Warsaw"],
  PM: ["EUR", "America/Miquelon"],
  PN: ["NZD", "Pacific/Pitcairn"],
  PR: ["USD", "America/Puerto_Rico"],
  PS: ["ILS", "Asia/Hebron"],
  PT: ["EUR", "Europe/Lisbon"],
  PW: ["USD", "Pacific/Palau"],
  PY: ["PYG", "America/Asuncion"],
  QA: ["QAR", "Asia/Qatar"],
  RE: ["EUR", "Indian/Reunion"],
  RO: ["RON", "Europe/Bucharest"],
  RS: ["RSD", "Europe/Belgrade"],
  RU: ["RUB", "Europe/Moscow"],
  RW: ["RWF", "Africa/Kigali"],
  SA: ["SAR", "Asia/Riyadh"],
  SB: ["SBD", "Pacific/Guadalcanal"],
  SC: ["SCR", "Indian/Mahe"],
  SD: ["SDG", "Africa/Khartoum"],
  SE: ["SEK", "Europe/Stockholm"],
  SG: ["SGD", "Asia/Singapore"],
  SH: ["SHP", "Atlantic/St_Helena"],
  SI: ["EUR", "Europe/Ljubljana"],
  SJ: ["NOK", "Arctic/Longyearbyen"],
  SK: ["EUR", "Europe/Bratislava"],
  SL: ["SLE", "Africa/Freetown"],
  SM: ["EUR", "Europe/San_Marino"],
  SN: ["XOF", "Africa/Dakar"],
  SO: ["SOS", "Africa/Mogadishu"],
  SR: ["SRD", "America/Paramaribo"],
  SS: ["SSP", "Africa/Juba"],
  ST: ["STN", "Africa/Sao_Tome"],
  SV: ["USD", "America/El_Salvador"],
  SX: ["ANG", "America/Lower_Princes"],
  SY: ["SYP", "Asia/Damascus"],
  SZ: ["SZL", "Africa/Mbabane"],
  TC: ["USD", "America/Grand_Turk"],
  TD: ["XAF", "Africa/Ndjamena"],
  TF: ["EUR", "Indian/Kerguelen"],
  TG: ["XOF", "Africa/Lome"],
  TH: ["THB", "Asia/Bangkok"],
  TJ: ["TJS", "Asia/Dushanbe"],
  TK: ["NZD", "Pacific/Fakaofo"],
  TL: ["USD", "Asia/Dili"],
  TM: ["TMT", "Asia/Ashgabat"],
  TN: ["TND", "Africa/Tunis"],
  TO: ["TOP", "Pacific/Tongatapu"],
  TR: ["TRY", "Europe/Istanbul"],
  TT: ["TTD", "America/Port_of_Spain"],
  TV: ["AUD", "Pacific/Funafuti"],
  TW: ["TWD", "Asia/Taipei"],
  TZ: ["TZS", "Africa/Dar_es_Salaam"],
  UA: ["UAH", "Europe/Kyiv"],
  UG: ["UGX", "Africa/Kampala"],
  UM: ["USD", "Pacific/Wake"],
  US: ["USD", "America/New_York"],
  UY: ["UYU", "America/Montevideo"],
  UZ: ["UZS", "Asia/Tashkent"],
  VA: ["EUR", "Europe/Vatican"],
  VC: ["XCD", "America/St_Vincent"],
  VE: ["VES", "America/Caracas"],
  VG: ["USD", "America/Tortola"],
  VI: ["USD", "America/St_Thomas"],
  VN: ["VND", "Asia/Ho_Chi_Minh"],
  VU: ["VUV", "Pacific/Efate"],
  WF: ["XPF", "Pacific/Wallis"],
  WS: ["WST", "Pacific/Apia"],
  XK: ["EUR", "Europe/Belgrade"],
  YE: ["YER", "Asia/Aden"],
  YT: ["EUR", "Indian/Mayotte"],
  ZA: ["ZAR", "Africa/Johannesburg"],
  ZM: ["ZMW", "Africa/Lusaka"],
  ZW: ["ZWL", "Africa/Harare"],
};

const FALLBACK_CURRENCY_CODES = [
  "AED",
  "AFN",
  "ALL",
  "AMD",
  "ANG",
  "AOA",
  "ARS",
  "AUD",
  "AWG",
  "AZN",
  "BAM",
  "BBD",
  "BDT",
  "BGN",
  "BHD",
  "BIF",
  "BMD",
  "BND",
  "BOB",
  "BRL",
  "BSD",
  "BTN",
  "BWP",
  "BYN",
  "BZD",
  "CAD",
  "CDF",
  "CHF",
  "CLP",
  "CNY",
  "COP",
  "CRC",
  "CUP",
  "CVE",
  "CZK",
  "DJF",
  "DKK",
  "DOP",
  "DZD",
  "EGP",
  "ERN",
  "ETB",
  "EUR",
  "FJD",
  "FKP",
  "GBP",
  "GEL",
  "GHS",
  "GIP",
  "GMD",
  "GNF",
  "GTQ",
  "GYD",
  "HKD",
  "HNL",
  "HTG",
  "HUF",
  "IDR",
  "ILS",
  "INR",
  "IQD",
  "IRR",
  "ISK",
  "JMD",
  "JOD",
  "JPY",
  "KES",
  "KGS",
  "KHR",
  "KMF",
  "KPW",
  "KRW",
  "KWD",
  "KYD",
  "KZT",
  "LAK",
  "LBP",
  "LKR",
  "LRD",
  "LSL",
  "LYD",
  "MAD",
  "MDL",
  "MGA",
  "MKD",
  "MMK",
  "MNT",
  "MOP",
  "MRU",
  "MUR",
  "MVR",
  "MWK",
  "MXN",
  "MYR",
  "MZN",
  "NAD",
  "NGN",
  "NIO",
  "NOK",
  "NPR",
  "NZD",
  "OMR",
  "PAB",
  "PEN",
  "PGK",
  "PHP",
  "PKR",
  "PLN",
  "PYG",
  "QAR",
  "RON",
  "RSD",
  "RUB",
  "RWF",
  "SAR",
  "SBD",
  "SCR",
  "SDG",
  "SEK",
  "SGD",
  "SHP",
  "SLE",
  "SOS",
  "SRD",
  "SSP",
  "STN",
  "SYP",
  "SZL",
  "THB",
  "TJS",
  "TMT",
  "TND",
  "TOP",
  "TRY",
  "TTD",
  "TWD",
  "TZS",
  "UAH",
  "UGX",
  "USD",
  "UYU",
  "UZS",
  "VES",
  "VND",
  "VUV",
  "WST",
  "XAF",
  "XCD",
  "XOF",
  "XPF",
  "YER",
  "ZAR",
  "ZMW",
  "ZWL",
];

const FALLBACK_TIMEZONES = Array.from(
  new Set(["UTC", ...Object.values(COUNTRY_DEFAULTS).map(([, tz]) => tz)]),
).sort();

export function resolvePackCountryCode(isoCountryCode?: string | null): CountryCode {
  const clean = (isoCountryCode ?? "").trim().toUpperCase();
  if (clean === "PH") return "PH";
  if (clean === "SG") return "SG";
  if (clean === "US") return "US";
  return "XX";
}

export function getCurrencySymbol(currencyCode?: string | null): string {
  const clean = (currencyCode ?? "").trim().toUpperCase();
  if (!clean) return "$";
  if (EXPLICIT_CURRENCY_SYMBOLS[clean]) {
    return EXPLICIT_CURRENCY_SYMBOLS[clean];
  }
  try {
    const parts = new Intl.NumberFormat("en", {
      style: "currency",
      currency: clean,
      currencyDisplay: "narrowSymbol",
    }).formatToParts(0);
    const val = parts.find((p) => p.type === "currency")?.value;
    if (val) return val;
  } catch {
    // Unknown ISO code; fall back to clean code
  }
  return clean;
}

let cachedCountries: CountryCatalogEntry[] | null = null;

export function getAllCountryOptions(): CountryCatalogEntry[] {
  if (cachedCountries) return cachedCountries;
  let regionNames: Intl.DisplayNames | null = null;
  try {
    regionNames = new Intl.DisplayNames(["en"], { type: "region" });
  } catch {
    regionNames = null;
  }

  const list = Object.entries(COUNTRY_DEFAULTS).map(
    ([code, [defaultCurrency, defaultTimezone]]) => {
      let name = code;
      try {
        name = regionNames?.of(code) || code;
      } catch {
        name = code;
      }
      return {
        code,
        name,
        packCountryCode: resolvePackCountryCode(code),
        defaultCurrency,
        defaultTimezone,
      };
    },
  );

  list.sort((a, b) => a.name.localeCompare(b.name));
  cachedCountries = list;
  return list;
}

export function getCountryEntry(isoCode?: string | null): CountryCatalogEntry | null {
  const clean = (isoCode ?? "").trim().toUpperCase();
  if (!clean) return null;
  return getAllCountryOptions().find((c) => c.code === clean) ?? null;
}

let cachedCurrencies: CurrencyCatalogEntry[] | null = null;

export function getAllCurrencyOptions(): CurrencyCatalogEntry[] {
  if (cachedCurrencies) return cachedCurrencies;

  let codes: string[] = [];
  try {
    const supportedValuesOf = (
      Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] }
    ).supportedValuesOf;
    if (typeof supportedValuesOf === "function") {
      codes = supportedValuesOf("currency");
    }
  } catch {
    codes = [];
  }

  const mergedCodes = Array.from(new Set([...codes, ...FALLBACK_CURRENCY_CODES])).sort();

  let displayNames: Intl.DisplayNames | null = null;
  try {
    displayNames = new Intl.DisplayNames(["en"], { type: "currency" });
  } catch {
    displayNames = null;
  }

  cachedCurrencies = mergedCodes.map((code) => {
    let name = code;
    try {
      name = displayNames?.of(code) || code;
    } catch {
      name = code;
    }
    const symbol = getCurrencySymbol(code);
    return {
      code,
      name,
      symbol,
      label: symbol === code ? `${code} — ${name}` : `${code} — ${name} (${symbol})`,
    };
  });
  return cachedCurrencies;
}

let cachedTimezones: TimezoneCatalogEntry[] | null = null;

function formatTimezoneOffsetLabel(timeZone: string, refDate: Date): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "shortOffset",
    }).formatToParts(refDate);
    const tzPart = parts.find((p) => p.type === "timeZoneName")?.value ?? "UTC";
    return tzPart.replace("GMT", "UTC");
  } catch {
    return "UTC";
  }
}

export function getAllTimezoneOptions(): TimezoneCatalogEntry[] {
  if (cachedTimezones) return cachedTimezones;

  let rawZones: string[] = [];
  try {
    const supportedValuesOf = (
      Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] }
    ).supportedValuesOf;
    if (typeof supportedValuesOf === "function") {
      rawZones = supportedValuesOf("timeZone");
    }
  } catch {
    rawZones = [];
  }

  const merged = Array.from(new Set(["UTC", ...rawZones, ...FALLBACK_TIMEZONES])).sort((a, b) =>
    a.localeCompare(b),
  );
  const now = new Date();
  cachedTimezones = merged.map((id) => {
    const offsetLabel = formatTimezoneOffsetLabel(id, now);
    return {
      id,
      offsetLabel,
      label: `${id.replace(/_/g, " ")} (${offsetLabel})`,
    };
  });
  return cachedTimezones;
}
