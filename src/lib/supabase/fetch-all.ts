/**
 * Reads every row of a query page by page. Supabase's API returns at most `max_rows` rows per request
 * (1000 by default) whatever `.limit()` asks for, so one request silently cuts a long journal off:
 * statistics, imports and the Bridge would then work on part of the trades.
 *
 * `page(from, to)` must run the same query with a stable, unique order (e.g. opened_at, then id) and `.range(from, to)`.
 * Each request starts right after the rows already received, so a server cap smaller than `pageSize` is fine too.
 * A page shorter than `pageSize` ends the read; reaching `maxRows` is reported in `truncated` instead of hidden.
 */
export type PageResult<T> = { data: T[] | null; error: unknown };
export type AllRows<T> = { data: T[]; error: unknown; truncated: boolean };

export async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<PageResult<T>>,
  { pageSize = 1000, maxRows = 100_000 }: { pageSize?: number; maxRows?: number } = {},
): Promise<AllRows<T>> {
  const rows: T[] = [];
  while (rows.length < maxRows) {
    const from = rows.length;
    const { data, error } = await page(from, Math.min(from + pageSize, maxRows) - 1);
    if (error) return { data: rows, error, truncated: false };
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length === 0 || batch.length < pageSize) {
      // A short page may also be a server cap below pageSize: one more look settles it.
      if (batch.length === 0) return { data: rows, error: null, truncated: false };
      const next = await page(rows.length, Math.min(rows.length + pageSize, maxRows) - 1);
      if (next.error) return { data: rows, error: next.error, truncated: false };
      if (!next.data?.length) return { data: rows, error: null, truncated: false };
      rows.push(...next.data);
    }
  }
  return { data: rows.slice(0, maxRows), error: null, truncated: true };
}
