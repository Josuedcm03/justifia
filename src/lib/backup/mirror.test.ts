import { describe, expect, it } from "vitest";

import type { ExportedDocument } from "./export";
import { createFakeBackupStore, createFakeDocumentSource } from "./fakes";
import { MIRROR_CAP, MIRROR_DEADLINE_MS, mirrorDocuments } from "./mirror";
import type { BackupStore } from "./ports";

// BK-4 / RN-27: the document mirror, over fakes only.

const START = 1_000_000;
const PDF = "application/pdf";
const OCTET = "application/octet-stream";

const doc = (pathname: string, contentType = PDF): ExportedDocument => ({
  pathname,
  contentType,
});

const frozenClock = () => START;

function options(
  overrides: Partial<Parameters<typeof mirrorDocuments>[3]> = {},
) {
  return { dryRun: false, clock: frozenClock, start: START, ...overrides };
}

function numbered(count: number): ExportedDocument[] {
  return Array.from({ length: count }, (_, i) =>
    doc(`intake/${String(i).padStart(4, "0")}/a.pdf`),
  );
}

function sourceFor(documents: ExportedDocument[]) {
  return createFakeDocumentSource(
    Object.fromEntries(
      documents.map((d) => [d.pathname, `body of ${d.pathname}`]),
    ),
  );
}

const putKeys = (store: ReturnType<typeof createFakeBackupStore>) =>
  store.calls.flatMap((call) => (call.op === "put" ? [call.key] : []));

describe("mirrorDocuments: copy and delete", () => {
  it("copies the two missing pathnames under docs/<pathname> and deletes the orphan key", async () => {
    const documents = [
      doc("intake/1/a.pdf"),
      doc("intake/2/b.png", "image/png"),
    ];
    const backup = createFakeBackupStore();
    backup.seed("docs/intake/9/orphan.pdf", new Uint8Array([1]));

    const counts = await mirrorDocuments(
      documents,
      sourceFor(documents),
      backup,
      options(),
    );

    expect(counts).toEqual({
      copied: 2,
      deleted: 1,
      missing: 0,
      deferred: 0,
      failures: 0,
    });
    expect(backup.keys()).toEqual([
      "docs/intake/1/a.pdf",
      "docs/intake/2/b.png",
    ]);
    const stored = backup.calls.filter((c) => c.op === "put");
    expect(stored).toEqual([
      { op: "put", key: "docs/intake/1/a.pdf", contentType: PDF, bytes: 22 },
      {
        op: "put",
        key: "docs/intake/2/b.png",
        contentType: "image/png",
        bytes: 22,
      },
    ]);
  });

  it("does not copy a document the backup already holds, and does not read its source", async () => {
    const documents = [doc("intake/1/a.pdf"), doc("intake/2/b.pdf")];
    const source = sourceFor(documents);
    const backup = createFakeBackupStore();
    backup.seed("docs/intake/1/a.pdf", new Uint8Array([1]));

    const counts = await mirrorDocuments(documents, source, backup, options());

    expect(counts.copied).toBe(1);
    expect(counts.deleted).toBe(0);
    expect(source.calls).toEqual(["intake/2/b.pdf"]);
    expect(putKeys(backup)).toEqual(["docs/intake/2/b.pdf"]);
  });

  it("deletes before it copies (RN-27: a deletion is never held back by a copy)", async () => {
    const documents = [doc("intake/1/a.pdf")];
    const backup = createFakeBackupStore();
    backup.seed("docs/intake/9/orphan.pdf", new Uint8Array([1]));

    await mirrorDocuments(documents, sourceFor(documents), backup, options());

    const ops = backup.calls.map((c) => c.op);
    expect(ops.indexOf("delete")).toBeGreaterThanOrEqual(0);
    expect(ops.indexOf("delete")).toBeLessThan(ops.indexOf("put"));
  });

  it("looks only under docs/: a database copy is never listed as an orphan", async () => {
    const backup = createFakeBackupStore();
    backup.seed("db/2026-11-29.ndjson.gz", new Uint8Array([1]));

    const counts = await mirrorDocuments([], sourceFor([]), backup, options());

    expect(counts.deleted).toBe(0);
    expect(backup.keys()).toEqual(["db/2026-11-29.ndjson.gz"]);
    expect(backup.calls).toEqual([{ op: "list", prefix: "docs/" }]);
  });

  it("makes no delete call when there is no orphan", async () => {
    const documents = [doc("intake/1/a.pdf")];
    const backup = createFakeBackupStore();

    await mirrorDocuments(documents, sourceFor(documents), backup, options());

    expect(backup.calls.some((c) => c.op === "delete")).toBe(false);
  });

  it("counts a pathname listed twice once", async () => {
    const documents = [doc("intake/1/a.pdf"), doc("intake/1/a.pdf")];
    const backup = createFakeBackupStore();

    const counts = await mirrorDocuments(
      documents,
      sourceFor(documents),
      backup,
      options(),
    );

    expect(counts.copied).toBe(1);
    expect(putKeys(backup)).toEqual(["docs/intake/1/a.pdf"]);
  });

  it("copies in pathname order whatever the order of the database rows", async () => {
    const documents = [
      doc("intake/3/c.pdf"),
      doc("intake/1/a.pdf"),
      doc("intake/2/b.pdf"),
    ];
    const backup = createFakeBackupStore();

    await mirrorDocuments(documents, sourceFor(documents), backup, options());

    expect(putKeys(backup)).toEqual([
      "docs/intake/1/a.pdf",
      "docs/intake/2/b.pdf",
      "docs/intake/3/c.pdf",
    ]);
  });

  it("stores the type it was given, including the octet-stream of an undetected file", async () => {
    const documents = [doc("intake/1/a.pdf"), doc("intake/2/odd.bin", OCTET)];
    const backup = createFakeBackupStore();

    await mirrorDocuments(documents, sourceFor(documents), backup, options());

    const types = backup.calls.flatMap((c) =>
      c.op === "put" ? [c.contentType] : [],
    );
    expect(types).toEqual([PDF, OCTET]);
  });
});

