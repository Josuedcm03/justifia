import { describe, expect, it } from "vitest";

import { resolveRestoreGate } from "./gate";

// Fictitious values. The URLs and tokens carry sentinel text so a test can prove
// a refusal never quotes them.
const TARGET =
  "postgres://drill_user:DRILLPASS@ep-restore-sentinel.us-east-2.aws.neon.tech/restoredb";
const OWN =
  "postgres://app_user:APPPASS@ep-app-sentinel.us-east-2.aws.neon.tech/appdb";
const BACKUP_TOKEN = "vercel_blob_rw_BackupStore1_BACKUPSECRET";
const RESTORE_TOKEN = "vercel_blob_rw_RestoreStore2_RESTORESECRET";
const PRODUCTION_TOKEN = "vercel_blob_rw_ProdStore3_PRODSECRET";

const SECRET_TEXT = [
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
];

function valid(): Record<string, string | undefined> {
  return {
    RESTORE_DATABASE_URL: TARGET,
    RESTORE_ALLOW_WRITES: "1",
    DATABASE_URL: OWN,
    BACKUP_BLOB_READ_WRITE_TOKEN: BACKUP_TOKEN,
    RESTORE_BLOB_READ_WRITE_TOKEN: RESTORE_TOKEN,
    BLOB_READ_WRITE_TOKEN: PRODUCTION_TOKEN,
  };
}

describe("resolveRestoreGate", () => {
  it("proceeds when every guard is satisfied and hands back what the run needs", () => {
    expect(resolveRestoreGate(valid())).toEqual({
      mode: "run",
      databaseUrl: TARGET,
      backupToken: BACKUP_TOKEN,
      restoreToken: RESTORE_TOKEN,
    });
  });

  it("proceeds when DATABASE_URL is unset (the comparison only applies when set)", () => {
    const env = { ...valid(), DATABASE_URL: undefined };
    expect(resolveRestoreGate(env).mode).toBe("run");
  });

  describe("refusal table: one violation per row", () => {
    const rows: {
      name: string;
      change: Record<string, string | undefined>;
      check: string;
    }[] = [
      {
        name: "target URL unset",
        change: { RESTORE_DATABASE_URL: undefined },
        check: "target-url-missing",
      },
      {
        name: "target URL empty",
        change: { RESTORE_DATABASE_URL: "" },
        check: "target-url-missing",
      },
      {
        name: "target URL unparseable",
        change: { RESTORE_DATABASE_URL: "not a url" },
        check: "target-url-invalid",
      },
      {
        name: "production endpoint (direct host)",
        change: {
          RESTORE_DATABASE_URL:
            "postgres://u:DRILLPASS@ep-orange-math-123.us-east-2.aws.neon.tech/neondb",
        },
        check: "production-endpoint",
      },
      {
        name: "production endpoint (pooler host)",
        change: {
          RESTORE_DATABASE_URL:
            "postgres://u:DRILLPASS@ep-orange-math-123-pooler.us-east-2.aws.neon.tech/neondb",
        },
        check: "production-endpoint",
      },
      {
        name: "production endpoint in an unparseable value",
        change: { RESTORE_DATABASE_URL: "ep-orange-math is not a url" },
        check: "production-endpoint",
      },
      {
        name: "RESTORE_ALLOW_WRITES unset",
        change: { RESTORE_ALLOW_WRITES: undefined },
        check: "writes-not-allowed",
      },
      {
        name: "RESTORE_ALLOW_WRITES other than 1",
        change: { RESTORE_ALLOW_WRITES: "true" },
        check: "writes-not-allowed",
      },
      {
        name: "equal to DATABASE_URL",
        change: { DATABASE_URL: TARGET },
        check: "same-as-database-url",
      },
      {
        name: "host looks like production",
        change: {
          RESTORE_DATABASE_URL:
            "postgres://u:DRILLPASS@ep-production-copy.us-east-2.aws.neon.tech/restoredb",
        },
        check: "production-looking-target",
      },
      {
        name: "database name looks like production",
        change: {
          RESTORE_DATABASE_URL:
            "postgres://u:DRILLPASS@ep-restore-sentinel.us-east-2.aws.neon.tech/prod_copy",
        },
        check: "production-looking-target",
      },
      {
        name: "backup token unset",
        change: { BACKUP_BLOB_READ_WRITE_TOKEN: undefined },
        check: "backup-token-missing",
      },
      {
        name: "restore token unset",
        change: { RESTORE_BLOB_READ_WRITE_TOKEN: "" },
        check: "restore-token-missing",
      },
      {
        name: "production token unset (nothing to compare against)",
        change: { BLOB_READ_WRITE_TOKEN: undefined },
        check: "production-token-missing",
      },
      {
        name: "restore token is not a Blob token",
        change: { RESTORE_BLOB_READ_WRITE_TOKEN: "RESTORESECRET" },
        check: "token-unparseable",
      },
      {
        name: "backup token has an empty store id",
        change: {
          BACKUP_BLOB_READ_WRITE_TOKEN: "vercel_blob_rw__BACKUPSECRET",
        },
        check: "token-unparseable",
      },
      {
        name: "production token is not a Blob token",
        change: { BLOB_READ_WRITE_TOKEN: "PRODSECRET" },
        check: "token-unparseable",
      },
      {
        name: "restore store equals the backup store (two tokens of one store)",
        change: {
          RESTORE_BLOB_READ_WRITE_TOKEN:
            "vercel_blob_rw_BackupStore1_OTHERSECRET",
        },
        check: "restore-store-is-backup-store",
      },
      {
        name: "restore store equals the production store",
        change: {
          RESTORE_BLOB_READ_WRITE_TOKEN:
            "vercel_blob_rw_ProdStore3_OTHERSECRET",
        },
        check: "restore-store-is-production-store",
      },
    ];

    it.each(rows)("refuses: $name", ({ change, check }) => {
      const gate = resolveRestoreGate({ ...valid(), ...change });
      expect(gate.mode).toBe("refuse");
      if (gate.mode !== "refuse") return;
      expect(gate.check).toBe(check);
      expect(gate.reason.length).toBeGreaterThan(10);
      for (const secret of SECRET_TEXT) {
        expect(gate.reason).not.toContain(secret);
      }
    });
  });

  it("checks the production endpoint before the write opt-in, so nothing can make it pass", () => {
    const gate = resolveRestoreGate({
      ...valid(),
      RESTORE_DATABASE_URL:
        "postgres://u:DRILLPASS@ep-orange-math-9.us-east-2.aws.neon.tech/neondb",
      RESTORE_ALLOW_WRITES: undefined,
    });
    expect(gate).toMatchObject({
      mode: "refuse",
      check: "production-endpoint",
    });
  });

  it("names the variable of an unparseable token, never its value", () => {
    const gate = resolveRestoreGate({
      ...valid(),
      RESTORE_BLOB_READ_WRITE_TOKEN: "RESTORESECRET",
    });
    expect(gate.mode).toBe("refuse");
    if (gate.mode !== "refuse") return;
    expect(gate.reason).toContain("RESTORE_BLOB_READ_WRITE_TOKEN");
    expect(gate.reason).not.toContain("RESTORESECRET");
  });
});
