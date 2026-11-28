import { describe, expect, it } from "vitest";

import {
  createFakeBackupStore,
  createFakeDocumentSource,
  createFakeSnapshotReader,
} from "./fakes";

async function drain(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

describe("createFakeSnapshotReader", () => {
  const reader = createFakeSnapshotReader({
    snapshotAt: "2026-11-29T12:00:00.000Z",
    migrations: { count: 3, last: "99" },
    tables: {
      Pedido: ['{"Id":10}', '{"Id":2}', '{"Id":7}'],
      Clave: ['{"A":2,"B":"z"}', '{"A":1,"B":"b"}', '{"A":1,"B":"a"}'],
    },
  });
  const pedido = { name: "Pedido", orderBy: ["Id"], identity: "Id" };
  const clave = { name: "Clave", orderBy: ["A", "B"], identity: null };

  it("pages a table by its ORDER BY key, not by insertion order", async () => {
    expect(await reader.page(pedido, 2, 0)).toEqual(['{"Id":2}', '{"Id":7}']);
    expect(await reader.page(pedido, 2, 2)).toEqual(['{"Id":10}']);
    expect(await reader.page(pedido, 2, 4)).toEqual([]);
  });

  it("orders by every key column in turn", async () => {
    expect(await reader.page(clave, 10, 0)).toEqual([
      '{"A":1,"B":"a"}',
      '{"A":1,"B":"b"}',
      '{"A":2,"B":"z"}',
    ]);
  });

  it("returns no rows for a table it was not given", async () => {
    expect(
      await reader.page(
        { name: "Otra", orderBy: ["Id"], identity: null },
        5,
        0,
      ),
    ).toEqual([]);
  });

  it("answers the instant and the level and counts every call", async () => {
    expect(await reader.snapshotAt()).toBe("2026-11-29T12:00:00.000Z");
    expect(await reader.migrationLevel()).toEqual({ count: 3, last: "99" });
    expect(reader.calls.snapshotAt).toBe(1);
    expect(reader.calls.migrationLevel).toBe(1);
    expect(reader.calls.pages.slice(0, 2)).toEqual([
      { table: "Pedido", limit: 2, offset: 0 },
      { table: "Pedido", limit: 2, offset: 2 },
    ]);
  });
});

describe("createFakeBackupStore", () => {
  it("stores bytes and streams them back with the content type", async () => {
    const store = createFakeBackupStore();

    await store.put("db/a.gz", new Uint8Array([104, 105]), "application/gzip");

    const found = await store.get("db/a.gz");
    expect(found?.contentType).toBe("application/gzip");
    expect(await drain(found!.stream)).toBe("hi");
    expect(await store.get("db/missing.gz")).toBeNull();
  });

  it("collects a streamed body before storing it", async () => {
    const store = createFakeBackupStore();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("ab"));
        controller.enqueue(new TextEncoder().encode("cd"));
        controller.close();
      },
    });

    await store.put("docs/x", body, "text/plain");

    expect(Buffer.from(store.bytesOf("docs/x")!).toString("utf8")).toBe("abcd");
  });

  it("lists by prefix in key order and deletes keys", async () => {
    const store = createFakeBackupStore();
    store.seed("db/2026-11-02.ndjson.gz", new Uint8Array([1]));
    store.seed("db/2026-11-01.ndjson.gz", new Uint8Array([1]));
    store.seed("docs/a.pdf", new Uint8Array([1]));

    expect(await store.list("db/")).toEqual([
      "db/2026-11-01.ndjson.gz",
      "db/2026-11-02.ndjson.gz",
    ]);

    await store.delete(["db/2026-11-01.ndjson.gz"]);

    expect(store.keys()).toEqual(["db/2026-11-02.ndjson.gz", "docs/a.pdf"]);
  });

  it("records every call with its arguments", async () => {
    const store = createFakeBackupStore();

    await store.put("k", new Uint8Array([9]), "text/plain");
    await store.get("k");
    await store.list("k");
    await store.delete(["k"]);

    expect(store.calls).toEqual([
      { op: "put", key: "k", contentType: "text/plain", bytes: 1 },
      { op: "get", key: "k" },
      { op: "list", prefix: "k" },
      { op: "delete", keys: ["k"] },
    ]);
  });
});

describe("createFakeDocumentSource", () => {
  it("streams a stored text and records the read", async () => {
    const source = createFakeDocumentSource({ "intake/1/a.pdf": "hello" });

    const stream = await source.stream("intake/1/a.pdf");

    expect(await drain(stream!)).toBe("hello");
    expect(source.calls).toEqual(["intake/1/a.pdf"]);
  });

  it("returns null for a pathname it does not hold, and still records the read", async () => {
    const source = createFakeDocumentSource({ "intake/1/a.pdf": "hello" });

    expect(await source.stream("intake/1/missing.pdf")).toBeNull();
    expect(source.calls).toEqual(["intake/1/missing.pdf"]);
  });

  it("throws the error it was given for a pathname", async () => {
    const source = createFakeDocumentSource({
      "intake/1/a.pdf": new Error("store down"),
    });

    await expect(source.stream("intake/1/a.pdf")).rejects.toThrow("store down");
  });

  it("records the pathnames whose stream was cancelled unread", async () => {
    const source = createFakeDocumentSource({ a: "x", b: "y" });

    await (await source.stream("a"))!.cancel();
    await drain((await source.stream("b"))!);

    expect(source.cancelled).toEqual(["a"]);
  });
});
