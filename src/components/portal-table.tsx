import type { ReactNode } from "react";

import { EmptyState } from "@/components/page-header";
import { TablePagination } from "@/components/table-pagination";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { STATUS_TONE } from "@/lib/affiliate";
import { usePagination } from "@/lib/pagination";

export function StatusBadge({ status }: { status: string | null | undefined }) {
  const value = status ?? "—";
  return (
    <Badge variant={STATUS_TONE[value] ?? "outline"} className="rounded-md capitalize">
      {value.replace(/_/g, " ")}
    </Badge>
  );
}

/** Card-wrapped responsive table with pagination (20, 50, 100, 500, 1000, All) and empty state. */
export function DataCard<T>({
  title,
  description,
  actions,
  columns,
  rows,
  renderRow,
  empty,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  columns: string[];
  rows: T[];
  renderRow: (row: T, index: number) => ReactNode;
  empty: { title: string; description?: string };
}) {
  const pagination = usePagination(rows);
  const offset = pagination.pageSize === "all" ? 0 : pagination.page * pagination.pageSize;

  return (
    <Card className="shop-card overflow-hidden rounded-[20px] py-0">
      <CardHeader className="grid grid-cols-1 items-start gap-3 space-y-0 border-b border-divider px-5 py-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
        <div className="min-w-0">
          <CardTitle className="text-base">{title}</CardTitle>
          {description && (
            <span className="mt-1 block text-sm text-muted-foreground">{description}</span>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </CardHeader>
      <CardContent className="p-0">
        {rows.length === 0 ? (
          <div className="px-5 py-8">
            <EmptyState title={empty.title} description={empty.description} />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {columns.map((c) => (
                      <TableHead key={c}>{c}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagination.items.map((row, index) => renderRow(row, offset + index))}
                </TableBody>
              </Table>
            </div>
            <TablePagination
              total={pagination.total}
              page={pagination.page}
              pageSize={pagination.pageSize}
              onPageChange={pagination.setPage}
              onPageSizeChange={pagination.setPageSize}
            />
          </>
        )}
      </CardContent>
    </Card>
  );
}

export { TableCell, TableRow };
