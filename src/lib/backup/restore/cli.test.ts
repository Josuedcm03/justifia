// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

import { describe, expect, it, vi } from "vitest";

import { exportSnapshot } from "../export";
import {
  createFakeBackupStore,
  createFakeSnapshotReader,
  createRecordingSql,
  type RecordingSqlOptions,
} from "../fakes";
import type { BackupStore } from "../ports";
import { BACKUP_REGISTRY } from "../registry";

import { isCliEntry, runRestore } from "./cli";

// The restore run end to end over fakes: two fake Blob stores, a recording
// `sql` double and a scripted clock. Nothing here reaches a database, a store
// or the network. URLs and tokens carry sentinel text so a test can prove no
// report ever quotes them.

const TARGET =
  "postgres://drill_user:DRILLPASS@ep-restore-sentinel.us-east-2.aws.neon.tech/restoredb";
const OWN =
  "postgres://app_user:APPPASS@ep-app-sentinel.us-east-2.aws.neon.tech/appdb";
const BACKUP_TOKEN = "vercel_blob_rw_BackupStore1_BACKUPSECRET";
const RESTORE_TOKEN = "vercel_blob_rw_RestoreStore2_RESTORESECRET";
const PRODUCTION_TOKEN = "vercel_blob_rw_ProdStore3_PRODSECRET";

const LEAKS = [
  "DRILLPASS",
  "APPPASS",
  "BACKUPSECRET",
  "RESTORESECRET",
  "PRODSECRET",
  "restore-sentinel",
  "app-sentinel",
  "BackupStore1",
  "RestoreStore2",
  "ProdStore3",
  "SENTINEL-PERSON",
  "SENTINEL-DB-DETAIL",
];

const COPIED = "copied-bytes";
const COPIED_PATH = "2026/copied.pdf";
const SNAPSHOT_AT = "2026-11-29T12:00:00.000Z";
// The scripted clock: the run starts here and every reading is one second on.
const RUN_START = Date.parse("2026-11-30T09:00:00.000Z");

const encode = (text: string) => new TextEncoder().encode(text);
const sha = (text: string) =>
  createHash("sha256").update(encode(text)).digest("hex");

type Env = Record<string, string | undefined>;

function validEnv(): Env {
  return {
    RESTORE_DATABASE_URL: TARGET,
    RESTORE_ALLOW_WRITES: "1",
    DATABASE_URL: OWN,
    BACKUP_BLOB_READ_WRITE_TOKEN: BACKUP_TOKEN,
    RESTORE_BLOB_READ_WRITE_TOKEN: RESTORE_TOKEN,
    BLOB_READ_WRITE_TOKEN: PRODUCTION_TOKEN,
  };
}

/** A real snapshot of the real registry: 1 request, 3 documents (2 without hash). */
async function snapshotBytes(tamper: boolean): Promise<Uint8Array> {
  const reader = createFakeSnapshotReader({
    snapshotAt: SNAPSHOT_AT,
    migrations: { count: 3, last: "1700" },
    tables: {
      Solicitud: [JSON.stringify({ Id: 1, Nombre: "SENTINEL-PERSON" })],
      DocumentoRespaldo: [
        JSON.stringify({
          Id: 1,
          Pathname: "2026/old-1.pdf",
          HuellaSha256: null,
        }),
        JSON.stringify({
          Id: 2,
          Pathname: "2026/old-2.pdf",
          HuellaSha256: null,
        }),
        JSON.stringify({
          Id: 3,
          Pathname: COPIED_PATH,
          HuellaSha256: sha(COPIED),
          TipoDetectado: "pdf",
        }),
      ],
    },
  });
  const exported = await exportSnapshot(
    reader,
    BACKUP_REGISTRY,
    new Date("2026-11-29T12:00:00.000Z"),
  );
  if (!tamper) return exported.body;
  const text = gunzipSync(exported.body).toString("utf8");
  // Same length, other content: the footer hash no longer matches the body.
  return gzipSync(text.replace("SENTINEL-PERSON", "SENTINEL-PERSOM"));
}

type Setup = {
  env?: Env;
  argv?: string[];
  sql?: RecordingSqlOptions;
  tamper?: boolean;
  seedSnapshot?: boolean;
  corruptRestore?: boolean;
};

