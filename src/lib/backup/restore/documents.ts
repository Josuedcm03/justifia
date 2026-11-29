import { digestStream } from "@/lib/intake/stream-digest";

import type { BackupStore } from "../ports";

import { RestoreMismatch } from "./gate";

// Document restore (BK-8 "Document hash"): each document the snapshot names is
// read from the backup mirror (`docs/<pathname>`), put into the restore store
// under the ORIGINAL pathname with the content type of the backup object, read
// back and hashed against `HuellaSha256`. Pure over the two store ports. Only
// counts come back; a failure names the pathname and nothing else.

const MIRROR_PREFIX = "docs/";
const NO_LIMIT = Number.MAX_SAFE_INTEGER;

export type SnapshotDocument = {
  pathname: string;
  /** SHA-256 recorded at upload; null for staff uploads and old documents. */
  sha256: string | null;
};

export type DocumentCounts = {
  /** Objects put into the restore store. */
  restored: number;
  /** Restored objects whose digest matched `HuellaSha256`. */
  verified: number;
  /** Restored objects with no recorded hash (restored, not checked). */
  unverified: number;
  /** Documents with no backup object: counted, not restored, not a failure (D5). */
  missing: number;
};

/** The `DocumentoRespaldo` rows of a snapshot, reduced to what the restore needs. */
export function documentsOf(
  rows: readonly Record<string, unknown>[],
): SnapshotDocument[] {
  return rows.map((row) => {
    if (typeof row.Pathname !== "string") {
      // Never quote the row: it may carry personal data.
      throw new Error("DocumentoRespaldo row without a pathname");
    }
    return {
      pathname: row.Pathname,
      sha256: typeof row.HuellaSha256 === "string" ? row.HuellaSha256 : null,
    };
  });
}

export async function restoreDocuments(
  documents: readonly SnapshotDocument[],
  backup: BackupStore,
  restore: BackupStore,
): Promise<DocumentCounts> {
  const counts: DocumentCounts = {
    restored: 0,
    verified: 0,
    unverified: 0,
    missing: 0,
  };

  for (const { pathname, sha256 } of documents) {
    const source = await backup.get(`${MIRROR_PREFIX}${pathname}`);
    if (source === null) {
      counts.missing += 1;
      continue;
    }

    await restore.put(pathname, source.stream, source.contentType);
    counts.restored += 1;

    if (sha256 === null) {
      counts.unverified += 1;
      continue;
    }

    const stored = await restore.get(pathname);
    const digest = stored
      ? await digestStream(stored.stream, 0, NO_LIMIT)
      : null;
    if (digest === null || digest.sha256 !== sha256) {
      throw new RestoreMismatch("hash", pathname);
    }
    counts.verified += 1;
  }

  return counts;
}
