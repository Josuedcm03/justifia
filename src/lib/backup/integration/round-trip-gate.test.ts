import { describe, expect, it } from "vitest";

import { resolveRestoreGate } from "../restore/gate";

import { resolveRoundTripGate } from "./round-trip-gate";

// Fictitious values with sentinel text, so a refusal can be proven never to
// quote a URL.
const SOURCE =
  "postgres://src_user:SRCPASS@ep-source-sentinel.us-east-2.aws.neon.tech/roundtrip_source";
const TARGET =
  "postgres://tgt_user:TGTPASS@ep-target-sentinel.us-east-2.aws.neon.tech/roundtrip_target";
const APPLICATION =
  "postgres://app_user:APPPASS@ep-app-sentinel.us-east-2.aws.neon.tech/appdb";

/** What `vitest.integration.setup.ts` leaves in the environment when the source gate says run. */
function valid(): Record<string, string | undefined> {
  return {
    INTEGRATION_GATE_MODE: "run",
    INTEGRATION_DATABASE_URL: SOURCE,
    INTEGRATION_ALLOW_WRITES: "1",
    INTEGRATION_FORBIDDEN_URL: APPLICATION,
    INTEGRATION_RESTORE_DATABASE_URL: TARGET,
  };
}

function refused(env: Record<string, string | undefined>) {
  const gate = resolveRoundTripGate(env);
  if (gate.mode !== "refuse") {
    throw new Error(`expected a refusal, got ${gate.mode}`);
  }
  return gate.reason;
}

describe("resolveRoundTripGate: when the suite does not run", () => {
  it("skips with an empty environment", () => {
    expect(resolveRoundTripGate({})).toEqual({ mode: "skip" });
  });

  it("skips when the source gate decided to skip, even with a target set", () => {
    expect(
      resolveRoundTripGate({
        ...valid(),
        INTEGRATION_GATE_MODE: "skip",
        INTEGRATION_DATABASE_URL: undefined,
      }),
    ).toEqual({ mode: "skip" });
  });

  it("skips when only the source is set, so the other integration suites keep running alone", () => {
    expect(
      resolveRoundTripGate({
        ...valid(),
        INTEGRATION_RESTORE_DATABASE_URL: undefined,
      }),
    ).toEqual({ mode: "skip" });
    expect(
      resolveRoundTripGate({
        ...valid(),
        INTEGRATION_RESTORE_DATABASE_URL: "",
      }),
    ).toEqual({ mode: "skip" });
  });

  it("passes the refusal of the source gate through, with its reason", () => {
    const gate = resolveRoundTripGate({
      ...valid(),
      INTEGRATION_GATE_MODE: "refuse",
      INTEGRATION_GATE_REASON: "The source looks like production.",
    });
    expect(gate).toEqual({
      mode: "refuse",
      reason: "The source looks like production.",
    });
  });

  it("refuses, not skips, when the source gate refused without a reason", () => {
    expect(refused({ ...valid(), INTEGRATION_GATE_MODE: "refuse" })).toMatch(
      /integration gate/i,
    );
  });
});

