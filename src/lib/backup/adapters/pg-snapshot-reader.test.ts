// @vitest-environment node
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createPgSnapshotRunner } from "@/lib/backup/adapters/pg-snapshot-reader";
import type { BackupTable, SnapshotReader } from "@/lib/backup/ports";

// BK-2: every table is read inside ONE read-only repeatable-read transaction.
// The database is a double; the SQL it receives is rendered with the real
// dialect so the quoting and the parameters are the ones Postgres would see.

const dialect = new PgDialect();

type Rendered = { sql: string; params: unknown[] };

function createDatabaseDouble(answers: Record<string, unknown>[][]) {
  const executed: Rendered[] = [];
  const queue = [...answers];
  const tx = {
    execute: vi.fn(async (query: Parameters<typeof dialect.sqlToQuery>[0]) => {
      const { sql, params } = dialect.sqlToQuery(query);
      executed.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
      return queue.shift() ?? [];
    }),
  };
  const transaction = vi.fn(
    async (callback: (tx: unknown) => Promise<unknown>, config: unknown) => {
      void config;
      return callback(tx);
    },
  );
  const database = { transaction, execute: vi.fn() };
  return { database, transaction, tx, executed };
}

const SOLICITUD: BackupTable = {
  name: "Solicitud",
  orderBy: ["Id"],
  identity: "Id",
};

let readerOf: <T>(
  answers: Record<string, unknown>[][],
  use: (reader: SnapshotReader) => Promise<T>,
) => Promise<{ result: T; double: ReturnType<typeof createDatabaseDouble> }>;

beforeEach(() => {
  readerOf = async (answers, use) => {
    const double = createDatabaseDouble(answers);
    const run = createPgSnapshotRunner(
      double.database as unknown as Parameters<
        typeof createPgSnapshotRunner
      >[0],
    );
    const result = await run(use);
    return { result, double };
  };
});

describe("createPgSnapshotRunner: the transaction", () => {
  it("opens one read-only repeatable-read transaction and returns what the callback returns", async () => {
    const { result, double } = await readerOf([], async () => "done");

    expect(result).toBe("done");
    expect(double.transaction).toHaveBeenCalledTimes(1);
    expect(double.transaction.mock.calls[0][1]).toEqual({
      isolationLevel: "repeatable read",
      accessMode: "read only",
    });
    // Nothing runs outside the transaction.
    expect(double.database.execute).not.toHaveBeenCalled();
  });

  it("reads every page of the callback through the same transaction", async () => {
    const { double } = await readerOf(
      [[{ at: "x" }], [{ row: "{}" }]],
      async (reader) => {
        await reader.snapshotAt();
        await reader.page(SOLICITUD, 10, 0);
      },
    );

    expect(double.transaction).toHaveBeenCalledTimes(1);
    expect(double.tx.execute).toHaveBeenCalledTimes(2);
  });

  it("propagates a failure of the callback", async () => {
    await expect(
      readerOf([], async () => {
        throw new Error("read failed");
      }),
    ).rejects.toThrow("read failed");
  });
});

describe("createPgSnapshotRunner: snapshotAt", () => {
  it("reads now() of the transaction and returns it as the ISO text the query made", async () => {
    const { result, double } = await readerOf(
      [[{ at: "2026-11-29T12:00:01.123Z" }]],
      (reader) => reader.snapshotAt(),
    );

    expect(result).toBe("2026-11-29T12:00:01.123Z");
    expect(double.executed).toHaveLength(1);
    expect(double.executed[0].sql).toContain("now()");
    expect(double.executed[0].params).toEqual([]);
  });
});

describe("createPgSnapshotRunner: migrationLevel", () => {
  it("reads the count and the last entry of drizzle.__drizzle_migrations", async () => {
    const { result, double } = await readerOf(
      [[{ count: 16, last: "1795134628842" }]],
      (reader) => reader.migrationLevel(),
    );

    expect(result).toEqual({ count: 16, last: "1795134628842" });
    expect(double.executed[0].sql).toContain('drizzle."__drizzle_migrations"');
    expect(double.executed[0].sql).toContain("count(*)");
    expect(double.executed[0].sql).toContain("max(created_at)");
  });

  it("turns a count text into a number and an empty table into a null last entry", async () => {
    const { result } = await readerOf(
      [[{ count: "0", last: null }]],
      (reader) => reader.migrationLevel(),
    );

    expect(result).toEqual({ count: 0, last: null });
  });
});

describe("createPgSnapshotRunner: page", () => {
  it("selects to_jsonb text ordered by the primary key with limit and offset as parameters", async () => {
    const { result, double } = await readerOf(
      [[{ row: '{"Id":1}' }, { row: '{"Id":2}' }]],
      (reader) => reader.page(SOLICITUD, 1000, 2000),
    );

    expect(result).toEqual(['{"Id":1}', '{"Id":2}']);
    expect(double.executed[0]).toEqual({
      sql: 'select to_jsonb(t)::text as "row" from "Solicitud" t order by t."Id" limit $1 offset $2',
      params: [1000, 2000],
    });
  });

  it("orders by every column of a composite key, in order", async () => {
    const link: BackupTable = {
      name: "DocumentoRespaldo",
      orderBy: ["SolicitudId", "Pathname"],
      identity: null,
    };

    const { double } = await readerOf([[]], (reader) =>
      reader.page(link, 50, 100),
    );

    expect(double.executed[0].sql).toBe(
      'select to_jsonb(t)::text as "row" from "DocumentoRespaldo" t order by t."SolicitudId", t."Pathname" limit $1 offset $2',
    );
    expect(double.executed[0].params).toEqual([50, 100]);
  });

  it.each([
    [
      'a table name with a quote: x"; drop table "y',
      { name: 'x"; drop table "y' },
    ],
    ["a table name with a space", { name: "Solicitud x" }],
    ["a column name with a quote", { orderBy: ['Id"'] }],
    ["an empty column name", { orderBy: [""] }],
  ])("refuses %s before any query runs", async (_label, patch) => {
    const hostile: BackupTable = { ...SOLICITUD, ...patch };
    const double = createDatabaseDouble([[]]);
    const run = createPgSnapshotRunner(
      double.database as unknown as Parameters<
        typeof createPgSnapshotRunner
      >[0],
    );

    await expect(run((reader) => reader.page(hostile, 10, 0))).rejects.toThrow(
      /identifier/i,
    );
    expect(double.tx.execute).not.toHaveBeenCalled();
  });
});
