import { gunzipSync } from "node:zlib";

import postgres from "postgres";

import { createBackupBlobStore } from "../adapters/blob-backup-store";
import {
  parseSnapshot,
  SnapshotFormatError,
  type ParsedSnapshot,
} from "../format";
import type { BackupStore } from "../ports";
import { BACKUP_REGISTRY } from "../registry";

import {
  documentsOf,
  restoreDocuments,
  type DocumentCounts,
} from "./documents";
import { evaluateDrill, type DrillEvaluation } from "./drill";
import {
  RestoreMismatch,
  RestoreRefusal,
  resolveRestoreGate,
  type RestoreCheck,
} from "./gate";
import { checkTarget, loadSnapshot, type RestoreSql } from "./load";

// `npm run backup:restore` (BK-7 to BK-9): restores the newest database snapshot
// of the backup store into an empty migrated database and the documents into a
// separate restore store, then prints one JSON report.
//
// This file and everything it imports run under tsx, outside Next. It must NOT
// import the application env or db modules or `server-only` (the boundary test
// scans for it): the target comes from RESTORE_DATABASE_URL and is opened with
// its own `postgres` client, and the environment is read in one place, below.
//
// The report holds counts, instants and timings only: never a URL, a token, a
// store id or row content. A hash failure names the pathname and a count failure
// names the table. No environment file is loaded: the owner sets the variables.

export type RestorePhase = "download" | "verify" | "load" | "documents";

export type PhaseTimings = Record<RestorePhase, number> & { total: number };

export type RestoreFailureCheck =
  | RestoreCheck
  | "count-mismatch"
  | "hash-mismatch"
  | "sequence-mismatch"
  | "unexpected";

export type RestoreReport =
  | {
      ok: true;
      /** The snapshot instant of the backup header. */
      snapshotAt: string;
      phasesMs: PhaseTimings;
      /** Rows per table, verified against the footer. */
      tables: Record<string, number>;
      documents: DocumentCounts;
      instants: { drillStart: string; failureAt: string; end: string };
      drill: DrillEvaluation;
    }
  | {
      ok: false;
      check: RestoreFailureCheck;
      /** A table name or a document pathname. */
      subject?: string;
      /** Refusals only: a fixed text that quotes no value. */
      reason?: string;
      /** Unexpected errors only: the class and the SQLSTATE, never the text. */
      errorClass?: string;
      code?: string;
      phasesMs: Partial<PhaseTimings>;
    };

export type RestoreOutcome = {
  /** 0 restored and verified, 1 failed after the guards, 2 refused. */
  exitCode: 0 | 1 | 2;
  report: RestoreReport;
};

export type RestoreDeps = {
  env: Readonly<Record<string, string | undefined>>;
  /** The arguments after the script name. */
  argv: readonly string[];
  now: () => Date;
  createStore: (token: string) => BackupStore;
  /** Opens the target. `end` is called in every path that opened it. */
  connect: (url: string) => { sql: RestoreSql; end: () => Promise<void> };
};

const SNAPSHOT_KEY = /^db\/\d{4}-\d{2}-\d{2}\.ndjson\.gz$/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const USAGE = "Usage: --drill-start <iso instant> --failure-at <iso instant>.";
const DOCUMENT_TABLE = "DocumentoRespaldo";

function parseArguments(
  argv: readonly string[],
  startedAt: Date,
): { drillStart: Date; failureAt: Date } {
  const given = new Map<string, Date>();
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    const instant = value === undefined ? null : new Date(value);
    if (
      (flag !== "--drill-start" && flag !== "--failure-at") ||
      value === undefined ||
      !ISO_INSTANT.test(value) ||
      Number.isNaN(instant?.getTime())
    ) {
      // Never echoes the argument.
      throw new RestoreRefusal("invalid-arguments", USAGE);
    }
    given.set(flag, instant as Date);
  }
  return {
    drillStart: given.get("--drill-start") ?? startedAt,
    failureAt: given.get("--failure-at") ?? startedAt,
  };
}

/** The newest `db/YYYY-MM-DD.ndjson.gz` key; the date sorts as text. */
function newestSnapshotKey(keys: readonly string[]): string | null {
  const dated = keys.filter((key) => SNAPSHOT_KEY.test(key)).sort();
  return dated.length > 0 ? dated[dated.length - 1] : null;
}

async function downloadSnapshot(backup: BackupStore): Promise<string> {
  const key = newestSnapshotKey(await backup.list("db/"));
  const found = key === null ? null : await backup.get(key);
  if (found === null) {
    throw new RestoreRefusal(
      "no-snapshot",
      "The backup store holds no database snapshot.",
    );
  }
  const bytes = Buffer.from(await new Response(found.stream).arrayBuffer());
  try {
    return gunzipSync(bytes).toString("utf8");
  } catch {
    throw new RestoreRefusal(
      "snapshot-unreadable",
      "The newest snapshot is not a readable gzip file.",
    );
  }
}

