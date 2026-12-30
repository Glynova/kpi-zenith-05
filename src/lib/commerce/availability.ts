export const ONLINE_SELLING_ENABLED = false;

export const ONLINE_SELLING_STATUS_LABEL = "Coming soon";

export type OnlineSellingItemMeta = {
  disabled: boolean;
  statusLabel?: string;
  to: "/commerce/sales-channels";
};

export function getOnlineSellingItemMeta(
  enabled: boolean = ONLINE_SELLING_ENABLED,
): OnlineSellingItemMeta {
  return enabled
    ? {
        disabled: false,
        to: "/commerce/sales-channels",
      }
    : {
        disabled: true,
        statusLabel: ONLINE_SELLING_STATUS_LABEL,
        to: "/commerce/sales-channels",
      };
}
