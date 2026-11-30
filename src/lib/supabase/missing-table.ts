/**
 * A table or column that is not in the database yet (migration not applied). Postgres says 42P01 when SQL runs
 * directly; the Supabase REST API (PostgREST) answers PGRST205 for a table missing from its schema cache.
 */
export function isMissingTable(error: { code?: string | null } | null | undefined): boolean {
  return error?.code === "42P01" || error?.code === "PGRST205";
}
