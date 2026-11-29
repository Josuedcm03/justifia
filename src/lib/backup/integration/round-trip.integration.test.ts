import { createHash, randomUUID } from "node:crypto";
import { gunzipSync } from "node:zlib";

import { count, eq, sql } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db } from "@/db";
import { documentoRespaldo, solicitud, usuario } from "@/db/schema";
import { createFixtures } from "@/lib/data/integration/fixtures";
import { buildPathname } from "@/lib/intake/pathnames";

import { createPgSnapshotRunner } from "../adapters/pg-snapshot-reader";
import { exportSnapshot } from "../export";
import { createFakeBackupStore, createFakeDocumentSource } from "../fakes";
import { parseSnapshot, snapshotKey } from "../format";
import type { WithSnapshot } from "../ports";
import { BACKUP_REGISTRY } from "../registry";
import {
  runRestore,
  type RestoreDeps,
  type RestoreOutcome,
  type RestoreReport,
} from "../restore/cli";
import type { RestoreSql } from "../restore/load";
import { runBackup, type BackupResult } from "../run";

import { resolveRoundTripGate } from "./round-trip-gate";

// Real-Postgres proof of RNF-08 (data-backup, BK-2 "One consistent snapshot" and
// BK-8 "Round trip"). The unit tests drive the export and the restore over
// doubles; this suite makes two real databases accept them:
//   - the REAL `SnapshotReader` adapter exports a seeded source inside one
//     read-only repeatable-read transaction, with the real `runBackup`;
//   - the REAL `runRestore` (gate, newest snapshot, footer check, migration
//     level, emptiness, `INSERT ... jsonb_populate_recordset`, `OVERRIDING
//     SYSTEM VALUE`, `setval`, count check) loads it into an empty migrated
//     target, and the documents go through two in-memory Blob stores;
//   - every table of the target is compared with the source row by row, a fresh
//     insert gets an id above the restored maximum (including the partitioned
//     `EventoAuditoria`, which settles the design's open question on
//     `pg_get_serial_sequence`), and a second restore is refused.
// No Blob store is called: both stores are the in-memory fakes.
//
// HOW TO RUN (never part of `npm test`; owner-run, task 5.8):
//   INTEGRATION_DATABASE_URL=<disposable source url>
//   INTEGRATION_ALLOW_WRITES=1
//   INTEGRATION_RESTORE_DATABASE_URL=<empty migrated target url>
//   npm run test:integration -- round-trip
// Both databases need every migration applied (the restore refuses a different
// migration level). Without INTEGRATION_RESTORE_DATABASE_URL, or without
// INTEGRATION_DATABASE_URL, the suite is skipped. Both URLs go through the
// guards: neither may be the production endpoint, the target may not be the
// source or the application database, and the opt-in is required.
//
// Residue: the source keeps its audit rows (append-only) and the catalog rows
// they pin, like every integration suite. The TARGET is single use: the restore
// loads `EventoAuditoria`, which cannot be emptied, so a second restore into it
// is refused (that refusal is one of the cases below). Use a fresh target for a
// repeat run.

// Decided by vitest.integration.setup.ts (source) and by the restore gate
// (target) before any test runs.
const gate = resolveRoundTripGate(process.env);
if (gate.mode === "refuse") {
  throw new Error(`Refusing to run the round-trip suite: ${gate.reason}`);
}

const quoted = (name: string) => `"${name}"`;

type Query = (text: string) => Promise<readonly Record<string, unknown>[]>;
type Digest = { n: number; hash: string };
type Digests = Map<string, Digest>;

/**
 * Row count and a hash of every row of every registered table, rows ordered by
 * their primary key. `to_jsonb` is what the export writes, and the session time
 * zone is pinned so both databases print the same instants.
 */