async function setup(options: Setup = {}) {
  const backup = createFakeBackupStore();
  if (options.seedSnapshot !== false) {
    backup.seed(
      "db/2026-11-29.ndjson.gz",
      await snapshotBytes(!!options.tamper),
    );
  }
  backup.seed(`docs/${COPIED_PATH}`, encode(COPIED), "application/pdf");

  const restore = createFakeBackupStore();
  const restoreFacade: BackupStore = options.corruptRestore
    ? {
        ...restore,
        put: (key, _body, contentType) =>
          restore.put(key, encode("corrupted"), contentType),
      }
    : restore;

  const recording = createRecordingSql(options.sql);
  const connection = { connects: 0, ends: 0, urls: [] as string[] };
  let reading = 0;

  const deps = {
    env: { ...validEnv(), ...options.env },
    argv: options.argv ?? [],
    now: () => new Date(RUN_START + 1000 * reading++),
    createStore: (token: string): BackupStore => {
      if (token === BACKUP_TOKEN) return backup;
      if (token === RESTORE_TOKEN) return restoreFacade;
      throw new Error("Unexpected token");
    },
    connect: (url: string) => {
      connection.connects += 1;
      connection.urls.push(url);
      return {
        sql: recording.sql,
        end: async () => {
          connection.ends += 1;
        },
      };
    },
  };

  return { deps, backup, restore, recording, connection };
}

const everyReadOnly = (calls: { query: string }[]) =>
  calls.every((c) => /^select/i.test(c.query));

describe("runRestore: success", () => {
  it("restores, verifies and reports phases, counts, documents and the drill evaluation", async () => {
    const { deps, recording, restore } = await setup({
      argv: [
        "--drill-start",
        "2026-11-30T05:30:00.000Z",
        "--failure-at",
        "2026-11-30T08:00:00.000Z",
      ],
    });

    const outcome = await runRestore(deps);

    expect(outcome.exitCode).toBe(0);
    expect(outcome.report).toMatchObject({
      ok: true,
      snapshotAt: SNAPSHOT_AT,
      phasesMs: {
        download: 1000,
        verify: 1000,
        load: 1000,
        documents: 1000,
        total: 4000,
      },
      documents: { restored: 1, verified: 1, unverified: 0, missing: 2 },
      instants: {
        drillStart: "2026-11-30T05:30:00.000Z",
        failureAt: "2026-11-30T08:00:00.000Z",
        end: "2026-11-30T09:00:04.000Z",
      },
      drill: {
        restoreHours: 3.5,
        lossHours: 20,
        restoreMet: true,
        lossMet: true,
        met: true,
      },
    });
    if (!outcome.report.ok) throw new Error("expected a success report");
    expect(Object.keys(outcome.report.tables)).toEqual(
      BACKUP_REGISTRY.map((t) => t.name),
    );
    expect(outcome.report.tables.Solicitud).toBe(1);
    expect(outcome.report.tables.DocumentoRespaldo).toBe(3);
    expect(outcome.report.tables.EventoAuditoria).toBe(0);

    expect(recording.log).toEqual({ begun: 1, committed: 1, rolledBack: 0 });
    expect(restore.keys()).toEqual([COPIED_PATH]);
  });

  it("defaults the drill start and the failure instant to the run start", async () => {
    const { deps } = await setup();
    const outcome = await runRestore(deps);
    expect(outcome.report).toMatchObject({
      ok: true,
      instants: {
        drillStart: "2026-11-30T09:00:00.000Z",
        failureAt: "2026-11-30T09:00:00.000Z",
      },
      drill: { restoreHours: 0, lossHours: 21, met: true },
    });
  });

  it("reports a verified restore with an exceeded bound as exit 0 and met false", async () => {
    const { deps } = await setup({
      argv: ["--failure-at", "2026-12-01T13:00:00.000Z"],
    });
    const outcome = await runRestore(deps);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.report).toMatchObject({
      ok: true,
      drill: { lossHours: 49, lossMet: false, met: false },
    });
  });

  it("reads the newest dated snapshot key and ignores the other keys", async () => {
    const { deps, backup } = await setup();
    backup.seed("db/2026-11-27.ndjson.gz", encode("not a gzip"));
    backup.seed("db/2026-11-30.ndjson.gz", encode("also not a gzip"));
    backup.seed("db/latest.txt", encode("ignored"));
    const outcome = await runRestore(deps);
    // The 30th is the newest dated key and it is unreadable: it is the one used.
    expect(outcome.report).toMatchObject({
      ok: false,
      check: "snapshot-unreadable",
    });
    expect(backup.calls).toContainEqual({
      op: "get",
      key: "db/2026-11-30.ndjson.gz",
    });
    expect(backup.calls).not.toContainEqual({
      op: "get",
      key: "db/2026-11-29.ndjson.gz",
    });
  });

  it("opens the database with the URL of RESTORE_DATABASE_URL only, after the snapshot verified, and prints nothing", async () => {
    const logged = vi.spyOn(console, "log").mockImplementation(() => {});
    const { deps, connection } = await setup();
    const outcome = await runRestore(deps);
    expect(connection.urls).toEqual([TARGET]);
    expect(logged).not.toHaveBeenCalled();
    logged.mockRestore();
    expect(outcome.exitCode).toBe(0);
  });

  it("leaves no URL, token, store id, pathname or row content in the report", async () => {
    const { deps } = await setup();
    const text = JSON.stringify((await runRestore(deps)).report);
    expect(text.length).toBeGreaterThan(100);
    for (const leak of [...LEAKS, COPIED_PATH, "old-1.pdf"]) {
      expect(text).not.toContain(leak);
    }
  });
});

