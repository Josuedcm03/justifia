// @vitest-environment node
import { gunzipSync } from "node:zlib";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createFakeBackupStore,
  createFakeDocumentSource,
  createFakeSnapshotReader,
} from "./fakes";
import type { BackupDeps, BackupStore, BackupTable } from "./ports";
import { runBackup } from "./run";

// BK-1..BK-4: one backup run over fakes. The route owns the log line; the run
// only returns counts, so what it returns is what may be logged.

const NOW = new Date("2026-11-29T12:00:00.000Z");
const KEY = "db/2026-11-29.ndjson.gz";
const SENTINEL_ROW = "SENTINEL-ROW-TEXT";
const SENTINEL_PATH = "intake/SENTINEL-PATH/a.pdf";

const REGISTRY: BackupTable[] = [
  { name: "Solicitud", orderBy: ["Id"], identity: "Id" },
  { name: "DocumentoRespaldo", orderBy: ["Id"], identity: "Id" },
];

const TABLES = {
  Solicitud: [`{"Id":1,"Nota":"${SENTINEL_ROW}"}`, `{"Id":2,"Nota":"other"}`],
  DocumentoRespaldo: [
    `{"Id":1,"Pathname":"${SENTINEL_PATH}","TipoDetectado":"pdf"}`,
  ],
};

function snapshotOf(tables: Record<string, string[]> = TABLES) {
  return createFakeSnapshotReader({
    snapshotAt: "2026-11-29T11:59:58.000Z",
    migrations: { count: 16, last: "1795134628842" },
    tables,
  });
}

function setup(
  options: { tables?: Record<string, string[]>; store?: BackupStore } = {},
) {
  const events: string[] = [];
  const reader = snapshotOf(options.tables);
  const backup = createFakeBackupStore();
  const source = createFakeDocumentSource({ [SENTINEL_PATH]: "pdf bytes" });
  const deps: BackupDeps = {
    withSnapshot: async (read) => {
      events.push("snapshot:open");
      try {
        return await read(reader);
      } finally {
        events.push("snapshot:closed");
      }
    },
    backup: options.store ?? backup,
    source,
  };
  return { deps, backup, source, reader, events };
}

const run = (deps: BackupDeps, dryRun = false) =>
  runBackup(NOW, deps, {
    dryRun,
    registry: REGISTRY,
    clock: () => NOW.getTime(),
  });

const dbKeys = (store: { keys(): string[] }) =>
  store.keys().filter((key) => key.startsWith("db/"));

const oldCopies = (count: number) =>
  Array.from(
    { length: count },
    (_, i) => `db/2026-11-${String(20 + i).padStart(2, "0")}.ndjson.gz`,
  );

afterEach(() => {
  vi.restoreAllMocks();
});

describe("runBackup: the order and the result", () => {
  it("exports, uploads db/<date>.ndjson.gz after the snapshot closes, rotates, then mirrors", async () => {
    const { deps, backup, events } = setup();
    const inner = backup;
    const spy: BackupStore = {
      put: async (key, body, type) => {
        events.push(`put:${key}`);
        await inner.put(key, body, type);
      },
      get: inner.get,
      list: async (prefix) => {
        events.push(`list:${prefix}`);
        return inner.list(prefix);
      },
      delete: async (keys) => {
        events.push(`delete:${keys.length}`);
        await inner.delete(keys);
      },
    };

    await run({ ...deps, backup: spy });

    expect(events).toEqual([
      "snapshot:open",
      "snapshot:closed",
      `put:${KEY}`,
      "list:db/",
      "list:docs/",
      `put:docs/${SENTINEL_PATH}`,
    ]);
  });

  it("returns counts only: tables, rows, bytes, rotated and the document counts", async () => {
    const { deps, backup } = setup();

    const result = await run(deps);

    expect(result).toEqual({
      dryRun: false,
      tables: 2,
      rows: 3,
      bytes: backup.bytesOf(KEY)!.length,
      rotated: 0,
      documents: {
        copied: 1,
        deleted: 0,
        missing: 0,
        deferred: 0,
        failures: 0,
      },
    });
    expect(result.bytes).toBeGreaterThan(0);
  });

  it("stores a gzipped NDJSON object whose body holds the rows", async () => {
    const { deps, backup } = setup();

    await run(deps);

    const text = gunzipSync(backup.bytesOf(KEY)!).toString("utf8");
    expect(text.split("\n")[0]).toContain('"kind":"header"');
    expect(text).toContain(SENTINEL_ROW);
    expect(backup.calls.find((c) => c.op === "put")).toMatchObject({
      key: KEY,
      contentType: "application/gzip",
    });
  });

  it("counts the rows of every table, not only the first", async () => {
    const { deps } = setup({
      tables: { Solicitud: ['{"Id":1}'], DocumentoRespaldo: [] },
    });

    const result = await run(deps);

    expect(result).toMatchObject({ tables: 2, rows: 1 });
  });
});

