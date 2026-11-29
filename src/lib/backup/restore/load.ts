import type { ParsedSnapshot, SnapshotHeader } from "../format";
import type { BackupTable } from "../ports";

import { RestoreMismatch, RestoreRefusal } from "./gate";

// Ordered, chunked load of a verified snapshot into an empty migrated database
// (BK-7, BK-8). Pure over a narrow `sql` port, so the statements and their order
// are unit-tested with a recording double. Table and column names reach SQL only
// from the registry, quoted. Rows travel as one array parameter per chunk.

/** What one statement runner offers; `postgres` satisfies it. */
export type SqlRunner = {
  unsafe(
    query: string,
    params?: readonly unknown[],
  ): PromiseLike<readonly Record<string, unknown>[]>;
};

export type RestoreSql = SqlRunner & {
  /** One transaction: it commits when `run` resolves and rolls back when it rejects. */
  begin<T>(run: (tx: SqlRunner) => Promise<T>): Promise<T>;
};

/** Rows per `INSERT` (design: 500). */
export const LOAD_CHUNK = 500;

/** The append-only audit table: never deleted from, must be empty. */
const AUDIT_TABLE = "EventoAuditoria";
const REQUEST_TABLE = "Solicitud";

const PLAIN_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

function quoted(name: string): string {
  // The registry is trusted, but a quote inside a name would end the quoting.
  if (!PLAIN_IDENTIFIER.test(name)) throw new Error("Unsafe identifier");
  return `"${name}"`;
}

async function rowCount(runner: SqlRunner, table: string): Promise<number> {
  const rows = await runner.unsafe(
    `SELECT count(*)::int AS "n" FROM ${quoted(table)}`,
  );
  return Number(rows[0]?.n);
}

/**
 * Read-only checks before any write: the snapshot covers exactly the registry,
 * the target migration level equals the header's, and `Solicitud` and
 * `EventoAuditoria` hold no rows. Each refusal names the check, never a value
 * of the target.
 */
export async function checkTarget(
  sql: SqlRunner,
  header: SnapshotHeader,
  registry: readonly BackupTable[],
): Promise<void> {
  const same =
    header.tables.length === registry.length &&
    header.tables.every((name, index) => name === registry[index].name);
  if (!same) {
    throw new RestoreRefusal(
      "tables-differ",
      "The snapshot tables differ from the table registry of this code.",
    );
  }

  const level = await sql.unsafe(
    'select count(*)::int as "count", max(created_at)::text as "last" from drizzle."__drizzle_migrations"',
  );
  const count = Number(level[0]?.count);
  const last = (level[0]?.last as string | null | undefined) ?? null;
  if (count !== header.migrations.count || last !== header.migrations.last) {
    throw new RestoreRefusal(
      "migration-level",
      "The target migration level differs from the snapshot header.",
    );
  }

  for (const table of [REQUEST_TABLE, AUDIT_TABLE]) {
    if ((await rowCount(sql, table)) !== 0) {
      throw new RestoreRefusal(
        "target-not-empty",
        `The target already holds rows in ${table}.`,
      );
    }
  }
}

/**
 * Deletes the seed rows of the migrated target (everything but the audit
 * table), loads every table in registry order, resets the identity sequences
 * above the loaded maximum and checks each table count against the footer, all
 * in one transaction. A mismatch throws and nothing commits. Returns the
 * verified count per table.
 */
export async function loadSnapshot(
  sql: RestoreSql,
  snapshot: ParsedSnapshot,
  registry: readonly BackupTable[],
  { chunkSize = LOAD_CHUNK }: { chunkSize?: number } = {},
): Promise<Record<string, number>> {
  // Validated before the transaction opens: an unsafe name writes nothing.
  for (const table of registry) {
    quoted(table.name);
    if (table.identity !== null) quoted(table.identity);
  }

  return sql.begin(async (tx) => {
    for (const table of [...registry].reverse()) {
      if (table.name === AUDIT_TABLE) continue;
      await tx.unsafe(`DELETE FROM ${quoted(table.name)}`);
    }

    const verified: Record<string, number> = {};
    for (const table of registry) {
      const name = quoted(table.name);
      const rows = snapshot.rows.get(table.name) ?? [];
      const override =
        table.identity === null ? "" : " OVERRIDING SYSTEM VALUE";

      for (let start = 0; start < rows.length; start += chunkSize) {
        await tx.unsafe(
          `INSERT INTO ${name}${override} SELECT * FROM jsonb_populate_recordset(null::${name}, $1::jsonb)`,
          // An array, not a JSON string: postgres.js encodes a jsonb parameter
          // itself, and a string would reach the server as a JSON string scalar.
          [rows.slice(start, start + chunkSize)],
        );
      }

      if (table.identity !== null) {
        const column = quoted(table.identity);
        const next = await tx.unsafe(
          `SELECT setval(pg_get_serial_sequence('${name}', '${table.identity}'), coalesce(max(${column}), 0) + 1, false) AS "next" FROM ${name}`,
        );
        // `setval` of an unknown sequence returns NULL instead of failing.
        if (next[0]?.next === null || next[0]?.next === undefined) {
          throw new RestoreMismatch("sequence", table.name);
        }
      }

      const loaded = await rowCount(tx, table.name);
      if (loaded !== snapshot.footer.counts[table.name]) {
        throw new RestoreMismatch("count", table.name);
      }
      verified[table.name] = loaded;
    }
    return verified;
  });
}
