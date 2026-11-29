// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { ParsedSnapshot, SnapshotHeader } from "../format";
import type { BackupTable } from "../ports";
import { BACKUP_REGISTRY } from "../registry";

import { RestoreMismatch, RestoreRefusal } from "./gate";
import { checkTarget, loadSnapshot, type SqlRunner } from "./load";

// Recording `sql` double: no database. It answers the few statements the load
// issues, keeps a row counter per table so the count check is real, and records
// every call with the scope it ran in (outside or inside `begin`).

type Call = {
  scope: "outside" | "tx";
  query: string;
  params: readonly unknown[];
};

type DoubleOptions = {
  migrations?: { count: number | string; last: string | null };
  /** Rows the target already holds, by table (the emptiness check). */
  existing?: Record<string, number>;
  /** Overrides the count read inside the transaction, by table. */
  afterLoad?: Record<string, number>;
  /** What `setval` returns; null means the sequence was not found. */
  next?: number | null;
};

function createRecordingSql(options: DoubleOptions = {}) {
  const calls: Call[] = [];
  const inserted = new Map<string, number>();
  const log = { begun: 0, committed: 0, rolledBack: 0 };

  function runner(scope: Call["scope"]): SqlRunner {
    return {
      async unsafe(query, params = []) {
        calls.push({ scope, query, params });
        if (query.includes('drizzle."__drizzle_migrations"')) {
          const level = options.migrations ?? { count: 3, last: "1700" };
          return [{ count: level.count, last: level.last }];
        }
        const del = /^DELETE FROM "(\w+)"$/.exec(query);
        if (del) {
          inserted.set(del[1], 0);
          return [];
        }
        const ins = /^INSERT INTO "(\w+)"/.exec(query);
        if (ins) {
          const chunk = params[0] as unknown[];
          inserted.set(ins[1], (inserted.get(ins[1]) ?? 0) + chunk.length);
          return [];
        }
        if (query.startsWith("SELECT setval")) {
          return [{ next: options.next === undefined ? 1 : options.next }];
        }
        const count = /^SELECT count\(\*\)::int AS "n" FROM "(\w+)"$/.exec(
          query,
        );
        if (count) {
          const table = count[1];
          const n =
            scope === "outside"
              ? (options.existing?.[table] ?? 0)
              : (options.afterLoad?.[table] ?? inserted.get(table) ?? 0);
          return [{ n }];
        }
        throw new Error(`Unexpected query: ${query}`);
      },
    };
  }

  const sql = {
    ...runner("outside"),
    async begin<T>(run: (tx: SqlRunner) => Promise<T>): Promise<T> {
      log.begun += 1;
      try {
        const result = await run(runner("tx"));
        log.committed += 1;
        return result;
      } catch (error) {
        log.rolledBack += 1;
        throw error;
      }
    },
  };

  return { sql, calls, log };
}

const REGISTRY: BackupTable[] = [
  { name: "Parent", orderBy: ["Id"], identity: "Id" },
  { name: "Child", orderBy: ["Id"], identity: "Id" },
  { name: "Link", orderBy: ["A", "B"], identity: null },
  { name: "EventoAuditoria", orderBy: ["Id", "OcurridoEn"], identity: "Id" },
];

function snapshotOf(
  rowsByTable: Record<string, number>,
  tables: readonly string[] = REGISTRY.map((t) => t.name),
): ParsedSnapshot {
  const rows = new Map<string, Record<string, unknown>[]>();
  const counts: Record<string, number> = {};
  for (const name of tables) {
    const n = rowsByTable[name] ?? 0;
    rows.set(
      name,
      Array.from({ length: n }, (_, index) => ({ Id: index + 1, Of: name })),
    );
    counts[name] = n;
  }
  const header: SnapshotHeader = {
    kind: "header",
    format: 1,
    snapshotAt: "2026-11-29T12:00:00.000Z",
    migrations: { count: 3, last: "1700" },
    tables: [...tables],
  };
  return { header, rows, footer: { kind: "footer", counts, sha256: "x" } };
}

const queries = (calls: Call[]) => calls.map((c) => c.query);