describe("runRestore: refusal table (BK-7)", () => {
  const rows: {
    name: string;
    setup: Setup;
    check: string;
    connects: number;
  }[] = [
    {
      name: "production endpoint",
      setup: {
        env: {
          RESTORE_DATABASE_URL:
            "postgres://u:DRILLPASS@ep-orange-math-1.us-east-2.aws.neon.tech/neondb",
        },
      },
      check: "production-endpoint",
      connects: 0,
    },
    {
      name: "equal to DATABASE_URL",
      setup: { env: { DATABASE_URL: TARGET } },
      check: "same-as-database-url",
      connects: 0,
    },
    {
      name: "RESTORE_ALLOW_WRITES unset",
      setup: { env: { RESTORE_ALLOW_WRITES: undefined } },
      check: "writes-not-allowed",
      connects: 0,
    },
    {
      name: "restore store equals the backup store",
      setup: {
        env: {
          RESTORE_BLOB_READ_WRITE_TOKEN:
            "vercel_blob_rw_BackupStore1_OTHERSECRET",
        },
      },
      check: "restore-store-is-backup-store",
      connects: 0,
    },
    {
      name: "restore store equals the production store",
      setup: {
        env: {
          RESTORE_BLOB_READ_WRITE_TOKEN:
            "vercel_blob_rw_ProdStore3_OTHERSECRET",
        },
      },
      check: "restore-store-is-production-store",
      connects: 0,
    },
    {
      name: "footer checksum mismatch",
      setup: { tamper: true },
      check: "snapshot-checksum",
      connects: 0,
    },
    {
      name: "rows in Solicitud",
      setup: { sql: { existing: { Solicitud: 2 } } },
      check: "target-not-empty",
      connects: 1,
    },
    {
      name: "rows in EventoAuditoria",
      setup: { sql: { existing: { EventoAuditoria: 1 } } },
      check: "target-not-empty",
      connects: 1,
    },
    {
      name: "migration level differs from the header",
      setup: { sql: { migrations: { count: 2, last: "1699" } } },
      check: "migration-level",
      connects: 1,
    },
  ];

  it.each(rows)(
    "refuses: $name, naming the check and writing nothing",
    async ({ setup: options, check, connects }) => {
      const { deps, recording, restore, connection } = await setup(options);
      const outcome = await runRestore(deps);

      expect(outcome.exitCode).toBe(2);
      expect(outcome.report).toMatchObject({ ok: false, check });
      // No write of any kind: reads only, no transaction, no document put.
      expect(everyReadOnly(recording.calls)).toBe(true);
      expect(recording.log.begun).toBe(0);
      expect(restore.calls).toEqual([]);
      // A connection that was opened is closed.
      expect(connection.connects).toBe(connects);
      expect(connection.ends).toBe(connects);
      const text = JSON.stringify(outcome.report);
      for (const leak of LEAKS) expect(text).not.toContain(leak);
    },
  );

  it("refuses before touching any store when the gate refuses", async () => {
    const { deps, backup } = await setup({
      env: { RESTORE_ALLOW_WRITES: undefined },
    });
    await runRestore(deps);
    expect(backup.calls).toEqual([]);
  });
});

