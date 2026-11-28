// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IDENTITIES } from "@/test/access/matrix-table";

vi.mock("server-only", () => ({}));

const { runBackupMock, getBackupDepsMock, envMock, depsMock } = vi.hoisted(
  () => ({
    runBackupMock: vi.fn(),
    getBackupDepsMock: vi.fn(),
    envMock: { CRON_SECRET: undefined as string | undefined },
    depsMock: { backup: { id: "backup" }, source: { id: "source" } },
  }),
);

vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/lib/backup/deps", () => ({ getBackupDeps: getBackupDepsMock }));
vi.mock("@/lib/backup/run", () => ({ runBackup: runBackupMock }));

import * as routeModule from "@/app/api/cron/backup/route";

const SECRET = "s3cret-value-of-16+chars";
const COUNTS = {
  dryRun: false,
  tables: 20,
  rows: 1234,
  bytes: 56789,
  rotated: 1,
  documents: { copied: 3, deleted: 1, missing: 0, deferred: 0, failures: 0 },
};

function call(authorization?: string, query = ""): Promise<Response> {
  return routeModule.GET(
    new Request(`http://localhost/api/cron/backup${query}`, {
      headers: authorization === undefined ? {} : { authorization },
    }),
  );
}

let info: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  runBackupMock.mockReset().mockResolvedValue(COUNTS);
  getBackupDepsMock
    .mockReset()
    .mockReturnValue({ configured: true, deps: depsMock });
  envMock.CRON_SECRET = SECRET;
  info = vi.spyOn(console, "info").mockImplementation(() => undefined);
  error = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  info.mockRestore();
  error.mockRestore();
});

