import { createFileRoute } from "@tanstack/react-router";
import { Globe2 } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { DataCard, StatusBadge, TableCell, TableRow } from "@/components/portal-table";
import { COMPLIANCE_PACK_LIST } from "@/lib/tax/compliance-packs";
import { COUNTRY_PACKS } from "@/lib/tax/packs";

export const Route = createFileRoute("/_authenticated/admin/country-packs")({
  component: AdminCountryPacksPage,
});

function AdminCountryPacksPage() {
  const taxPacks = Object.values(COUNTRY_PACKS);

  return (
    <div className="space-y-6">
      <PageHeader title="Country & tax packs" showUtilities={false} />

      <DataCard
        title={`Compliance descriptors (${COMPLIANCE_PACK_LIST.length})`}
        columns={["Code", "Pack", "Currency", "Tax ID label", "Default prefix", "Regimes"]}
        rows={COMPLIANCE_PACK_LIST}
        empty={{ title: "No compliance packs configured" }}
        renderRow={(pack) => (
          <TableRow key={pack.code}>
            <TableCell className="font-mono text-xs font-bold">{pack.code}</TableCell>
            <TableCell>
              <div className="flex items-center gap-2">
                <Globe2 className="size-4 text-primary" />
                <span className="font-semibold text-foreground">{pack.name}</span>
              </div>
            </TableCell>
            <TableCell className="tabular-nums">
              {pack.defaultCurrency} ({pack.currencySymbol})
            </TableCell>
            <TableCell>{pack.taxIdLabel}</TableCell>
            <TableCell className="font-mono text-xs">{pack.defaultInvoicePrefix}</TableCell>
            <TableCell>{pack.taxRegimes.length} regimes</TableCell>
          </TableRow>
        )}
      />

      <DataCard
        title={`Engine country packs (${taxPacks.length})`}
        columns={["Country", "Authority", "Default status", "Timezone", "Preloaded codes"]}
        rows={taxPacks}
        empty={{ title: "No tax packs found" }}
        renderRow={(p) => (
          <TableRow key={p.countryCode}>
            <TableCell className="font-semibold">
              {p.countryName} ({p.countryCode})
            </TableCell>
            <TableCell>{p.authorityName}</TableCell>
            <TableCell>
              <StatusBadge status={p.defaultTaxStatus} />
            </TableCell>
            <TableCell className="text-xs text-muted-foreground">{p.timezone}</TableCell>
            <TableCell className="tabular-nums">{p.preloadedTaxCodes.length}</TableCell>
          </TableRow>
        )}
      />
    </div>
  );
}
