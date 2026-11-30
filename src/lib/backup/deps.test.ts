// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const PRODUCTION_TOKEN = "vercel_blob_rw_production_fake0secret";
const BACKUP_TOKEN = "vercel_blob_rw_backupstore_fake0secret";

const { envMock, runnerMock, createRunnerMock, backupStore, sourceStore } =
  vi.hoisted(() => ({
    envMock: {
      BACKUP_BLOB_READ_WRITE_TOKEN: undefined as string | undefined,
      BLOB_READ_WRITE_TOKEN: undefined as string | undefined,
    },
    runnerMock: vi.fn(),
    createRunnerMock: vi.fn(),
    backupStore: { id: "backup-store" },
    sourceStore: { id: "source-store" },
  }));

const { createBackupStoreMock, createSourceStoreMock } = vi.hoisted(() => ({
  createBackupStoreMock: vi.fn(),
  createSourceStoreMock: vi.fn(),
}));

vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/db", () => ({ db: { id: "db" } }));
vi.mock("@/lib/backup/adapters/pg-snapshot-reader", () => ({
  createPgSnapshotRunner: createRunnerMock,
}));
vi.mock("@/lib/backup/adapters/blob-backup-store", () => ({
  createBackupBlobStore: createBackupStoreMock,
}));
vi.mock("@/lib/intake/adapters/vercel-blob-store", () => ({
  createVercelBlobStore: createSourceStoreMock,
}));

import { getBackupDeps } from "@/lib/backup/deps";

beforeEach(() => {
  envMock.BACKUP_BLOB_READ_WRITE_TOKEN = undefined;
  envMock.BLOB_READ_WRITE_TOKEN = PRODUCTION_TOKEN;
  runnerMock.mockReset();
  createRunnerMock.mockReset().mockReturnValue(runnerMock);
  createBackupStoreMock.mockReset().mockReturnValue(backupStore);
  createSourceStoreMock.mockReset().mockReturnValue(sourceStore);
});

describe("getBackupDeps: BK-6 missing backup token", () => {
  it("reports not configured and builds no reader and no store", () => {
    const wiring = getBackupDeps();

    expect(wiring).toEqual({ configured: false });
    expect(createRunnerMock).not.toHaveBeenCalled();
    expect(createBackupStoreMock).not.toHaveBeenCalled();
    expect(createSourceStoreMock).not.toHaveBeenCalled();
  });

  it("reports not configured when the backup token is the production token", () => {
    envMock.BACKUP_BLOB_READ_WRITE_TOKEN = PRODUCTION_TOKEN;

    expect(getBackupDeps()).toEqual({ configured: false });
    expect(createBackupStoreMock).not.toHaveBeenCalled();
    expect(createSourceStoreMock).not.toHaveBeenCalled();
  });
});

describe("getBackupDeps: the wiring", () => {
  beforeEach(() => {
    envMock.BACKUP_BLOB_READ_WRITE_TOKEN = BACKUP_TOKEN;
  });

  it("wires the snapshot runner, the backup store and the production source store", () => {
    const wiring = getBackupDeps();

    expect(wiring.configured).toBe(true);
    if (!wiring.configured) return;
    expect(wiring.deps.withSnapshot).toBe(runnerMock);
    expect(wiring.deps.backup).toBe(backupStore);
    expect(wiring.deps.source).toBe(sourceStore);
    expect(createRunnerMock).toHaveBeenCalledWith({ id: "db" });
  });

  it("gives the backup store only the backup token, never the production one", () => {
    getBackupDeps();

    expect(createBackupStoreMock).toHaveBeenCalledTimes(1);
    expect(createBackupStoreMock).toHaveBeenCalledWith(BACKUP_TOKEN);
    expect(createBackupStoreMock).not.toHaveBeenCalledWith(PRODUCTION_TOKEN);
  });

  it("wires the backup against a production token that is unset by leaving the source to fail loud", () => {
    envMock.BLOB_READ_WRITE_TOKEN = undefined;
    createSourceStoreMock.mockImplementation(() => {
      throw new Error("BLOB_READ_WRITE_TOKEN is not configured.");
    });

    expect(() => getBackupDeps()).toThrow(/BLOB_READ_WRITE_TOKEN/);
  });
});
