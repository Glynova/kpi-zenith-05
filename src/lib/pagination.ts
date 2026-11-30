import { useEffect, useMemo, useState } from "react";

export const ROW_LIMIT_OPTIONS = [20, 50, 100, 500, 1000, "all"] as const;
export type RowLimitOption = (typeof ROW_LIMIT_OPTIONS)[number];
export const DEFAULT_ROW_LIMIT: RowLimitOption = 20;
export const QUERY_CHUNK_SIZE = 1000;

export function parseRowLimit(value: string): RowLimitOption {
  if (value === "all") return "all";
  const parsed = Number(value);
  return ROW_LIMIT_OPTIONS.includes(parsed as RowLimitOption)
    ? (parsed as RowLimitOption)
    : DEFAULT_ROW_LIMIT;
}

export function formatRowLimit(value: RowLimitOption): string {
  return value === "all" ? "All" : String(value);
}

export type PaginatedResult<T> = {
  items: T[];
  page: number;
  pageSize: RowLimitOption;
  total: number;
  totalPages: number;
  start: number;
  end: number;
  isAll: boolean;
};

export function paginateRows<T>(
  rows: readonly T[],
  requestedPage: number,
  pageSize: RowLimitOption = DEFAULT_ROW_LIMIT,
): PaginatedResult<T> {
  const total = rows.length;
  if (total === 0) {
    return {
      items: [],
      page: 0,
      pageSize,
      total: 0,
      totalPages: 1,
      start: 0,
      end: 0,
      isAll: pageSize === "all",
    };
  }

  if (pageSize === "all") {
    return {
      items: [...rows],
      page: 0,
      pageSize,
      total,
      totalPages: 1,
      start: 1,
      end: total,
      isAll: true,
    };
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(0, requestedPage), totalPages - 1);
  const startIdx = page * pageSize;
  const endIdx = Math.min(startIdx + pageSize, total);

  return {
    items: rows.slice(startIdx, endIdx),
    page,
    pageSize,
    total,
    totalPages,
    start: startIdx + 1,
    end: endIdx,
    isAll: false,
  };
}

/**
 * Fetches all matching rows across sequential `.range()` chunks so "All" or
 * large tables are never truncated by PostgREST's 1,000-row response cap.
 */
export async function fetchAllQueryRows<T>(
  fetchChunk: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  options: { chunkSize?: number } = {},
): Promise<T[]> {
  const chunkSize = Math.max(1, options.chunkSize ?? QUERY_CHUNK_SIZE);
  const rows: T[] = [];
  let from = 0;

  while (true) {
    const to = from + chunkSize - 1;
    const { data, error } = await fetchChunk(from, to);
    if (error) throw error;
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < chunkSize) break;
    from += chunkSize;
  }

  return rows;
}

/** Client-side pagination state hook for workspace tables. */
export function usePagination<T>(
  rows: readonly T[],
  defaultLimit: RowLimitOption = DEFAULT_ROW_LIMIT,
) {
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState<RowLimitOption>(defaultLimit);

  const result = useMemo(() => paginateRows(rows, page, pageSize), [rows, page, pageSize]);

  useEffect(() => {
    if (result.page !== page) setPage(result.page);
  }, [result.page, page]);

  function changePageSize(next: RowLimitOption) {
    setPageSize(next);
    setPage(0);
  }

  return {
    ...result,
    setPage,
    setPageSize: changePageSize,
    resetPage: () => setPage(0),
  };
}
