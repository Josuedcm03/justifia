import { createGzip } from "node:zlib";

import { contentTypeFor, type TipoDetectado } from "@/lib/intake/signature";

import {
  createBodyHasher,
  encodeFooter,
  encodeHeader,
  encodeRow,
  snapshotKey,
} from "./format";
import type { BackupTable, SnapshotReader } from "./ports";

// Snapshot export (BK-2): reads every registered table through one reader (one
// repeatable-read transaction in production), streams the NDJSON lines through
// gzip and returns the compressed object. Pure over the `SnapshotReader` port:
// no `server-only`, no environment access, no logging.

/** Rows per `page` call; also the size of the memory the reader hands back. */
const PAGE_SIZE = 1000;

const DOCUMENT_TABLE = "DocumentoRespaldo";
const OCTET_STREAM = "application/octet-stream";

export type ExportedDocument = { pathname: string; contentType: string };

export type ExportResult = {
  /** The gzipped NDJSON object. */
  body: Buffer;
  /** `db/YYYY-MM-DD.ndjson.gz` from the UTC date of `now`. */
  key: string;
  /** Rows written per table, in registry order. */
  counts: Record<string, number>;
  /** Pathname and content type of every exported `DocumentoRespaldo` row. */
  documents: ExportedDocument[];
  /** Compressed size. */
  bytes: number;
  snapshotAt: string;
};

/**
 * A failed read. The message names the table and the class of the failure and
 * never the original text, which may quote a row (BK-1: nothing but counts).
 */
export class BackupExportError extends Error {
  constructor(
    readonly table: string | null,
    original: unknown,
  ) {
    const kind = original instanceof Error ? original.name : "Error";
    super(
      `Backup export failed ${table ? `reading table ${table}` : "reading the snapshot header"} (${kind})`,
    );
    this.name = "BackupExportError";
  }
}

async function guarded<T>(
  table: string | null,
  read: () => Promise<T>,
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    throw new BackupExportError(table, error);
  }
}

function documentOf(rowJson: string): ExportedDocument {
  const row = JSON.parse(rowJson) as Record<string, unknown>;
  const pathname = row.Pathname;
  if (typeof pathname !== "string") {
    throw new BackupExportError(DOCUMENT_TABLE, new Error("Pathname"));
  }
  const tipo = row.TipoDetectado;
  const known = tipo === "pdf" || tipo === "png" || tipo === "jpeg";
  return {
    pathname,
    contentType: known ? contentTypeFor(tipo as TipoDetectado) : OCTET_STREAM,
  };
}

export async function exportSnapshot(
  reader: SnapshotReader,
  registry: readonly BackupTable[],
  now: Date,
): Promise<ExportResult> {
  const gzip = createGzip();
  const chunks: Buffer[] = [];
  gzip.on("data", (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<void>((resolve, reject) => {
    gzip.on("end", resolve);
    gzip.on("error", reject);
  });
  // Observed now so a failure before the final await is not "unhandled".
  finished.catch(() => undefined);

  const hasher = createBodyHasher();
  const counts: Record<string, number> = {};
  const documents: ExportedDocument[] = [];

  const writeBodyLine = (line: string) => {
    hasher.update(line);
    gzip.write(`${line}\n`);
  };

  try {
    const snapshotAt = await guarded(null, () => reader.snapshotAt());
    const migrations = await guarded(null, () => reader.migrationLevel());

    writeBodyLine(
      encodeHeader({
        snapshotAt,
        migrations,
        tables: registry.map((t) => t.name),
      }),
    );

    for (const table of registry) {
      counts[table.name] = 0;
      for (let offset = 0; ; offset += PAGE_SIZE) {
        const page = await guarded(table.name, () =>
          reader.page(table, PAGE_SIZE, offset),
        );
        for (const rowJson of page) {
          writeBodyLine(encodeRow(table.name, rowJson));
          if (table.name === DOCUMENT_TABLE)
            documents.push(documentOf(rowJson));
        }
        counts[table.name] += page.length;
        if (page.length < PAGE_SIZE) break;
      }
    }

    gzip.write(`${encodeFooter(counts, hasher.digest())}\n`);
    gzip.end();
    await finished;

    const body = Buffer.concat(chunks);
    return {
      body,
      key: snapshotKey(now),
      counts,
      documents,
      bytes: body.length,
      snapshotAt,
    };
  } catch (error) {
    gzip.destroy();
    throw error;
  }
}
