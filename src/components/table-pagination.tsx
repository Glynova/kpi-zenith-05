import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ROW_LIMIT_OPTIONS,
  type RowLimitOption,
  formatRowLimit,
  parseRowLimit,
} from "@/lib/pagination";
import { cn } from "@/lib/utils";

type TablePaginationProps = {
  total: number;
  page: number;
  pageSize: RowLimitOption;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: RowLimitOption) => void;
  className?: string;
};

export function TablePagination({
  total,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  className,
}: TablePaginationProps) {
  if (total === 0) return null;

  const isAll = pageSize === "all";
  const totalPages = isAll ? 1 : Math.max(1, Math.ceil(total / pageSize));
  const safePage = isAll ? 0 : Math.min(Math.max(0, page), totalPages - 1);
  const start = isAll ? 1 : safePage * pageSize + 1;
  const end = isAll ? total : Math.min((safePage + 1) * pageSize, total);

  return (
    <div
      className={cn(
        "flex flex-col gap-3 border-t border-border/70 px-4 py-3 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      <span className="tabular-nums">
        Showing {start}–{end} of {total}
      </span>

      <div className="flex flex-wrap items-center gap-3 sm:justify-end">
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">Rows</span>
          <Select
            value={String(pageSize)}
            onValueChange={(value) => onPageSizeChange(parseRowLimit(value))}
          >
            <SelectTrigger aria-label="Rows per page" className="h-8 w-22 tabular-nums">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ROW_LIMIT_OPTIONS.map((option) => (
                <SelectItem key={String(option)} value={String(option)} className="tabular-nums">
                  {formatRowLimit(option)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <span className="text-xs tabular-nums text-muted-foreground">
          Page {safePage + 1} of {totalPages}
        </span>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isAll || safePage === 0}
            onClick={() => onPageChange(safePage - 1)}
          >
            Previous
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isAll || safePage + 1 >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