describe("checkTarget", () => {
  it("passes on a matching migration level and empty Solicitud and EventoAuditoria, with reads only", async () => {
    const { sql, calls } = createRecordingSql();
    await expect(
      checkTarget(sql, snapshotOf({}).header, REGISTRY),
    ).resolves.toBeUndefined();
    expect(queries(calls)).toEqual([
      'select count(*)::int as "count", max(created_at)::text as "last" from drizzle."__drizzle_migrations"',
      'SELECT count(*)::int AS "n" FROM "Solicitud"',
      'SELECT count(*)::int AS "n" FROM "EventoAuditoria"',
    ]);
    expect(calls.every((c) => c.scope === "outside")).toBe(true);
  });

  it("accepts a count the driver returns as text", async () => {
    const { sql } = createRecordingSql({
      migrations: { count: "3", last: "1700" },
    });
    await expect(
      checkTarget(sql, snapshotOf({}).header, REGISTRY),
    ).resolves.toBeUndefined();
  });

  it.each([
    ["count differs", { count: 2, last: "1700" }],
    ["last entry differs", { count: 3, last: "1699" }],
    ["target has no entry", { count: 0, last: null }],
  ])(
    "refuses a migration level where the %s, before reading any table",
    async (_name, level) => {
      const { sql, calls } = createRecordingSql({ migrations: level });
      const refusal = await checkTarget(
        sql,
        snapshotOf({}).header,
        REGISTRY,
      ).catch((error: unknown) => error);
      expect(refusal).toBeInstanceOf(RestoreRefusal);
      expect((refusal as RestoreRefusal).check).toBe("migration-level");
      expect(calls).toHaveLength(1);
    },
  );

  it.each(["Solicitud", "EventoAuditoria"])(
    "refuses a target whose %s holds rows",
    async (table) => {
      const { sql, calls } = createRecordingSql({ existing: { [table]: 4 } });
      const refusal = await checkTarget(
        sql,
        snapshotOf({}).header,
        REGISTRY,
      ).catch((error: unknown) => error);
      expect(refusal).toBeInstanceOf(RestoreRefusal);
      expect((refusal as RestoreRefusal).check).toBe("target-not-empty");
      expect((refusal as RestoreRefusal).message).toContain(table);
      expect(
        calls.every(
          (c) => c.query.startsWith("select") || c.query.startsWith("SELECT"),
        ),
      ).toBe(true);
    },
  );

  it.each([
    [
      "an unknown table",
      ["Parent", "Child", "Link", "EventoAuditoria", "Extra"],
    ],
    ["a missing table", ["Parent", "Child", "EventoAuditoria"]],
    ["another order", ["Child", "Parent", "Link", "EventoAuditoria"]],
  ])(
    "refuses a header with %s, without any statement",
    async (_name, tables) => {
      const { sql, calls } = createRecordingSql();
      const refusal = await checkTarget(
        sql,
        snapshotOf({}, tables).header,
        REGISTRY,
      ).catch((error: unknown) => error);
      expect(refusal).toBeInstanceOf(RestoreRefusal);
      expect((refusal as RestoreRefusal).check).toBe("tables-differ");
      expect(calls).toEqual([]);
    },
  );
});

