// Ports of the backup module (RNF-08, design "Interfaces / Contracts"). Pure
// types only: no `server-only` and no environment access, so the tsx restore
// CLI and the vitest suites can import them.

/** One table of the backup registry, in the shape the reader and the load use. */
export type BackupTable = {
  /** SQL table name, exactly as the database knows it (quoted when used). */
  name: string;
  /** Primary-key column names, the stable order of every paged read. */
  orderBy: string[];
  /** Generated-identity column name, or null when the table has none. */
  identity: string | null;
};

/** A private object store addressed by an explicit token. */
export interface BackupStore {
  put(
    key: string,
    body: Uint8Array | ReadableStream<Uint8Array>,
    contentType: string,
  ): Promise<void>;
  get(key: string): Promise<{
    stream: ReadableStream<Uint8Array>;
    contentType: string;
  } | null>;
  /** Every key under the prefix, across all pages. */
  list(prefix: string): Promise<string[]>;
  /** Deletes the keys, in chunks of 500. */
  delete(keys: readonly string[]): Promise<void>;
}

/** The production document store, read-only: the mirror copies from it. */
export interface DocumentSource {
  /** Body of a stored file, or null if it is not there. */
  stream(pathname: string): Promise<ReadableStream<Uint8Array> | null>;
}

/** Reads one consistent snapshot of the database (one transaction). */
export interface SnapshotReader {
  /** `now()` of the snapshot transaction, as an ISO instant. */
  snapshotAt(): Promise<string>;
  /** Rows and last entry of `drizzle.__drizzle_migrations`. */
  migrationLevel(): Promise<{ count: number; last: string | null }>;
  /** One page of a table as `to_jsonb(row)::text`, ordered by `orderBy`. */
  page(table: BackupTable, limit: number, offset: number): Promise<string[]>;
}

/** Runs `read` against one snapshot; the snapshot ends when `read` settles. */
export type WithSnapshot = <T>(
  read: (reader: SnapshotReader) => Promise<T>,
) => Promise<T>;

/** What a backup run needs, wired once by `deps.ts` and faked in tests. */
export type BackupDeps = {
  withSnapshot: WithSnapshot;
  /** The private backup store (explicit token). */
  backup: BackupStore;
  /** The production document store, for the mirror's reads. */
  source: DocumentSource;
};