describe("mirrorDocuments: the per-run cap", () => {
  it("copies 200 of 250 missing documents and defers the other 50", async () => {
    const documents = numbered(250);
    const backup = createFakeBackupStore();

    const counts = await mirrorDocuments(
      documents,
      sourceFor(documents),
      backup,
      options(),
    );

    expect(MIRROR_CAP).toBe(200);
    expect(counts).toEqual({
      copied: 200,
      deleted: 0,
      missing: 0,
      deferred: 50,
      failures: 0,
    });
    expect(putKeys(backup)).toEqual(
      documents.slice(0, 200).map((d) => `docs/${d.pathname}`),
    );
  });

  it("picks the remainder up in the next run", async () => {
    const documents = numbered(250);
    const backup = createFakeBackupStore();
    const source = sourceFor(documents);

    await mirrorDocuments(documents, source, backup, options());
    const second = await mirrorDocuments(documents, source, backup, options());

    expect(second).toEqual({
      copied: 50,
      deleted: 0,
      missing: 0,
      deferred: 0,
      failures: 0,
    });
    expect(backup.keys()).toHaveLength(250);
  });

  it("counts missing and failed sources against the cap", async () => {
    const documents = numbered(205);
    const objects = Object.fromEntries(
      documents.map((d, i) => [
        d.pathname,
        i === 0 ? new Error("down") : `body ${i}`,
      ]),
    );
    delete objects[documents[1].pathname];
    const backup = createFakeBackupStore();

    const counts = await mirrorDocuments(
      documents,
      createFakeDocumentSource(objects),
      backup,
      options(),
    );

    expect(counts).toEqual({
      copied: 198,
      deleted: 0,
      missing: 1,
      deferred: 5,
      failures: 1,
    });
  });
});

describe("mirrorDocuments: the deadline", () => {
  it("stops copying once the clock passes start plus 240 seconds and defers the rest", async () => {
    const documents = numbered(5);
    const backup = createFakeBackupStore();
    const readings = [START, START + 1000, START + MIRROR_DEADLINE_MS];
    let reads = 0;
    const clock = () => readings[Math.min(reads++, readings.length - 1)];

    const counts = await mirrorDocuments(
      documents,
      sourceFor(documents),
      backup,
      options({ clock }),
    );

    expect(MIRROR_DEADLINE_MS).toBe(240_000);
    expect(counts.copied).toBe(2);
    expect(counts.deferred).toBe(3);
    expect(putKeys(backup)).toEqual(
      documents.slice(0, 2).map((d) => `docs/${d.pathname}`),
    );
  });

  it("keeps copying one millisecond before the deadline", async () => {
    const documents = numbered(3);
    const backup = createFakeBackupStore();

    const counts = await mirrorDocuments(
      documents,
      sourceFor(documents),
      backup,
      options({ clock: () => START + MIRROR_DEADLINE_MS - 1 }),
    );

    expect(counts.copied).toBe(3);
    expect(counts.deferred).toBe(0);
  });
});