describe("loadSnapshot", () => {
  it("holds every statement in one transaction that commits", async () => {
    const { sql, calls, log } = createRecordingSql();
    await loadSnapshot(sql, snapshotOf({ Parent: 2, Child: 3 }), REGISTRY);
    expect(log).toEqual({ begun: 1, committed: 1, rolledBack: 0 });
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.scope === "tx")).toBe(true);
  });

  it("deletes the non-audit tables in reverse registry order and never touches EventoAuditoria", async () => {
    const { sql, calls } = createRecordingSql();
    await loadSnapshot(
      sql,
      snapshotOf({ Parent: 1, EventoAuditoria: 2 }),
      REGISTRY,
    );
    const deletes = queries(calls).filter((q) => q.startsWith("DELETE"));
    expect(deletes).toEqual([
      'DELETE FROM "Link"',
      'DELETE FROM "Child"',
      'DELETE FROM "Parent"',
    ]);
    const lastDelete = queries(calls).lastIndexOf('DELETE FROM "Parent"');
    const firstInsert = queries(calls).findIndex((q) => q.startsWith("INSERT"));
    expect(lastDelete).toBeLessThan(firstInsert);
    expect(queries(calls).join("\n")).not.toContain(
      'DELETE FROM "EventoAuditoria"',
    );
  });

  it("inserts in registry order, overriding identity only where the table has one", async () => {
    const { sql, calls } = createRecordingSql();
    await loadSnapshot(
      sql,
      snapshotOf({ Parent: 1, Child: 1, Link: 1, EventoAuditoria: 1 }),
      REGISTRY,
    );
    expect(queries(calls).filter((q) => q.startsWith("INSERT"))).toEqual([
      'INSERT INTO "Parent" OVERRIDING SYSTEM VALUE SELECT * FROM jsonb_populate_recordset(null::"Parent", $1::jsonb)',
      'INSERT INTO "Child" OVERRIDING SYSTEM VALUE SELECT * FROM jsonb_populate_recordset(null::"Child", $1::jsonb)',
      'INSERT INTO "Link" SELECT * FROM jsonb_populate_recordset(null::"Link", $1::jsonb)',
      'INSERT INTO "EventoAuditoria" OVERRIDING SYSTEM VALUE SELECT * FROM jsonb_populate_recordset(null::"EventoAuditoria", $1::jsonb)',
    ]);
  });

  it("passes the rows as one array parameter, not as a pre-encoded string", async () => {
    // postgres.js encodes a parameter typed jsonb with JSON.stringify: a string
    // would arrive as a JSON string scalar and `jsonb_populate_recordset` fails.
    const { sql, calls } = createRecordingSql();
    const snapshot = snapshotOf({ Parent: 2 });
    await loadSnapshot(sql, snapshot, REGISTRY);
    const insert = calls.find((c) => c.query.startsWith("INSERT"));
    expect(insert?.params).toEqual([snapshot.rows.get("Parent")]);
    expect(Array.isArray(insert?.params[0])).toBe(true);
  });

  it("writes a table larger than the chunk in several statements of at most 500 rows", async () => {
    const { sql, calls } = createRecordingSql();
    await loadSnapshot(sql, snapshotOf({ Child: 1203 }), REGISTRY);
    const sizes = calls
      .filter((c) => c.query.startsWith('INSERT INTO "Child"'))
      .map((c) => (c.params[0] as unknown[]).length);
    expect(sizes).toEqual([500, 500, 203]);
  });

  it("honors a smaller chunk size and keeps every row exactly once", async () => {
    const { sql, calls } = createRecordingSql();
    const snapshot = snapshotOf({ Parent: 5 });
    await loadSnapshot(sql, snapshot, REGISTRY, { chunkSize: 2 });
    const chunks = calls
      .filter((c) => c.query.startsWith('INSERT INTO "Parent"'))
      .map((c) => c.params[0] as Record<string, unknown>[]);
    expect(chunks.map((c) => c.length)).toEqual([2, 2, 1]);
    expect(chunks.flat()).toEqual(snapshot.rows.get("Parent"));
  });

  it("loads every parent chunk before the first child chunk", async () => {
    const { sql, calls } = createRecordingSql();
    await loadSnapshot(sql, snapshotOf({ Parent: 1100, Child: 600 }), REGISTRY);
    const tables = queries(calls)
      .filter((q) => q.startsWith("INSERT"))
      .map((q) => /INSERT INTO "(\w+)"/.exec(q)?.[1]);
    expect(tables).toEqual(["Parent", "Parent", "Parent", "Child", "Child"]);
  });

  it("sets each identity sequence above the loaded maximum, after the table is loaded and before its count", async () => {
    const { sql, calls } = createRecordingSql();
    await loadSnapshot(sql, snapshotOf({ Parent: 2, Link: 1 }), REGISTRY);
    const all = queries(calls);
    expect(all.filter((q) => q.startsWith("SELECT setval"))).toEqual([
      `SELECT setval(pg_get_serial_sequence('"Parent"', 'Id'), coalesce(max("Id"), 0) + 1, false) AS "next" FROM "Parent"`,
      `SELECT setval(pg_get_serial_sequence('"Child"', 'Id'), coalesce(max("Id"), 0) + 1, false) AS "next" FROM "Child"`,
      `SELECT setval(pg_get_serial_sequence('"EventoAuditoria"', 'Id'), coalesce(max("Id"), 0) + 1, false) AS "next" FROM "EventoAuditoria"`,
    ]);
    const insert = all.findIndex((q) => q.startsWith('INSERT INTO "Parent"'));
    const setval = all.findIndex(
      (q) => q.includes('FROM "Parent"') && q.startsWith("SELECT setval"),
    );
    const count = all.findIndex(
      (q) => q === 'SELECT count(*)::int AS "n" FROM "Parent"',
    );
    expect(insert).toBeLessThan(setval);
    expect(setval).toBeLessThan(count);
  });

  it("returns the verified count of every table", async () => {
    const { sql } = createRecordingSql();
    const counts = await loadSnapshot(
      sql,
      snapshotOf({ Parent: 2, Child: 3, Link: 1, EventoAuditoria: 4 }),
      REGISTRY,
    );
    expect(counts).toEqual({
      Parent: 2,
      Child: 3,
      Link: 1,
      EventoAuditoria: 4,
    });
  });

  it("fails naming the table when a count differs from the footer, and does not commit", async () => {
    const { sql, log, calls } = createRecordingSql({ afterLoad: { Child: 2 } });
    const failure = await loadSnapshot(
      sql,
      snapshotOf({ Parent: 1, Child: 3, Link: 1 }),
      REGISTRY,
    ).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(RestoreMismatch);
    expect(failure).toMatchObject({ kind: "count", subject: "Child" });
    expect(log).toEqual({ begun: 1, committed: 0, rolledBack: 1 });
    // Nothing after the mismatching table was written.
    expect(queries(calls).join("\n")).not.toContain('INSERT INTO "Link"');
  });

  it("fails naming the table when its identity sequence cannot be found", async () => {
    const { sql, log } = createRecordingSql({ next: null });
    const failure = await loadSnapshot(
      sql,
      snapshotOf({ Parent: 1 }),
      REGISTRY,
    ).catch((error: unknown) => error);
    expect(failure).toMatchObject({ kind: "sequence", subject: "Parent" });
    expect(log.committed).toBe(0);
  });

  it("refuses an identifier outside the plain set before any statement", async () => {
    const hostile: BackupTable[] = [
      { name: 'Evil"; DROP TABLE "Solicitud', orderBy: ["Id"], identity: null },
    ];
    const { sql, calls, log } = createRecordingSql();
    await expect(
      loadSnapshot(sql, snapshotOf({}, [hostile[0].name]), hostile),
    ).rejects.toThrow("Unsafe identifier");
    expect(calls).toEqual([]);
    expect(log.begun).toBe(0);

    const badColumn: BackupTable[] = [
      { name: "Parent", orderBy: ["Id"], identity: "Id'); --" },
    ];
    await expect(
      loadSnapshot(sql, snapshotOf({}, ["Parent"]), badColumn),
    ).rejects.toThrow("Unsafe identifier");
    expect(calls).toEqual([]);
  });

  it("loads the real registry: reverse deletes without the audit table, one setval per identity table", async () => {
    const { sql, calls } = createRecordingSql();
    const names = BACKUP_REGISTRY.map((t) => t.name);
    await loadSnapshot(sql, snapshotOf({}, names), BACKUP_REGISTRY);

    const deletes = queries(calls)
      .filter((q) => q.startsWith("DELETE"))
      .map((q) => /DELETE FROM "(\w+)"/.exec(q)?.[1]);
    expect(deletes).toEqual(
      names.filter((n) => n !== "EventoAuditoria").reverse(),
    );
    expect(names).toContain("EventoAuditoria");

    const identityTables = BACKUP_REGISTRY.filter((t) => t.identity !== null);
    expect(identityTables.length).toBeGreaterThan(5);
    expect(
      queries(calls).filter((q) => q.startsWith("SELECT setval")),
    ).toHaveLength(identityTables.length);
  });
});
