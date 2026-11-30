import { resolveRestoreGate } from "../restore/gate";

// Gate of the round-trip suite (BK-2, BK-8 `[PG]`). Pure, so the safety rules
// are unit-tested in the default run. The suite needs TWO disposable databases:
// the source it seeds and exports, and an empty migrated target the restore
// deletes from and writes to. The source is decided by the existing
// `INTEGRATION_*` gate (`vitest.integration.setup.ts` leaves its decision in the
// environment); the target is decided here, through the restore gate itself, so
// it is refused for exactly the reasons the real restore refuses.

type Env = Readonly<Record<string, string | undefined>>;

export type RoundTripGate =
  | { mode: "skip" }
  | { mode: "refuse"; reason: string }
  | {
      mode: "run";
      sourceUrl: string;
      targetUrl: string;
      /** The environment `runRestore` reads; every token in it is a placeholder. */
      restoreEnv: Record<string, string>;
    };

// Placeholders for the three Blob tokens the restore gate compares. The suite
// uses in-memory stores, so no real token is ever read or needed; the ids only
// have to differ, as three distinct stores do.
const BACKUP_PLACEHOLDER = "vercel_blob_rw_roundtripbackup_placeholder";
const RESTORE_PLACEHOLDER = "vercel_blob_rw_roundtriprestore_placeholder";
const PRODUCTION_PLACEHOLDER = "vercel_blob_rw_roundtripsource_placeholder";

function isSet(value: string | undefined): value is string {
  return value !== undefined && value !== "";
}

/**
 * Host (without a `-pooler` suffix) and path of a database URL, or the raw text
 * when it does not parse. Credentials and options are left out, so one database
 * reached two ways has one identity.
 */
function databaseIdentity(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/-pooler(?=\.)/, "");
    return `${host}${parsed.pathname}`;
  } catch {
    return url;
  }
}

/**
 * - `skip`: the source gate skipped, or no target was named. Other integration
 *   suites keep running with the source alone.
 * - `refuse`: the source gate refused, or the target is unsafe or is the
 *   source. The suite fails loudly instead of skipping.
 * - `run`: a disposable source and a disposable, different target.
 *
 * A reason names the failed check and never quotes a URL.
 */
export function resolveRoundTripGate(env: Env): RoundTripGate {
  if (env.INTEGRATION_GATE_MODE === "refuse") {
    return {
      mode: "refuse",
      reason:
        env.INTEGRATION_GATE_REASON ??
        "The integration gate refused to run the suites.",
    };
  }
  if (env.INTEGRATION_GATE_MODE !== "run") return { mode: "skip" };

  const targetUrl = env.INTEGRATION_RESTORE_DATABASE_URL;
  const sourceUrl = env.INTEGRATION_DATABASE_URL;
  if (!isSet(targetUrl)) return { mode: "skip" };
  if (!isSet(sourceUrl)) return { mode: "skip" };

  // The restore deletes every row it can before loading: pointed at the source
  // it would destroy the data just exported.
  if (
    targetUrl === sourceUrl ||
    databaseIdentity(targetUrl) === databaseIdentity(sourceUrl)
  ) {
    return {
      mode: "refuse",
      reason:
        "INTEGRATION_RESTORE_DATABASE_URL refused (same-database): it is the database the suite exports from.",
    };
  }

  const restoreEnv: Record<string, string> = {
    RESTORE_DATABASE_URL: targetUrl,
    RESTORE_ALLOW_WRITES: env.INTEGRATION_ALLOW_WRITES ?? "",
    BACKUP_BLOB_READ_WRITE_TOKEN: BACKUP_PLACEHOLDER,
    RESTORE_BLOB_READ_WRITE_TOKEN: RESTORE_PLACEHOLDER,
    BLOB_READ_WRITE_TOKEN: PRODUCTION_PLACEHOLDER,
    // The application URL the setup file saw before it replaced DATABASE_URL.
    ...(isSet(env.INTEGRATION_FORBIDDEN_URL)
      ? { DATABASE_URL: env.INTEGRATION_FORBIDDEN_URL }
      : {}),
  };

  const restore = resolveRestoreGate(restoreEnv);
  if (restore.mode === "refuse") {
    return {
      mode: "refuse",
      reason: `INTEGRATION_RESTORE_DATABASE_URL refused (${restore.check}): ${restore.reason}`,
    };
  }

  return { mode: "run", sourceUrl, targetUrl, restoreEnv };
}
