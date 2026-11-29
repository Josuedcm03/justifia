import { isProductionEndpoint } from "@/lib/data/integration/guard";

// Gate of the restore CLI (BK-7). Pure, like `resolveIntegrationGate`: it reads
// the environment it is handed and decides, so the refusal table is unit-tested
// and runs BEFORE any download or write. A refusal names the failed check and
// the variable concerned, never a URL, a token or a store id.

type Env = Readonly<Record<string, string | undefined>>;

/** Every way the restore can refuse; stable ids the report and the tests use. */
export type RestoreCheck =
  // The gate (environment only).
  | "target-url-missing"
  | "target-url-invalid"
  | "production-endpoint"
  | "writes-not-allowed"
  | "same-as-database-url"
  | "production-looking-target"
  | "backup-token-missing"
  | "restore-token-missing"
  | "production-token-missing"
  | "token-unparseable"
  | "restore-store-is-backup-store"
  | "restore-store-is-production-store"
  // After the gate, still before any write.
  | "invalid-arguments"
  | "no-snapshot"
  | "snapshot-unreadable"
  | "snapshot-checksum"
  | "snapshot-invalid"
  | "migration-level"
  | "target-not-empty"
  | "tables-differ";

export type RestoreGate =
  | { mode: "refuse"; check: RestoreCheck; reason: string }
  | {
      mode: "run";
      databaseUrl: string;
      backupToken: string;
      restoreToken: string;
    };

/** A guard refused before any write (exit code 2). */
export class RestoreRefusal extends Error {
  constructor(
    readonly check: RestoreCheck,
    reason: string,
  ) {
    super(reason);
    this.name = "RestoreRefusal";
  }
}

/** The run started writing and a verification failed (exit code 1). */
export class RestoreMismatch extends Error {
  constructor(
    readonly kind: "count" | "hash" | "sequence",
    /** A table name or a document pathname: never row content. */
    readonly subject: string,
  ) {
    super(`Restore failed: ${kind} mismatch (${subject})`);
    this.name = "RestoreMismatch";
  }
}

const PRODUCTION_LOOKING = /prod/i;

/**
 * The store id of a Vercel Blob read-write token,
 * `vercel_blob_rw_<storeId>_<secret>`, or null when the value has another
 * shape. Two tokens of one store share the id, so the id is what is compared.
 */
function storeIdOf(token: string): string | null {
  const parts = token.split("_");
  if (parts.length < 5) return null;
  if (parts[0] !== "vercel" || parts[1] !== "blob" || parts[2] !== "rw") {
    return null;
  }
  const secret = parts.slice(4).join("_");
  if (parts[3] === "" || secret === "") return null;
  return parts[3].toLowerCase();
}

function refuse(check: RestoreCheck, reason: string): RestoreGate {
  return { mode: "refuse", check, reason };
}

export function resolveRestoreGate(env: Env): RestoreGate {
  const url = env.RESTORE_DATABASE_URL;
  if (!url) {
    return refuse("target-url-missing", "RESTORE_DATABASE_URL is not set.");
  }

  // Checked before anything else, so no opt-in can make it pass.
  if (isProductionEndpoint(url)) {
    return refuse(
      "production-endpoint",
      "RESTORE_DATABASE_URL points at the production Neon endpoint.",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return refuse(
      "target-url-invalid",
      "RESTORE_DATABASE_URL is not a valid URL.",
    );
  }

  if (env.RESTORE_ALLOW_WRITES !== "1") {
    return refuse(
      "writes-not-allowed",
      "RESTORE_ALLOW_WRITES=1 is required: the restore deletes and writes rows.",
    );
  }

  if (env.DATABASE_URL && env.DATABASE_URL === url) {
    return refuse(
      "same-as-database-url",
      "RESTORE_DATABASE_URL equals the application's DATABASE_URL.",
    );
  }

  const database = parsed.pathname.replace(/^\//, "");
  if (
    PRODUCTION_LOOKING.test(parsed.hostname) ||
    PRODUCTION_LOOKING.test(database)
  ) {
    return refuse(
      "production-looking-target",
      "The restore host or database name looks like production.",
    );
  }

  const backupToken = env.BACKUP_BLOB_READ_WRITE_TOKEN;
  if (!backupToken) {
    return refuse(
      "backup-token-missing",
      "BACKUP_BLOB_READ_WRITE_TOKEN is not set.",
    );
  }
  const restoreToken = env.RESTORE_BLOB_READ_WRITE_TOKEN;
  if (!restoreToken) {
    return refuse(
      "restore-token-missing",
      "RESTORE_BLOB_READ_WRITE_TOKEN is not set.",
    );
  }
  // Without it the restore store could not be told apart from the production
  // store, so the guard fails closed instead of skipping that comparison.
  const productionToken = env.BLOB_READ_WRITE_TOKEN;
  if (!productionToken) {
    return refuse(
      "production-token-missing",
      "BLOB_READ_WRITE_TOKEN is not set: it is needed to prove the restore store is another store.",
    );
  }

  const backupStore = storeIdOf(backupToken);
  const restoreStore = storeIdOf(restoreToken);
  const productionStore = storeIdOf(productionToken);
  for (const [name, id] of [
    ["BACKUP_BLOB_READ_WRITE_TOKEN", backupStore],
    ["RESTORE_BLOB_READ_WRITE_TOKEN", restoreStore],
    ["BLOB_READ_WRITE_TOKEN", productionStore],
  ] as const) {
    if (id === null) {
      return refuse("token-unparseable", `${name} is not a Vercel Blob token.`);
    }
  }

  if (restoreStore === backupStore) {
    return refuse(
      "restore-store-is-backup-store",
      "The restore store is the backup store.",
    );
  }
  if (restoreStore === productionStore) {
    return refuse(
      "restore-store-is-production-store",
      "The restore store is the production store.",
    );
  }

  return { mode: "run", databaseUrl: url, backupToken, restoreToken };
}
