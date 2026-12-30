export const MASTER_DATA_TABS = ["categories", "suppliers"] as const;
export type MasterDataTab = (typeof MASTER_DATA_TABS)[number];

/** Old standalone routes -> Master Data tab (kept so deep links keep working). */
export const LEGACY_MASTER_DATA_ROUTES: Record<string, MasterDataTab> = {
  "/categories": "categories",
  "/suppliers": "suppliers",
};

export function parseMasterDataTab(value: unknown): MasterDataTab {
  return MASTER_DATA_TABS.includes(value as MasterDataTab)
    ? (value as MasterDataTab)
    : "categories";
}