describe("GET /api/cron/backup: scheduler credential (BK-1)", () => {
  it.each([
    ["no header", undefined],
    ["an empty header", ""],
    ["a wrong secret", `Bearer ${SECRET}x`],
    ["a shorter secret", "Bearer s3cret"],
    ["the secret without the scheme", SECRET],
    ["another scheme", `Basic ${SECRET}`],
    ["a lowercase scheme", `bearer ${SECRET}`],
  ])("rejects %s and reads nothing", async (_label, header) => {
    const response = await call(header);

    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "unauthorized" });
    expect(getBackupDepsMock).not.toHaveBeenCalled();
    expect(runBackupMock).not.toHaveBeenCalled();
    expect(info).not.toHaveBeenCalled();
  });

  it.each(IDENTITIES)(
    "answers 401 to the %s identity, which carries no scheduler bearer",
    async () => {
      const response = await call();

      expect(response.status).toBe(401);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
      expect(getBackupDepsMock).not.toHaveBeenCalled();
      expect(runBackupMock).not.toHaveBeenCalled();
    },
  );

  it("fails closed when the secret is not configured", async () => {
    envMock.CRON_SECRET = undefined;

    const response = await call("Bearer undefined");

    expect(response.status).toBe(401);
    expect(getBackupDepsMock).not.toHaveBeenCalled();
    expect(runBackupMock).not.toHaveBeenCalled();
  });

  it("does not run a dry run for a caller without the bearer", async () => {
    const response = await call(undefined, "?dry=1");

    expect(response.status).toBe(401);
    expect(runBackupMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/cron/backup: the module", () => {
  const source = readFileSync(resolve(__dirname, "route.ts"), "utf8").replace(
    /\r\n/g,
    "\n",
  );

  it("only answers GET", () => {
    expect(
      Object.keys(routeModule).filter((name) => name !== "maxDuration"),
    ).toEqual(["GET"]);
  });

  it("declares the literal ceiling that Next reads statically", () => {
    expect(routeModule.maxDuration).toBe(300);
    expect(source).toMatch(/^export const maxDuration = 300;$/m);
  });
});

describe("GET /api/cron/backup: the run (BK-1)", () => {
  it("runs once with the clock, the wired deps and a real (not dry) run", async () => {
    const before = Date.now();
    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual(COUNTS);
    expect(runBackupMock).toHaveBeenCalledTimes(1);
    const [now, deps, options] = runBackupMock.mock.calls[0];
    expect(now.getTime()).toBeGreaterThanOrEqual(before);
    expect(deps).toBe(depsMock);
    expect(options).toEqual({ dryRun: false });
  });

  it("forwards ?dry=1 as a dry run", async () => {
    runBackupMock.mockResolvedValue({ ...COUNTS, dryRun: true });

    const response = await call(`Bearer ${SECRET}`, "?dry=1");

    expect(response.status).toBe(200);
    expect(runBackupMock.mock.calls[0][2]).toEqual({ dryRun: true });
    expect(await response.json()).toMatchObject({ dryRun: true });
  });

  it.each(["?dry=0", "?dry=", "?other=1"])(
    "treats %s as a real run: only dry=1 asks for a dry run",
    async (query) => {
      await call(`Bearer ${SECRET}`, query);

      expect(runBackupMock.mock.calls[0][2]).toEqual({ dryRun: false });
    },
  );

  it("returns counts only, with no ids, names, pathnames or text", async () => {
    const response = await call(`Bearer ${SECRET}`);
    const body = await response.json();

    expect(Object.keys(body).sort()).toEqual([
      "bytes",
      "documents",
      "dryRun",
      "rotated",
      "rows",
      "tables",
    ]);
    expect(Object.keys(body.documents).sort()).toEqual([
      "copied",
      "deferred",
      "deleted",
      "failures",
      "missing",
    ]);
  });

  it("logs one structured line with counts only", async () => {
    await call(`Bearer ${SECRET}`);

    expect(info).toHaveBeenCalledTimes(1);
    expect(JSON.parse(info.mock.calls[0][0] as string)).toEqual({
      event: "backup.run",
      ...COUNTS,
    });
    expect(String(info.mock.calls[0][0])).not.toContain(SECRET);
  });

  it("reports failed documents in the counts without failing the call", async () => {
    runBackupMock.mockResolvedValue({
      ...COUNTS,
      documents: { ...COUNTS.documents, failures: 2 },
    });

    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(200);
    expect((await response.json()).documents.failures).toBe(2);
  });
});

describe("GET /api/cron/backup: failures are generic (BK-1, BK-6)", () => {
  it("answers 500 not_configured and touches nothing while the backup token is unset", async () => {
    getBackupDepsMock.mockReturnValue({ configured: false });

    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(500);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "not_configured" });
    expect(runBackupMock).not.toHaveBeenCalled();
    expect(info).not.toHaveBeenCalled();
  });

  it("answers not_configured to a dry run too", async () => {
    getBackupDepsMock.mockReturnValue({ configured: false });

    const response = await call(`Bearer ${SECRET}`, "?dry=1");

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "not_configured" });
    expect(runBackupMock).not.toHaveBeenCalled();
  });

  it("answers a generic 500 with no error text when the run throws", async () => {
    runBackupMock.mockRejectedValue(
      new Error("export failed: postgres://user:pass@host/db SECRET-ROW"),
    );

    const response = await call(`Bearer ${SECRET}`);
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(JSON.parse(text)).toEqual({ error: "backup_failed" });
    expect(text).not.toContain("postgres://");
    expect(text).not.toContain("SECRET-ROW");
    expect(info).not.toHaveBeenCalled();
  });

  it("logs the failure as an event with no text of the error", async () => {
    runBackupMock.mockRejectedValue(new Error("postgres://user:pass@host/db"));

    await call(`Bearer ${SECRET}`);

    expect(error).toHaveBeenCalledTimes(1);
    expect(JSON.parse(error.mock.calls[0][0] as string)).toEqual({
      event: "backup.failed",
    });
  });

  it("answers the same generic 500 when the wiring itself throws", async () => {
    getBackupDepsMock.mockImplementation(() => {
      throw new Error("BLOB_READ_WRITE_TOKEN is not configured.");
    });

    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "backup_failed" });
    expect(runBackupMock).not.toHaveBeenCalled();
  });
});