describe("runRestore: snapshot and arguments", () => {
  it("refuses an empty backup store", async () => {
    const { deps, connection } = await setup({ seedSnapshot: false });
    const outcome = await runRestore(deps);
    expect(outcome.exitCode).toBe(2);
    expect(outcome.report).toMatchObject({ ok: false, check: "no-snapshot" });
    expect(connection.connects).toBe(0);
  });

  it("refuses a snapshot that is not gzip", async () => {
    const { deps, backup } = await setup({ seedSnapshot: false });
    backup.seed("db/2026-11-29.ndjson.gz", encode("plain text"));
    const outcome = await runRestore(deps);
    expect(outcome.exitCode).toBe(2);
    expect(outcome.report).toMatchObject({
      ok: false,
      check: "snapshot-unreadable",
    });
  });

  it.each([
    ["an invalid date", ["--drill-start", "yesterday"]],
    ["a date without a time", ["--failure-at", "2026-11-30"]],
    ["a flag without a value", ["--drill-start"]],
    ["an unknown flag", ["--force", "1"]],
    ["a stray argument", ["extra"]],
  ])("refuses %s before reading anything", async (_name, argv) => {
    const { deps, backup, connection } = await setup({ argv });
    const outcome = await runRestore(deps);
    expect(outcome.exitCode).toBe(2);
    expect(outcome.report).toMatchObject({
      ok: false,
      check: "invalid-arguments",
    });
    expect(backup.calls).toEqual([]);
    expect(connection.connects).toBe(0);
  });
});

describe("runRestore: failures after the guards", () => {
  it("fails non-zero naming the table on a count mismatch, commits nothing and closes the connection", async () => {
    const { deps, recording, restore, connection } = await setup({
      sql: { afterLoad: { Solicitud: 5 } },
    });
    const outcome = await runRestore(deps);

    expect(outcome.exitCode).toBe(1);
    expect(outcome.report).toMatchObject({
      ok: false,
      check: "count-mismatch",
      subject: "Solicitud",
    });
    expect(recording.log).toEqual({ begun: 1, committed: 0, rolledBack: 1 });
    // Documents are restored only after a committed load.
    expect(restore.calls).toEqual([]);
    expect(connection).toMatchObject({ connects: 1, ends: 1 });
  });

  it("fails non-zero naming only the pathname on a document hash mismatch", async () => {
    const { deps, connection } = await setup({ corruptRestore: true });
    const outcome = await runRestore(deps);

    expect(outcome.exitCode).toBe(1);
    expect(outcome.report).toMatchObject({
      ok: false,
      check: "hash-mismatch",
      subject: COPIED_PATH,
    });
    const text = JSON.stringify(outcome.report);
    for (const leak of LEAKS) expect(text).not.toContain(leak);
    expect(text).not.toContain(sha(COPIED));
    expect(connection).toMatchObject({ connects: 1, ends: 1 });
  });

  it("reports an unexpected error by class only, never its text, and closes the connection", async () => {
    const { deps, connection } = await setup({
      sql: {
        fail: {
          match: /^DELETE/,
          error: Object.assign(new Error("duplicate key SENTINEL-DB-DETAIL"), {
            code: "23505",
          }),
        },
      },
    });
    const outcome = await runRestore(deps);

    expect(outcome.exitCode).toBe(1);
    expect(outcome.report).toMatchObject({
      ok: false,
      check: "unexpected",
      errorClass: "Error",
      code: "23505",
    });
    const text = JSON.stringify(outcome.report);
    expect(text).not.toContain("SENTINEL-DB-DETAIL");
    expect(connection).toMatchObject({ connects: 1, ends: 1 });
  });

  it("keeps the phases already completed in a failure report", async () => {
    const { deps } = await setup({ sql: { afterLoad: { Solicitud: 5 } } });
    const outcome = await runRestore(deps);
    expect(outcome.report).toMatchObject({
      phasesMs: { download: 1000, verify: 1000, total: 3000 },
    });
  });
});

describe("the script entry", () => {
  it("declares exactly the backup:restore script", () => {
    const manifest = JSON.parse(
      readFileSync(path.resolve(__dirname, "../../../../package.json"), "utf8"),
    ) as { scripts: Record<string, string> };
    expect(manifest.scripts["backup:restore"]).toBe(
      "tsx src/lib/backup/restore/cli.ts",
    );
  });

  it.each([
    ["C:\\work\\justifia\\src\\lib\\backup\\restore\\cli.ts", true],
    ["/home/owner/justifia/src/lib/backup/restore/cli.ts", true],
    ["/home/owner/justifia/node_modules/vitest/vitest.mjs", false],
    ["/home/owner/justifia/src/lib/backup/restore/gate.ts", false],
    [undefined, false],
  ])("recognizes %s as the entry: %s", (argv1, expected) => {
    expect(isCliEntry(argv1)).toBe(expected);
  });
});
