// @vitest-environment node
import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { createFakeBackupStore } from "../fakes";
import type { BackupStore } from "../ports";

import { RestoreMismatch } from "./gate";
import { documentsOf, restoreDocuments } from "./documents";

const encode = (text: string) => new TextEncoder().encode(text);
const sha = (text: string) =>
  createHash("sha256").update(encode(text)).digest("hex");

function seeded(files: Record<string, { text: string; type?: string }>) {
  const backup = createFakeBackupStore();
  for (const [pathname, { text, type }] of Object.entries(files)) {
    backup.seed(`docs/${pathname}`, encode(text), type);
  }
  return backup;
}

async function bytesOf(store: BackupStore, key: string): Promise<string> {
  const found = await store.get(key);
  if (!found) return "<absent>";
  return new Response(found.stream).text();
}

describe("documentsOf", () => {
  it("reads the pathname and the hash of each DocumentoRespaldo row", () => {
    expect(
      documentsOf([
        { Pathname: "a.pdf", HuellaSha256: "abc" },
        { Pathname: "b.png", HuellaSha256: null },
        { Pathname: "c.pdf" },
      ]),
    ).toEqual([
      { pathname: "a.pdf", sha256: "abc" },
      { pathname: "b.png", sha256: null },
      { pathname: "c.pdf", sha256: null },
    ]);
  });

  it("fails closed on a row without a pathname, without quoting the row", () => {
    const message = /^DocumentoRespaldo row without a pathname$/;
    expect(() => documentsOf([{ Pathname: 7, Other: "SENTINEL" }])).toThrow(
      message,
    );
    expect(() => documentsOf([{ Other: "SENTINEL" }])).toThrow(message);
  });
});

describe("restoreDocuments", () => {
  it("copies each document under its own pathname with the backup content type and verifies the hash", async () => {
    const backup = seeded({
      "2026/a.pdf": { text: "alpha", type: "application/pdf" },
      "2026/b.png": { text: "bravo", type: "image/png" },
    });
    const restore = createFakeBackupStore();

    const counts = await restoreDocuments(
      [
        { pathname: "2026/a.pdf", sha256: sha("alpha") },
        { pathname: "2026/b.png", sha256: sha("bravo") },
      ],
      backup,
      restore,
    );

    expect(counts).toEqual({
      restored: 2,
      verified: 2,
      unverified: 0,
      missing: 0,
    });
    expect(restore.calls).toEqual([
      {
        op: "put",
        key: "2026/a.pdf",
        contentType: "application/pdf",
        bytes: 5,
      },
      { op: "get", key: "2026/a.pdf" },
      { op: "put", key: "2026/b.png", contentType: "image/png", bytes: 5 },
      { op: "get", key: "2026/b.png" },
    ]);
    expect(await bytesOf(restore, "2026/a.pdf")).toBe("alpha");
    expect(backup.calls).toEqual([
      { op: "get", key: "docs/2026/a.pdf" },
      { op: "get", key: "docs/2026/b.png" },
    ]);
  });

  it("fails naming only the pathname when the restored bytes hash differently", async () => {
    const backup = seeded({ "x/doc.pdf": { text: "original" } });
    const restore = createFakeBackupStore();
    const corrupting: BackupStore = {
      ...restore,
      put: (key, _body, contentType) =>
        restore.put(key, encode("corrupted"), contentType),
    };

    const failure = await restoreDocuments(
      [{ pathname: "x/doc.pdf", sha256: sha("original") }],
      backup,
      corrupting,
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RestoreMismatch);
    expect(failure).toMatchObject({ kind: "hash", subject: "x/doc.pdf" });
    const message = (failure as Error).message;
    expect(message).toContain("x/doc.pdf");
    expect(message).not.toContain(sha("original"));
    expect(message).not.toContain(sha("corrupted"));
  });

  it("fails when the restored object cannot be read back", async () => {
    const backup = seeded({ "x/doc.pdf": { text: "original" } });
    const restore = createFakeBackupStore();
    const vanishing: BackupStore = { ...restore, get: async () => null };

    await expect(
      restoreDocuments(
        [{ pathname: "x/doc.pdf", sha256: sha("original") }],
        backup,
        vanishing,
      ),
    ).rejects.toMatchObject({ kind: "hash", subject: "x/doc.pdf" });
  });

  it("restores a document with no recorded hash and counts it unverified, without reading it back", async () => {
    const backup = seeded({ "old/a.pdf": { text: "legacy" } });
    const restore = createFakeBackupStore();

    const counts = await restoreDocuments(
      [{ pathname: "old/a.pdf", sha256: null }],
      backup,
      restore,
    );

    expect(counts).toEqual({
      restored: 1,
      verified: 0,
      unverified: 1,
      missing: 0,
    });
    expect(restore.calls.map((c) => c.op)).toEqual(["put"]);
    expect(await bytesOf(restore, "old/a.pdf")).toBe("legacy");
  });

  it("counts a document with no backup object as missing, writes nothing for it and goes on", async () => {
    const backup = seeded({ "ok/b.pdf": { text: "bravo" } });
    const restore = createFakeBackupStore();

    const counts = await restoreDocuments(
      [
        { pathname: "gone/a.pdf", sha256: null },
        { pathname: "ok/b.pdf", sha256: sha("bravo") },
      ],
      backup,
      restore,
    );

    expect(counts).toEqual({
      restored: 1,
      verified: 1,
      unverified: 0,
      missing: 1,
    });
    expect(restore.keys()).toEqual(["ok/b.pdf"]);
  });

  it("reports the drill case: one copied document verified and two missing at the source", async () => {
    const backup = seeded({ "2026/new.pdf": { text: "copied" } });
    const restore = createFakeBackupStore();

    const counts = await restoreDocuments(
      [
        { pathname: "2026/old-1.pdf", sha256: null },
        { pathname: "2026/old-2.pdf", sha256: null },
        { pathname: "2026/new.pdf", sha256: sha("copied") },
      ],
      backup,
      restore,
    );

    expect(counts).toEqual({
      restored: 1,
      verified: 1,
      unverified: 0,
      missing: 2,
    });
  });

  it("returns zero counts for no documents and calls neither store", async () => {
    const backup = createFakeBackupStore();
    const restore = createFakeBackupStore();
    await expect(restoreDocuments([], backup, restore)).resolves.toEqual({
      restored: 0,
      verified: 0,
      unverified: 0,
      missing: 0,
    });
    expect(backup.calls).toEqual([]);
    expect(restore.calls).toEqual([]);
  });
});