function verifySnapshot(text: string): ParsedSnapshot {
  try {
    return parseSnapshot(text);
  } catch (error) {
    if (error instanceof SnapshotFormatError) {
      throw new RestoreRefusal(
        error.check === "hash mismatch"
          ? "snapshot-checksum"
          : "snapshot-invalid",
        error.message,
      );
    }
    throw error;
  }
}

function failureOf(
  error: unknown,
): Pick<Extract<RestoreReport, { ok: false }>, "check"> &
  Partial<Extract<RestoreReport, { ok: false }>> & { exitCode: 1 | 2 } {
  if (error instanceof RestoreRefusal) {
    return { exitCode: 2, check: error.check, reason: error.message };
  }
  if (error instanceof RestoreMismatch) {
    return {
      exitCode: 1,
      check: `${error.kind}-mismatch`,
      subject: error.subject,
    };
  }
  const code = (error as { code?: unknown } | null)?.code;
  return {
    exitCode: 1,
    check: "unexpected",
    errorClass: error instanceof Error ? error.name : "NonError",
    ...(typeof code === "string" && /^[A-Za-z0-9_]{1,20}$/.test(code)
      ? { code }
      : {}),
  };
}

export async function runRestore(deps: RestoreDeps): Promise<RestoreOutcome> {
  const startedAt = deps.now();
  let last = startedAt.getTime();
  const phasesMs: Partial<PhaseTimings> = {};
  const lap = (phase: RestorePhase): number => {
    const at = deps.now().getTime();
    phasesMs[phase] = at - last;
    last = at;
    return at;
  };
  let connection: ReturnType<RestoreDeps["connect"]> | null = null;

  try {
    const { drillStart, failureAt } = parseArguments(deps.argv, startedAt);

    const gate = resolveRestoreGate(deps.env);
    if (gate.mode === "refuse") {
      throw new RestoreRefusal(gate.check, gate.reason);
    }
    const backup = deps.createStore(gate.backupToken);
    const restore = deps.createStore(gate.restoreToken);

    const text = await downloadSnapshot(backup);
    lap("download");

    // Footer checksum first, then the target: nothing is opened for a bad file.
    const snapshot = verifySnapshot(text);
    connection = deps.connect(gate.databaseUrl);
    await checkTarget(connection.sql, snapshot.header, BACKUP_REGISTRY);
    lap("verify");

    const tables = await loadSnapshot(
      connection.sql,
      snapshot,
      BACKUP_REGISTRY,
    );
    lap("load");

    const documents = await restoreDocuments(
      documentsOf(snapshot.rows.get(DOCUMENT_TABLE) ?? []),
      backup,
      restore,
    );
    const end = lap("documents");

    phasesMs.total = end - startedAt.getTime();
    const endAt = new Date(end);
    return {
      exitCode: 0,
      report: {
        ok: true,
        snapshotAt: snapshot.header.snapshotAt,
        phasesMs: phasesMs as PhaseTimings,
        tables,
        documents,
        instants: {
          drillStart: drillStart.toISOString(),
          failureAt: failureAt.toISOString(),
          end: endAt.toISOString(),
        },
        drill: evaluateDrill({
          drillStart,
          failureAt,
          end: endAt,
          snapshotAt: new Date(snapshot.header.snapshotAt),
        }),
      },
    };
  } catch (error) {
    phasesMs.total = deps.now().getTime() - startedAt.getTime();
    const { exitCode, ...failure } = failureOf(error);
    return {
      exitCode,
      report: { ok: false, ...failure, phasesMs },
    };
  } finally {
    // Closed in every path that opened it; a failing close hides nothing.
    await connection?.end().catch(() => undefined);
  }
}

/** True when this file is the script tsx was asked to run (not an import). */
export function isCliEntry(argv1: string | undefined): boolean {
  return (
    argv1 !== undefined &&
    argv1.replace(/\\/g, "/").endsWith("/backup/restore/cli.ts")
  );
}

async function main(): Promise<void> {
  const outcome = await runRestore({
    env: process.env,
    argv: process.argv.slice(2),
    now: () => new Date(),
    createStore: createBackupBlobStore,
    connect: (url) => {
      const client = postgres(url, { max: 1, prepare: false });
      return {
        // `postgres` offers the two members of `RestoreSql`; its own generic
        // types are wider than the narrow port.
        sql: client as unknown as RestoreSql,
        end: () => client.end(),
      };
    },
  });
  console.log(JSON.stringify(outcome.report, null, 2));
  process.exitCode = outcome.exitCode;
}

if (isCliEntry(process.argv[1])) {
  main().catch(() => {
    // Nothing about the error is printed: it may quote a URL or a row.
    console.log(JSON.stringify({ ok: false, check: "unexpected" }));
    process.exitCode = 1;
  });
}
