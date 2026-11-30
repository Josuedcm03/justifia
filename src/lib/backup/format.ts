import { createHash } from "node:crypto";

// The NDJSON snapshot format of the backup (BK-2): one header line, row lines in
// registry order, one footer line with the per-table counts and the SHA-256 of
// the body. Pure: no `server-only`, no environment access, so the daily run and
// the tsx restore CLI share it.

export const SNAPSHOT_FORMAT = 1;

export type SnapshotMigrations = { count: number; last: string | null };

export type SnapshotHeader = {
  kind: "header";
  format: number;
  snapshotAt: string;
  migrations: SnapshotMigrations;
  tables: string[];
};

export type SnapshotFooter = {
  kind: "footer";
  counts: Record<string, number>;
  sha256: string;
};

export type ParsedSnapshot = {
  header: SnapshotHeader;
  rows: Map<string, Record<string, unknown>[]>;
  footer: SnapshotFooter;
};

export type SnapshotCheck =
  | "missing header"
  | "missing footer"
  | "unknown format"
  | "unknown table"
  | "out-of-order table"
  | "count mismatch"
  | "hash mismatch"
  | "malformed line";

/** A refused snapshot. The message names the failed check, never row content. */
export class SnapshotFormatError extends Error {
  constructor(
    readonly check: SnapshotCheck,
    detail?: string,
  ) {
    super(
      detail
        ? `Snapshot refused: ${check} (${detail})`
        : `Snapshot refused: ${check}`,
    );
    this.name = "SnapshotFormatError";
  }
}

export function encodeHeader(input: {
  snapshotAt: string;
  migrations: SnapshotMigrations;
  tables: readonly string[];
}): string {
  return JSON.stringify({
    kind: "header",
    format: SNAPSHOT_FORMAT,
    snapshotAt: input.snapshotAt,
    migrations: input.migrations,
    tables: input.tables,
  });
}

/** `rowJson` is the `to_jsonb(row)::text` of the database, embedded unparsed. */
export function encodeRow(table: string, rowJson: string): string {
  return `{"t":${JSON.stringify(table)},"r":${rowJson}}`;
}

export function encodeFooter(
  counts: Record<string, number>,
  sha256: string,
): string {
  return JSON.stringify({ kind: "footer", counts, sha256 });
}

/** `db/YYYY-MM-DD.ndjson.gz` from the UTC date of the run. */
export function snapshotKey(now: Date): string {
  return `db/${now.toISOString().slice(0, 10)}.ndjson.gz`;
}

/** SHA-256 over the UTF-8 bytes of every line before the footer, each with "\n". */
export function createBodyHasher() {
  const hash = createHash("sha256");
  return {
    update(line: string): void {
      hash.update(Buffer.from(`${line}\n`, "utf8"));
    },
    digest(): string {
      return hash.digest("hex");
    },
  };
}

export function bodyHash(lines: Iterable<string>): string {
  const hasher = createBodyHasher();
  for (const line of lines) hasher.update(line);
  return hasher.digest();
}

function parseLine(line: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    // The parser message quotes the input: report the check only.
    throw new SnapshotFormatError("malformed line");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new SnapshotFormatError("malformed line");
  }
  return value as Record<string, unknown>;
}

/**
 * Verifies a decompressed snapshot and returns its rows by table. Refuses, in
 * this order of discovery: missing header, unknown format, unknown or
 * out-of-order table, missing footer, count mismatch, hash mismatch.
 */
export function parseSnapshot(text: string): ParsedSnapshot {
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();

  const first = lines.length > 0 ? parseLine(lines[0]) : null;
  if (first === null || first.kind !== "header") {
    throw new SnapshotFormatError("missing header");
  }
  if (first.format !== SNAPSHOT_FORMAT) {
    throw new SnapshotFormatError("unknown format");
  }
  const header = first as unknown as SnapshotHeader;
  if (!Array.isArray(header.tables)) {
    throw new SnapshotFormatError("malformed line");
  }

  const position = new Map(header.tables.map((name, index) => [name, index]));
  const rows = new Map<string, Record<string, unknown>[]>(
    header.tables.map((name) => [name, []]),
  );

  let current = 0;
  let footer: SnapshotFooter | null = null;
  let bodyEnd = lines.length;

  for (let index = 1; index < lines.length; index += 1) {
    const entry = parseLine(lines[index]);

    if (entry.kind === "footer") {
      if (index !== lines.length - 1) {
        throw new SnapshotFormatError("malformed line");
      }
      if (
        typeof entry.counts !== "object" ||
        entry.counts === null ||
        typeof entry.sha256 !== "string"
      ) {
        throw new SnapshotFormatError("malformed line");
      }
      footer = entry as unknown as SnapshotFooter;
      bodyEnd = index;
      break;
    }

    const table = entry.t;
    const row = entry.r;
    if (typeof table !== "string" || typeof row !== "object" || row === null) {
      throw new SnapshotFormatError("malformed line");
    }
    const slot = position.get(table);
    if (slot === undefined) {
      throw new SnapshotFormatError("unknown table", table);
    }
    if (slot < current) {
      throw new SnapshotFormatError("out-of-order table", table);
    }
    current = slot;
    rows.get(table)?.push(row as Record<string, unknown>);
  }

  if (footer === null) throw new SnapshotFormatError("missing footer");

  for (const name of header.tables) {
    if (footer.counts[name] !== rows.get(name)?.length) {
      throw new SnapshotFormatError("count mismatch", name);
    }
  }
  for (const name of Object.keys(footer.counts)) {
    if (!position.has(name)) {
      throw new SnapshotFormatError("count mismatch", name);
    }
  }

  if (bodyHash(lines.slice(0, bodyEnd)) !== footer.sha256) {
    throw new SnapshotFormatError("hash mismatch");
  }

  return { header, rows, footer };
}
