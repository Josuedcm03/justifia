// Seven-copy rotation (BK-3). Pure selection: the run deletes the returned keys
// only after the new database object was uploaded. No `server-only`.

/** Database copies kept in the backup store. */
export const KEEP_COPIES = 7;

const SNAPSHOT_KEY = /^db\/(\d{4})-(\d{2})-(\d{2})\.ndjson\.gz$/;

/** The calendar date of a snapshot key as `YYYY-MM-DD`, or null if not one. */
function dateOf(key: string): string | null {
  const match = SNAPSHOT_KEY.exec(key);
  if (!match) return null;
  const [, year, month, day] = match;
  const parsed = new Date(
    Date.UTC(Number(year), Number(month) - 1, Number(day)),
  );
  const real =
    parsed.getUTCFullYear() === Number(year) &&
    parsed.getUTCMonth() === Number(month) - 1 &&
    parsed.getUTCDate() === Number(day);
  return real ? `${year}-${month}-${day}` : null;
}

/**
 * The snapshot keys older than the newest `keep`, oldest first. Order comes
 * from the date in the key, never from the list order. A key that is not
 * `db/YYYY-MM-DD.ndjson.gz` is never selected.
 */
export function expiredKeys(keys: readonly string[], keep: number): string[] {
  const dated = [...new Set(keys)]
    .map((key) => ({ key, date: dateOf(key) }))
    .filter(
      (entry): entry is { key: string; date: string } => entry.date !== null,
    )
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  return dated.slice(0, Math.max(0, dated.length - keep)).map((e) => e.key);
}