async function tableDigests(
  inTransaction: (work: (query: Query) => Promise<Digests>) => Promise<Digests>,
): Promise<Digests> {
  return inTransaction(async (query) => {
    await query("select set_config('TimeZone', 'UTC', true)");
    const digests: Digests = new Map();
    for (const table of BACKUP_REGISTRY) {
      const order = table.orderBy.map((column) => `t.${quoted(column)}`);
      const [row] = await query(
        `select count(*)::int as "n", md5(coalesce(string_agg(to_jsonb(t)::text, E'\\n' order by ${order.join(", ")}), '')) as "hash" from ${quoted(table.name)} t`,
      );
      digests.set(table.name, { n: Number(row.n), hash: String(row.hash) });
    }
    return digests;
  });
}

const IDENTITY_TABLES = BACKUP_REGISTRY.filter((t) => t.identity !== null);

// Fictitious file bodies. The stored digest of the hashed one is computed from
// its bytes, so the restore's read-back check has something real to match.
const UNHASHED_BODY = "%PDF-1.4 round trip document without a digest";
const HASHED_BODY = "%PDF-1.4 round trip document with a digest";

describe.skipIf(gate.mode !== "run")(
  "backup export and restore round trip (real Postgres, RNF-08)",
  () => {
    const fixtures = createFixtures();
    const backupStore = createFakeBackupStore();
    const restoreStore = createFakeBackupStore();

    let target: ReturnType<typeof postgres> | undefined;
    let restoreEnv: Record<string, string> = {};
    let startedAt = new Date();
    let backupRun: BackupResult;
    let outcome: RestoreOutcome;
    let sourceDigests: Digests;
    let targetDigests: Digests;
    let unhashedPathname = "";
    let hashedPathname = "";
    let missingPathname = "";

    function targetClient(): ReturnType<typeof postgres> {
      if (!target) throw new Error("The target connection is not open.");
      return target;
    }

    const connect: RestoreDeps["connect"] = (url) => {
      const client = postgres(url, { max: 1, prepare: false });
      return {
        sql: client as unknown as RestoreSql,
        end: () => client.end(),
      };
    };

    function restoreDeps(): RestoreDeps {
      return {
        env: restoreEnv,
        argv: [],
        now: () => new Date(),
        createStore: (token) =>
          token === restoreEnv.RESTORE_BLOB_READ_WRITE_TOKEN
            ? restoreStore
            : backupStore,
        connect,
      };
    }

    function restored(): Extract<RestoreReport, { ok: true }> {
      if (!outcome.report.ok) {
        throw new Error(
          `The restore did not complete: ${JSON.stringify(outcome.report)}`,
        );
      }
      return outcome.report;
    }

    beforeAll(async () => {
      if (gate.mode !== "run") throw new Error("The suite is not enabled.");
      restoreEnv = gate.restoreEnv;
      target = postgres(gate.targetUrl, { max: 1, prepare: false });

      // Fail fast and readable when either database is unreachable or unmigrated.
      await db.select({ n: count() }).from(solicitud);
      await target`select count(*) from drizzle."__drizzle_migrations"`;

      // Seed the source: every table the requests touch gets fictitious rows,
      // including audit rows (the submission writes one per request).
      const group = await fixtures.addGroup();
      const unhashed = await fixtures.addSubmittedRequest(group);
      const missing = await fixtures.addSubmittedRequest(group);
      const student = await fixtures.addStudent();
      const draft = await fixtures.addDraft(student.id);
      unhashedPathname = unhashed.pathname;
      missingPathname = missing.pathname;
      hashedPathname = buildPathname(draft, randomUUID(), "pdf");
      await db.insert(documentoRespaldo).values({
        solicitudId: draft,
        pathname: hashedPathname,
        nombreOriginal: "constancia.pdf",
        tipoDetectado: "pdf",
        tamanoBytes: HASHED_BODY.length,
        estado: "valido",
        huellaSha256: createHash("sha256")
          .update(HASHED_BODY, "utf8")
          .digest("hex"),
      });

      // The production store holds two of the three documents: the third is
      // missing at the source, as two real rows are (BK-9 amendment).
      const source = createFakeDocumentSource({
        [unhashedPathname]: UNHASHED_BODY,
        [hashedPathname]: HASHED_BODY,
      });

      startedAt = new Date();
      backupRun = await runBackup(
        startedAt,
        {
          withSnapshot: createPgSnapshotRunner(db),
          backup: backupStore,
          source,
        },
        { dryRun: false },
      );

      outcome = await runRestore(restoreDeps());

      sourceDigests = await tableDigests((work) =>
        db.transaction((tx) =>
          work(async (text) => Array.from(await tx.execute(sql.raw(text)))),
        ),
      );
      targetDigests = await tableDigests((work) =>
        targetClient().begin((tx) => work((text) => tx.unsafe(text))),
      );
    });

    afterAll(async () => {
      await fixtures.cleanup();
      await target?.end();
    });

    it("exports one object for today and restores it with exit code 0", () => {
      expect(backupStore.keys().filter((key) => key.startsWith("db/"))).toEqual(
        [snapshotKey(startedAt)],
      );
      expect(outcome.exitCode, JSON.stringify(outcome.report)).toBe(0);
      expect(restored().drill.met).toBe(true);
    });

    it("seeds every table the comparison relies on", () => {
      for (const name of [
        "Usuario",
        "Grupo",
        "Solicitud",
        "DocumentoRespaldo",
        "EventoAuditoria",
      ]) {
        expect(sourceDigests.get(name)?.n, name).toBeGreaterThan(0);
      }
    });

    it.each(BACKUP_REGISTRY.map((table) => table.name))(
      "restores %s with the same count and the same rows as the source",
      (name) => {
        const source = sourceDigests.get(name);
        expect(source).toBeDefined();
        expect(targetDigests.get(name)).toEqual(source);
        expect(restored().tables[name]).toBe(source?.n);
      },
    );

    it.each(IDENTITY_TABLES.map((table) => table.name))(
      "resets the identity sequence of %s above the restored maximum",
      async (name) => {
        const table = BACKUP_REGISTRY.find((t) => t.name === name);
        const identity = table?.identity;
        expect(identity).toBeTruthy();
        if (!table || !identity) return;

        const [{ seq }] = await targetClient().unsafe(
          `select pg_get_serial_sequence('${quoted(table.name)}', '${identity}') as "seq"`,
        );
        expect(seq, "pg_get_serial_sequence").not.toBeNull();

        const [{ max }] = await targetClient().unsafe(
          `select coalesce(max(${quoted(identity)}), 0) as "max" from ${quoted(table.name)}`,
        );
        const [{ next }] = await targetClient().unsafe(
          `select nextval($1::regclass) as "next"`,
          [seq],
        );
        expect(Number(next)).toBeGreaterThan(Number(max));
      },
    );

    it("gives a fresh Facultad row an id above the restored maximum", async () => {
      const [{ max }] = await targetClient()`
        select max("Id") as "max" from "Facultad"`;
      const [fresh] = await targetClient()`
        insert into "Facultad" ("Nombre")
        values (${`round trip probe ${randomUUID()}`})
        returning "Id"`;
      expect(Number(max)).toBeGreaterThan(0);
      expect(Number(fresh.Id)).toBeGreaterThan(Number(max));
    });

    it("gives a fresh EventoAuditoria row an id above the restored maximum (partitioned parent)", async () => {
      const [{ max }] = await targetClient()`
        select max("Id") as "max" from "EventoAuditoria"`;
      const [{ actor }] = await targetClient()`
        select min("Id") as "actor" from "Usuario"`;
      const [fresh] = await targetClient()`
        insert into "EventoAuditoria" ("ActorId", "Accion", "EntidadTipo", "EntidadId", "Datos")
        values (${Number(actor)}, 'round-trip.probe', 'Solicitud', 1, '{}'::jsonb)
        returning "Id"`;
      expect(Number(max)).toBeGreaterThan(0);
      expect(Number(fresh.Id)).toBeGreaterThan(Number(max));
    });

    it("restores the copied documents with their digest checked and reports the one missing at the source", async () => {
      // What the backup run said: two copied, the rest missing at the source.
      expect(backupRun.documents.copied).toBe(2);
      expect(backupRun.documents.missing).toBeGreaterThanOrEqual(1);
      expect(backupRun.documents.deferred).toBe(0);
      expect(backupRun.documents.failures).toBe(0);

      // The drill rule: everything copied is restored and checked, and the
      // restore misses exactly what the backup run missed.
      expect(restored().documents).toEqual({
        restored: backupRun.documents.copied,
        verified: 1,
        unverified: 1,
        missing: backupRun.documents.missing,
      });

      expect(restoreStore.keys()).toEqual(
        [hashedPathname, unhashedPathname].sort(),
      );
      expect(restoreStore.keys()).not.toContain(missingPathname);

      const stored = await restoreStore.get(hashedPathname);
      expect(stored?.contentType).toBe("application/pdf");
      expect(await new Response(stored?.stream).text()).toBe(HASHED_BODY);
    });

    it("refuses a second restore into the now non-empty target and writes nothing", async () => {
      const before = await tableDigests((work) =>
        targetClient().begin((tx) => work((text) => tx.unsafe(text))),
      );
      const restoreCalls = restoreStore.calls.length;

      const again = await runRestore(restoreDeps());

      expect(again.exitCode).toBe(2);
      expect(again.report).toMatchObject({
        ok: false,
        check: "target-not-empty",
      });
      expect(restoreStore.calls.length).toBe(restoreCalls);
      expect(
        await tableDigests((work) =>
          targetClient().begin((tx) => work((text) => tx.unsafe(text))),
        ),
      ).toEqual(before);
    });

    it("reads one consistent instant while rows are inserted in two tables", async () => {
      const planted: { studentId: number; draftId: number }[] = [];
      const real = createPgSnapshotRunner(db);

      // Right before `Solicitud` is read (its parent `Usuario` is already
      // read), commit a new student and a new draft in other connections. A
      // read-committed export would then see a draft whose student it never
      // read; the repeatable-read snapshot sees neither.
      const withPlanting: WithSnapshot = (read) =>
        real((reader) =>
          read({
            snapshotAt: () => reader.snapshotAt(),
            migrationLevel: () => reader.migrationLevel(),
            async page(table, limit, offset) {
              if (table.name === "Solicitud" && planted.length === 0) {
                const student = await fixtures.addStudent();
                const draftId = await fixtures.addDraft(student.id);
                planted.push({ studentId: student.id, draftId });
              }
              return reader.page(table, limit, offset);
            },
          }),
        );

      const exported = await withPlanting((reader) =>
        exportSnapshot(reader, BACKUP_REGISTRY, new Date()),
      );
      const snapshot = parseSnapshot(
        gunzipSync(exported.body).toString("utf8"),
      );
      const rows = (table: string) => snapshot.rows.get(table) ?? [];

      expect(planted).toHaveLength(1);
      const [{ studentId, draftId }] = planted;

      // Both rows are committed in the source, so their absence is the snapshot's.
      const [student] = await db
        .select({ n: count() })
        .from(usuario)
        .where(eq(usuario.id, studentId));
      const [draft] = await db
        .select({ n: count() })
        .from(solicitud)
        .where(eq(solicitud.id, draftId));
      expect(student.n).toBe(1);
      expect(draft.n).toBe(1);

      const users = new Set(rows("Usuario").map((row) => row.Id));
      const requests = new Set(rows("Solicitud").map((row) => row.Id));
      expect(users.size).toBeGreaterThan(0);
      expect(requests.size).toBeGreaterThan(0);
      expect(users.has(studentId)).toBe(false);
      expect(requests.has(draftId)).toBe(false);

      // No child row whose parent is absent, across both inserted tables and
      // the documents that hang from the requests.
      for (const row of rows("Solicitud")) {
        expect(users.has(row.EstudianteId), "Solicitud.EstudianteId").toBe(
          true,
        );
      }
      expect(rows("DocumentoRespaldo").length).toBeGreaterThan(0);
      for (const row of rows("DocumentoRespaldo")) {
        expect(requests.has(row.SolicitudId), "Documento.SolicitudId").toBe(
          true,
        );
      }
      expect(exported.counts.Solicitud).toBe(requests.size);
    });
  },
);
