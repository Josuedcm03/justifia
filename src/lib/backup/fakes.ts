import type {
  BackupStore,
  BackupTable,
  DocumentSource,
  SnapshotReader,
} from "./ports";

// Test doubles for the backup ports. No `server-only`, no network, no database:
// importable from any test. Not used by production code.

export type FakeSnapshotReader = SnapshotReader & {
  calls: {
    snapshotAt: number;
    migrationLevel: number;
    pages: { table: string; limit: number; offset: number }[];
  };
};

function compareValues(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  const left = String(a);
  const right = String(b);
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/** In-memory reader: rows are `to_jsonb` texts, paged by the table's ORDER BY key. */
export function createFakeSnapshotReader(input: {
  snapshotAt: string;
  migrations: { count: number; last: string | null };
  tables: Record<string, string[]>;
}): FakeSnapshotReader {
  const calls: FakeSnapshotReader["calls"] = {
    snapshotAt: 0,
    migrationLevel: 0,
    pages: [],
  };

  return {
    calls,
    async snapshotAt() {
      calls.snapshotAt += 1;
      return input.snapshotAt;
    },
    async migrationLevel() {
      calls.migrationLevel += 1;
      return input.migrations;
    },
    async page(table: BackupTable, limit: number, offset: number) {
      calls.pages.push({ table: table.name, limit, offset });
      const parsed = (input.tables[table.name] ?? []).map((text) => ({
        text,
        row: JSON.parse(text) as Record<string, unknown>,
      }));
      parsed.sort((a, b) => {
        for (const column of table.orderBy) {
          const order = compareValues(a.row[column], b.row[column]);
          if (order !== 0) return order;
        }
        return 0;
      });
      return parsed.slice(offset, offset + limit).map((entry) => entry.text);
    },
  };
}

export type FakeBackupStoreCall =
  | { op: "put"; key: string; contentType: string; bytes: number }
  | { op: "get"; key: string }
  | { op: "list"; prefix: string }
  | { op: "delete"; keys: string[] };

export type FakeBackupStore = BackupStore & {
  calls: FakeBackupStoreCall[];
  seed(key: string, bytes: Uint8Array, contentType?: string): void;
  keys(): string[];
  bytesOf(key: string): Uint8Array | undefined;
};

async function collect(
  body: Uint8Array | ReadableStream<Uint8Array>,
): Promise<Uint8Array> {
  if (body instanceof Uint8Array) return body;
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/** In-memory store that records every call and its arguments. */
export function createFakeBackupStore(): FakeBackupStore {
  const objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  const calls: FakeBackupStoreCall[] = [];

  return {
    calls,
    seed(key, bytes, contentType = "application/octet-stream") {
      objects.set(key, { bytes, contentType });
    },
    keys: () => [...objects.keys()].sort(),
    bytesOf: (key) => objects.get(key)?.bytes,
    async put(key, body, contentType) {
      const bytes = await collect(body);
      calls.push({ op: "put", key, contentType, bytes: bytes.length });
      objects.set(key, { bytes, contentType });
    },
    async get(key) {
      calls.push({ op: "get", key });
      const found = objects.get(key);
      if (!found) return null;
      return {
        contentType: found.contentType,
        stream: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(found.bytes);
            controller.close();
          },
        }),
      };
    },
    async list(prefix) {
      calls.push({ op: "list", prefix });
      return [...objects.keys()].filter((k) => k.startsWith(prefix)).sort();
    },
    async delete(keys) {
      calls.push({ op: "delete", keys: [...keys] });
      for (const key of keys) objects.delete(key);
    },
  };
}

export type FakeDocumentSource = DocumentSource & {
  /** Every pathname asked for, in order. */
  calls: string[];
  /** Pathnames whose stream was cancelled before being read to the end. */
  cancelled: string[];
};

/**
 * In-memory production store: a text is the body, an `Error` is thrown when the
 * pathname is read, and a pathname that is not listed is absent (`null`).
 */
export function createFakeDocumentSource(
  objects: Record<string, string | Error>,
): FakeDocumentSource {
  const calls: string[] = [];
  const cancelled: string[] = [];

  return {
    calls,
    cancelled,
    async stream(pathname) {
      calls.push(pathname);
      const found = objects[pathname];
      if (found === undefined) return null;
      if (found instanceof Error) throw found;
      return new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(found));
          controller.close();
        },
        cancel() {
          cancelled.push(pathname);
        },
      });
    },
  };
}
