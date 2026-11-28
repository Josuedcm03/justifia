import type { ExportedDocument } from "./export";
import type { BackupStore, DocumentSource } from "./ports";

// Document mirror (BK-4, RN-27): keeps `docs/<pathname>` in the backup store
// equal to the `DocumentoRespaldo` pathnames of the database, by list-diff.
// Deletions run first, so a cancelled student's files leave the backup even if
// the run stops early. Pure over the ports: no `server-only`, no logging, and
// only counts come back (never a pathname).

/** Documents attempted per run; the rest is picked up by later runs. */
export const MIRROR_CAP = 200;
/** Copies stop this long after the run started: 60 s under the 300 s ceiling. */
export const MIRROR_DEADLINE_MS = 240_000;

const DOCS_PREFIX = "docs/";

export type MirrorCounts = {
  copied: number;
  deleted: number;
  /** The database names it, the production store does not hold it. */
  missing: number;
  /** Still to copy: over the cap or past the deadline. */
  deferred: number;
  failures: number;
};

export type MirrorOptions = {
  /** Report the counts of a real run and write nothing. */
  dryRun: boolean;
  /** Epoch milliseconds, injected so a test controls the deadline. */
  clock: () => number;
  /** Epoch milliseconds at which the run started. */
  start: number;
};

async function discard(stream: ReadableStream<Uint8Array>): Promise<void> {
  await stream.cancel().catch(() => undefined);
}

export async function mirrorDocuments(
  documents: readonly ExportedDocument[],
  source: DocumentSource,
  backup: BackupStore,
  { dryRun, clock, start }: MirrorOptions,
): Promise<MirrorCounts> {
  const wanted = new Map(
    documents.map((document) => [
      `${DOCS_PREFIX}${document.pathname}`,
      document,
    ]),
  );
  const present = new Set(await backup.list(DOCS_PREFIX));
  const counts: MirrorCounts = {
    copied: 0,
    deleted: 0,
    missing: 0,
    deferred: 0,
    failures: 0,
  };

  const orphans = [...present].filter((key) => !wanted.has(key));
  if (orphans.length > 0) {
    if (dryRun) {
      counts.deleted = orphans.length;
    } else {
      try {
        await backup.delete(orphans);
        counts.deleted = orphans.length;
      } catch {
        counts.failures += orphans.length;
      }
    }
  }

  const pending = [...wanted]
    .filter(([key]) => !present.has(key))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  let attempted = 0;
  for (const [key, document] of pending) {
    if (attempted >= MIRROR_CAP || clock() >= start + MIRROR_DEADLINE_MS) break;
    attempted += 1;

    let stream: ReadableStream<Uint8Array> | null = null;
    try {
      stream = await source.stream(document.pathname);
      if (stream === null) {
        counts.missing += 1;
      } else if (dryRun) {
        await discard(stream);
        counts.copied += 1;
      } else {
        await backup.put(key, stream, document.contentType);
        counts.copied += 1;
      }
    } catch {
      counts.failures += 1;
      if (stream) await discard(stream);
    }
  }

  counts.deferred = pending.length - attempted;
  return counts;
}