describe("resolveRoundTripGate: the target is refused", () => {
  const rows: {
    name: string;
    env: Record<string, string | undefined>;
    check: string;
  }[] = [
    {
      name: "the production Neon endpoint",
      env: {
        INTEGRATION_RESTORE_DATABASE_URL:
          "postgres://u:PRODPASS@ep-orange-math-123456.us-east-2.aws.neon.tech/neondb",
      },
      check: "production-endpoint",
    },
    {
      name: "the production endpoint through its pooler host",
      env: {
        INTEGRATION_RESTORE_DATABASE_URL:
          "postgres://u:PRODPASS@ep-orange-math-123456-pooler.us-east-2.aws.neon.tech/neondb",
      },
      check: "production-endpoint",
    },
    {
      name: "the application URL",
      env: { INTEGRATION_RESTORE_DATABASE_URL: APPLICATION },
      check: "same-as-database-url",
    },
    {
      name: "a database whose name looks like production",
      env: {
        INTEGRATION_RESTORE_DATABASE_URL:
          "postgres://u:p@ep-target-sentinel.us-east-2.aws.neon.tech/production_copy",
      },
      check: "production-looking-target",
    },
    {
      name: "a value that is not a URL",
      env: { INTEGRATION_RESTORE_DATABASE_URL: "not a url" },
      check: "target-url-invalid",
    },
    {
      name: "writes that were not allowed",
      env: { INTEGRATION_ALLOW_WRITES: undefined },
      check: "writes-not-allowed",
    },
  ];

  it.each(rows)("refuses $name naming the check", ({ env, check }) => {
    const reason = refused({ ...valid(), ...env });
    expect(reason).toContain(check);
  });

  it.each(rows)("never quotes a URL when it refuses $name", ({ env }) => {
    const reason = refused({ ...valid(), ...env });
    for (const text of [
      "PRODPASS",
      "APPPASS",
      "SRCPASS",
      "TGTPASS",
      "sentinel",
      "ep-orange-math",
    ]) {
      expect(reason).not.toContain(text);
    }
  });
});

describe("resolveRoundTripGate: the target must not be the source", () => {
  it("refuses the same URL, which would wipe the source", () => {
    const reason = refused({
      ...valid(),
      INTEGRATION_RESTORE_DATABASE_URL: SOURCE,
    });
    expect(reason).toContain("same-database");
    expect(reason).not.toContain("SRCPASS");
  });

  it("refuses the same database reached with other credentials or options", () => {
    expect(
      refused({
        ...valid(),
        INTEGRATION_RESTORE_DATABASE_URL:
          "postgres://other:OTHERPASS@ep-source-sentinel.us-east-2.aws.neon.tech/roundtrip_source?sslmode=require",
      }),
    ).toContain("same-database");
  });

  it("refuses the same database through its pooler host", () => {
    expect(
      refused({
        ...valid(),
        INTEGRATION_RESTORE_DATABASE_URL:
          "postgres://u:p@ep-source-sentinel-pooler.us-east-2.aws.neon.tech/roundtrip_source",
      }),
    ).toContain("same-database");
  });

  it("accepts another database on the same server", () => {
    const gate = resolveRoundTripGate({
      ...valid(),
      INTEGRATION_RESTORE_DATABASE_URL:
        "postgres://u:p@ep-source-sentinel.us-east-2.aws.neon.tech/roundtrip_target",
    });
    expect(gate.mode).toBe("run");
  });
});

describe("resolveRoundTripGate: a disposable pair runs", () => {
  it("returns both URLs and an environment the restore gate accepts", () => {
    const gate = resolveRoundTripGate(valid());
    if (gate.mode !== "run") throw new Error(`expected run, got ${gate.mode}`);

    expect(gate.sourceUrl).toBe(SOURCE);
    expect(gate.targetUrl).toBe(TARGET);
    expect(gate.restoreEnv.RESTORE_DATABASE_URL).toBe(TARGET);
    expect(gate.restoreEnv.RESTORE_ALLOW_WRITES).toBe("1");
    expect(gate.restoreEnv.DATABASE_URL).toBe(APPLICATION);

    const restore = resolveRestoreGate(gate.restoreEnv);
    expect(restore.mode).toBe("run");
  });

  it("gives the three stores three different ids and never reads a real token", () => {
    const gate = resolveRoundTripGate({
      ...valid(),
      BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_REALPROD_REALSECRET",
      BACKUP_BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_REALBACKUP_REALSECRET",
      RESTORE_BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_REALRESTORE_REALSECRET",
    });
    if (gate.mode !== "run") throw new Error(`expected run, got ${gate.mode}`);

    const tokens = [
      gate.restoreEnv.BACKUP_BLOB_READ_WRITE_TOKEN,
      gate.restoreEnv.RESTORE_BLOB_READ_WRITE_TOKEN,
      gate.restoreEnv.BLOB_READ_WRITE_TOKEN,
    ];
    expect(new Set(tokens).size).toBe(3);
    for (const token of tokens) expect(token).not.toContain("REAL");
  });
});
