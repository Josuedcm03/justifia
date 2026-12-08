import "server-only";

import { sql } from "drizzle-orm";

import type { db } from "@/db";

import type { BackupTable, SnapshotReader, WithSnapshot } from "../ports";

// Postgres `SnapshotReader` (BK-2). Every read of a backup runs inside ONE
// read-only repeatable-read transaction, so every table reflects the same
// instant (one consistent snapshot, parents and children together). The
// transaction is the application's own pool; nothing is written.

type Database = Pick<typeof db, "transaction">;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** A name the registry may hand to SQL: letters, digits and underscores. */
const SAFE_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Table and column names reach SQL only from the registry, quoted. The check is
 * defense in depth: Drizzle quotes without escaping an inner quote, so a name
 * that could break out of the quotes is refused before any query is built.
 */
function identifier(name: string): ReturnType<typeof sql.identifier> {
  if (!SAFE_IDENTIFIER.test(name)) {
    throw new Error("The backup registry holds an unsafe identifier.");
  }
  return sql.identifier(name);
}

function readerOver(tx: Transaction): SnapshotReader {
  return {
    async snapshotAt() {
      // `now()` is the start of the snapshot transaction; the text is already
      // ISO UTC, so no driver date parsing is involved.
      const rows = await tx.execute<{ at: string }>(
        sql`select to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "at"`,
      );
      return rows[0].at;
    },

    async migrationLevel() {
      const rows = await tx.execute<{
        count: number | string;
        last: string | null;
      }>(
        sql`select count(*)::int as "count", max(created_at)::text as "last" from drizzle."__drizzle_migrations"`,
      );
      return { count: Number(rows[0].count), last: rows[0].last ?? null };
    },

    async page(table: BackupTable, limit: number, offset: number) {
      const columns = table.orderBy.map((name) => sql`t.${identifier(name)}`);
      const rows = await tx.execute<{ row: string }>(
        sql`select to_jsonb(t)::text as "row" from ${identifier(table.name)} t order by ${sql.join(columns, sql`, `)} limit ${limit} offset ${offset}`,
      );
      return Array.from(rows, (r) => r.row);
    },
  };
}

/** Wraps the database so a `read` callback sees one snapshot (see above). */
export function createPgSnapshotRunner(database: Database): WithSnapshot {
  return (read) =>
    database.transaction((tx) => read(readerOver(tx)), {
      isolationLevel: "repeatable read",
      accessMode: "read only",
    });
}