describe("mirrorDocuments: a document that cannot be copied", () => {
  it("counts a source that returns null as missing and still copies the others", async () => {
    const documents = [
      doc("intake/1/a.pdf"),
      doc("intake/2/gone.pdf"),
      doc("intake/3/c.pdf"),
    ];
    const source = createFakeDocumentSource({
      "intake/1/a.pdf": "a",
      "intake/3/c.pdf": "c",
    });
    const backup = createFakeBackupStore();

    const counts = await mirrorDocuments(documents, source, backup, options());

    expect(counts).toEqual({
      copied: 2,
      deleted: 0,
      missing: 1,
      deferred: 0,
      failures: 0,
    });
    expect(backup.keys()).toEqual([
      "docs/intake/1/a.pdf",
      "docs/intake/3/c.pdf",
    ]);
  });

  it("counts a source that throws as a failure and continues", async () => {
    const documents = [doc("intake/1/a.pdf"), doc("intake/2/b.pdf")];
    const source = createFakeDocumentSource({
      "intake/1/a.pdf": new Error("source down"),
      "intake/2/b.pdf": "b",
    });
    const backup = createFakeBackupStore();

    const counts = await mirrorDocuments(documents, source, backup, options());

    expect(counts).toMatchObject({ copied: 1, failures: 1, missing: 0 });
    expect(backup.keys()).toEqual(["docs/intake/2/b.pdf"]);
  });

  it("counts a put that throws as a failure and continues", async () => {
    const documents = [doc("intake/1/a.pdf"), doc("intake/2/b.pdf")];
    const inner = createFakeBackupStore();
    const backup: BackupStore = {
      ...inner,
      put: async (key, body, contentType) => {
        if (key === "docs/intake/1/a.pdf") throw new Error("put refused");
        await inner.put(key, body, contentType);
      },
    };

    const counts = await mirrorDocuments(
      documents,
      sourceFor(documents),
      backup,
      options(),
    );

    expect(counts).toMatchObject({ copied: 1, failures: 1 });
    expect(inner.keys()).toEqual(["docs/intake/2/b.pdf"]);
  });

  it("counts every orphan of a failed delete as a failure and still copies", async () => {
    const documents = [doc("intake/1/a.pdf")];
    const inner = createFakeBackupStore();
    inner.seed("docs/intake/8/o1.pdf", new Uint8Array([1]));
    inner.seed("docs/intake/9/o2.pdf", new Uint8Array([1]));
    const backup: BackupStore = {
      ...inner,
      delete: async () => {
        throw new Error("delete refused");
      },
    };

    const counts = await mirrorDocuments(
      documents,
      sourceFor(documents),
      backup,
      options(),
    );

    expect(counts).toEqual({
      copied: 1,
      deleted: 0,
      missing: 0,
      deferred: 0,
      failures: 2,
    });
  });
});

describe("mirrorDocuments: dry run", () => {
  it("reports the counts of a real run and writes nothing", async () => {
    const documents = [
      doc("intake/1/a.pdf"),
      doc("intake/2/gone.pdf"),
      doc("intake/3/c.pdf"),
    ];
    const source = createFakeDocumentSource({
      "intake/1/a.pdf": "a",
      "intake/3/c.pdf": "c",
    });
    const real = createFakeBackupStore();
    real.seed("docs/intake/9/orphan.pdf", new Uint8Array([1]));
    const dry = createFakeBackupStore();
    dry.seed("docs/intake/9/orphan.pdf", new Uint8Array([1]));

    const expected = await mirrorDocuments(documents, source, real, options());
    const counts = await mirrorDocuments(
      documents,
      createFakeDocumentSource({
        "intake/1/a.pdf": "a",
        "intake/3/c.pdf": "c",
      }),
      dry,
      options({ dryRun: true }),
    );

    expect(counts).toEqual(expected);
    expect(counts).toEqual({
      copied: 2,
      deleted: 1,
      missing: 1,
      deferred: 0,
      failures: 0,
    });
    expect(dry.calls.map((c) => c.op)).toEqual(["list"]);
    expect(dry.keys()).toEqual(["docs/intake/9/orphan.pdf"]);
  });

  it("cancels the source streams it opened, since nothing consumes them", async () => {
    const documents = [doc("intake/1/a.pdf"), doc("intake/2/b.pdf")];
    const source = sourceFor(documents);

    await mirrorDocuments(
      documents,
      source,
      createFakeBackupStore(),
      options({ dryRun: true }),
    );

    expect(source.cancelled).toEqual(["intake/1/a.pdf", "intake/2/b.pdf"]);
  });

  it("applies the same cap", async () => {
    const documents = numbered(250);

    const counts = await mirrorDocuments(
      documents,
      sourceFor(documents),
      createFakeBackupStore(),
      options({ dryRun: true }),
    );

    expect(counts).toMatchObject({ copied: 200, deferred: 50 });
  });
});
