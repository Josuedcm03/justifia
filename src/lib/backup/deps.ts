import "server-only";

import { db } from "@/db";
import { env } from "@/env";
import { createBackupBlobStore } from "@/lib/backup/adapters/blob-backup-store";
import { createPgSnapshotRunner } from "@/lib/backup/adapters/pg-snapshot-reader";
import type { BackupDeps } from "@/lib/backup/ports";
import { createVercelBlobStore } from "@/lib/intake/adapters/vercel-blob-store";

export type BackupWiring =
  { configured: false } | { configured: true; deps: BackupDeps };

/**
 * The single wiring point of the backup ports. With no backup token (BK-6) it
 * builds NOTHING: no reader, no store, so the caller touches no database and no
 * store. A backup token equal to the production one is also "not configured":
 * the backup store must be distinct from the production store (BK-4). The
 * production token is only ever used by the source store, never by the backup.
 */
export function getBackupDeps(): BackupWiring {
  const token = env.BACKUP_BLOB_READ_WRITE_TOKEN;
  if (!token || token === env.BLOB_READ_WRITE_TOKEN) {
    return { configured: false };
  }

  return {
    configured: true,
    deps: {
      withSnapshot: createPgSnapshotRunner(db),
      backup: createBackupBlobStore(token),
      source: createVercelBlobStore(),
    },
  };
}
