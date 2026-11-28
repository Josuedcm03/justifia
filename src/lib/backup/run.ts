import { exportSnapshot } from "./export";
import { mirrorDocuments, type MirrorCounts } from "./mirror";
import type { BackupDeps, BackupTable } from "./ports";
import { BACKUP_REGISTRY } from "./registry";
import { KEEP_COPIES, expiredKeys } from "./rotation";

// One backup run (BK-1 to BK-4): export, upload, rotate, mirror. Pure over the
// ports: no `server-only`, no environment access and no logging. It returns
// counts only, so what it returns is exactly what the route may log and answer.

const SNAPSHOT_CONTENT_TYPE = "application/gzip";
const SNAPSHOT_PREFIX = "db/";

export type BackupResult = {
  dryRun: boolean;
  tables: number;
  rows: number;
  /** Size of the compressed database object. */
  bytes: number;
  /** Database copies deleted (or, in a dry run, that would be). */
  rotated: number;
  documents: MirrorCounts;
};

export type BackupRunOptions = {
  /** Read everything, write nothing to the backup store. */
  dryRun: boolean;
  /** Tables to export; the application registry unless a test injects one. */
  registry?: readonly BackupTable[];
  /** Epoch milliseconds; `Date.now` unless a test injects one. */
  clock?: () => number;
};

export async function runBackup(
  now: Date,
  deps: BackupDeps,
  { dryRun, registry = BACKUP_REGISTRY, clock = Date.now }: BackupRunOptions,
): Promise<BackupResult> {
  const start = clock();

  // The snapshot closes before any network write: the transaction stays short
  // and a store failure never holds a database connection.
  const exported = await deps.withSnapshot((reader) =>
    exportSnapshot(reader, registry, now),
  );

  // A failed upload throws here, before anything is deleted (BK-3).
  if (!dryRun) {
    await deps.backup.put(exported.key, exported.body, SNAPSHOT_CONTENT_TYPE);
  }

  // After a real upload the new key is already listed; in a dry run it is added
  // so the count is the one a real run would produce.
  const listed = await deps.backup.list(SNAPSHOT_PREFIX);
  const expired = expiredKeys([...listed, exported.key], KEEP_COPIES);
  if (!dryRun && expired.length > 0) await deps.backup.delete(expired);

  const documents = await mirrorDocuments(
    exported.documents,
    deps.source,
    deps.backup,
    { dryRun, clock, start },
  );

  return {
    dryRun,
    tables: Object.keys(exported.counts).length,
    rows: Object.values(exported.counts).reduce((sum, n) => sum + n, 0),
    bytes: exported.bytes,
    rotated: expired.length,
    documents,
  };
}