describe("runBackup: rotation (BK-3)", () => {
  it("deletes the oldest copy when the eighth is uploaded and keeps seven", async () => {
    const { deps, backup } = setup();
    for (const key of oldCopies(7)) backup.seed(key, new Uint8Array([1]));

    const result = await run(deps);

    expect(result.rotated).toBe(1);
    expect(dbKeys(backup)).toEqual([...oldCopies(7).slice(1), KEY]);
    expect(dbKeys(backup)).toHaveLength(7);
  });

  it("keeps every copy when the upload throws, and runs no mirror", async () => {
    const { deps, backup, source } = setup();
    for (const key of oldCopies(7)) backup.seed(key, new Uint8Array([1]));
    const failing: BackupStore = {
      ...backup,
      put: async () => {
        throw new Error("upload refused");
      },
    };

    await expect(run({ ...deps, backup: failing })).rejects.toThrow(
      "upload refused",
    );

    expect(dbKeys(backup)).toEqual(oldCopies(7));
    expect(backup.calls.map((c) => c.op)).toEqual([]);
    expect(source.calls).toEqual([]);
  });

  it("overwrites the same key on a second run the same day", async () => {
    const { deps, backup } = setup();

    await run(deps);
    const second = await run(deps);

    expect(dbKeys(backup)).toEqual([KEY]);
    expect(second.rotated).toBe(0);
  });

  it("uploads nothing when the export itself fails", async () => {
    const { deps, backup } = setup();

    await expect(
      run({
        ...deps,
        withSnapshot: async () => {
          throw new Error("snapshot refused");
        },
      }),
    ).rejects.toThrow("snapshot refused");

    expect(backup.calls).toEqual([]);
  });
});

describe("runBackup: dry run", () => {
  it("writes nothing to the backup store and reports what a real run would do", async () => {
    const real = setup();
    for (const key of oldCopies(7)) real.backup.seed(key, new Uint8Array([1]));
    const dry = setup();
    for (const key of oldCopies(7)) dry.backup.seed(key, new Uint8Array([1]));

    const expected = await run(real.deps);
    const result = await run(dry.deps, true);

    expect(result).toEqual({ ...expected, dryRun: true });
    expect(result.rotated).toBe(1);
    expect(result.documents.copied).toBe(1);
    expect(dry.backup.keys()).toEqual(oldCopies(7));
    expect(
      dry.backup.calls.some((c) => c.op === "put" || c.op === "delete"),
    ).toBe(false);
  });
});

describe("runBackup: nothing but counts leaves the run", () => {
  it("returns and logs no row text and no pathname", async () => {
    const consoles = (["log", "info", "warn", "error"] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => undefined),
    );
    const { deps } = setup();

    const result = await run(deps);

    const line = JSON.stringify(result);
    expect(line).not.toContain(SENTINEL_ROW);
    expect(line).not.toContain("SENTINEL-PATH");
    for (const spy of consoles) expect(spy).not.toHaveBeenCalled();
  });
});
