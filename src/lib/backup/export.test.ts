import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

import { afterEach, describe, expect, it, vi } from "vitest";

import { exportSnapshot } from "./export";
import { createFakeSnapshotReader } from "./fakes";
import { parseSnapshot } from "./format";
import type { BackupTable } from "./ports";
import { BACKUP_REGISTRY } from "./registry";

const NOW = new Date("2026-11-29T12:00:02.000Z");
const SNAPSHOT_AT = "2026-11-29T12:00:01.500Z";

const PADRE: BackupTable = { name: "Padre", orderBy: ["Id"], identity: "Id" };
const HIJO: BackupTable = { name: "Hijo", orderBy: ["Id"], identity: "Id" };
const VACIA: BackupTable = { name: "Vacia", orderBy: ["Id"], identity: null };
const DOCUMENTO: BackupTable = {
  name: "DocumentoRespaldo",
  orderBy: ["Id"],
  identity: "Id",
};

function rows(count: number, make: (id: number) => string): string[] {
  return Array.from({ length: count }, (_, i) => make(i + 1));
}

function readerFor(tables: Record<string, string[]>) {
  return createFakeSnapshotReader({
    snapshotAt: SNAPSHOT_AT,
    migrations: { count: 4, last: "1764000000000" },
    tables,
  });
}

function textOf(body: Buffer): string {
  return gunzipSync(body).toString("utf8");
}

afterEach(() => vi.restoreAllMocks());

describe("exportSnapshot (BK-2 Object layout)", () => {
  it("writes the header first, the rows in registry order and the footer last", async () => {
    const reader = readerFor({
      Padre: ['{"Id":1,"N":"a"}', '{"Id":2,"N":"b"}'],
      Hijo: ['{"Id":9,"PadreId":1}'],
    });

    const result = await exportSnapshot(reader, [PADRE, HIJO], NOW);
    const lines = textOf(result.body).trimEnd().split("\n");

    expect(lines).toHaveLength(5);
    expect(JSON.parse(lines[0])).toMatchObject({
      kind: "header",
      format: 1,
      snapshotAt: SNAPSHOT_AT,
      migrations: { count: 4, last: "1764000000000" },
      tables: ["Padre", "Hijo"],
    });
    expect(lines.slice(1, 4).map((l) => JSON.parse(l).t)).toEqual([
      "Padre",
      "Padre",
      "Hijo",
    ]);
    expect(JSON.parse(lines[4]).kind).toBe("footer");
    expect(result.key).toBe("db/2026-11-29.ndjson.gz");
    expect(result.snapshotAt).toBe(SNAPSHOT_AT);
  });

  it("reads the instant and the migration level exactly once", async () => {
    const reader = readerFor({ Padre: ['{"Id":1}'], Hijo: [] });

    await exportSnapshot(reader, [PADRE, HIJO], NOW);

    expect(reader.calls.snapshotAt).toBe(1);
    expect(reader.calls.migrationLevel).toBe(1);
  });

  it("pages a 2500-row table in three pages of 1000", async () => {
    const reader = readerFor({
      Padre: rows(2500, (id) => `{"Id":${id}}`),
    });

    const result = await exportSnapshot(reader, [PADRE], NOW);

    expect(reader.calls.pages).toEqual([
      { table: "Padre", limit: 1000, offset: 0 },
      { table: "Padre", limit: 1000, offset: 1000 },
      { table: "Padre", limit: 1000, offset: 2000 },
    ]);
    expect(result.counts).toEqual({ Padre: 2500 });
  });

  it("asks once more after a full page and stops at the empty one", async () => {
    const reader = readerFor({ Padre: rows(1000, (id) => `{"Id":${id}}`) });

    const result = await exportSnapshot(reader, [PADRE], NOW);

    expect(reader.calls.pages.map((p) => p.offset)).toEqual([0, 1000]);
    expect(result.counts).toEqual({ Padre: 1000 });
  });

  it("writes no row line and a zero count for an empty table", async () => {
    const reader = readerFor({ Padre: ['{"Id":1}'], Vacia: [] });

    const result = await exportSnapshot(reader, [PADRE, VACIA], NOW);
    const lines = textOf(result.body).trimEnd().split("\n");

    expect(lines.filter((l) => l.includes('"t":"Vacia"'))).toHaveLength(0);
    expect(result.counts).toEqual({ Padre: 1, Vacia: 0 });
    expect(reader.calls.pages.filter((p) => p.table === "Vacia")).toEqual([
      { table: "Vacia", limit: 1000, offset: 0 },
    ]);
  });

  it("keeps every parent table before its children across the real registry", async () => {
    const tables = Object.fromEntries(
      BACKUP_REGISTRY.map((t, i) => [
        t.name,
        [
          t.name === "DocumentoRespaldo"
            ? `{"Id":${i + 1},"Pathname":"solicitudes/1/a.pdf","TipoDetectado":"pdf"}`
            : `{"Id":${i + 1}}`,
        ],
      ]),
    );

    const result = await exportSnapshot(
      readerFor(tables),
      BACKUP_REGISTRY,
      NOW,
    );
    const order = textOf(result.body)
      .trimEnd()
      .split("\n")
      .slice(1, -1)
      .map((l) => JSON.parse(l).t);

    expect(order).toEqual(BACKUP_REGISTRY.map((t) => t.name));
    expect(order.indexOf("Facultad")).toBeLessThan(order.indexOf("Carrera"));
    expect(order.indexOf("Solicitud")).toBeLessThan(
      order.indexOf("DocumentoRespaldo"),
    );
  });

  it("makes the footer counts equal the rows written", async () => {
    const reader = readerFor({
      Padre: rows(3, (id) => `{"Id":${id}}`),
      Hijo: rows(7, (id) => `{"Id":${id}}`),
    });

    const result = await exportSnapshot(reader, [PADRE, HIJO], NOW);
    const lines = textOf(result.body).trimEnd().split("\n");
    const footer = JSON.parse(lines[lines.length - 1]);

    expect(footer.counts).toEqual({ Padre: 3, Hijo: 7 });
    expect(result.counts).toEqual({ Padre: 3, Hijo: 7 });
    expect(lines.length - 2).toBe(10);
  });
});

describe("exportSnapshot (BK-2 Footer checksum)", () => {
  it("makes the footer digest the hash of the body before the footer", async () => {
    const reader = readerFor({
      Padre: ['{"Id":1,"N":"ñandú"}'],
      Hijo: ['{"Id":2}'],
    });

    const result = await exportSnapshot(reader, [PADRE, HIJO], NOW);
    const text = textOf(result.body);
    const footerStart = text.lastIndexOf('{"kind":"footer"');
    const footer = JSON.parse(text.slice(footerStart));

    expect(footerStart).toBeGreaterThan(0);
    expect(footer.sha256).toBe(
      createHash("sha256")
        .update(Buffer.from(text.slice(0, footerStart), "utf8"))
        .digest("hex"),
    );
  });

  it("round-trips through parseSnapshot", async () => {
    const reader = readerFor({
      Padre: ['{"Id":1,"N":"a"}', '{"Id":2,"N":"b\\nc"}'],
      Hijo: ['{"Id":9,"PadreId":2}'],
    });

    const result = await exportSnapshot(reader, [PADRE, HIJO], NOW);
    const parsed = parseSnapshot(textOf(result.body));

    expect(parsed.header.snapshotAt).toBe(SNAPSHOT_AT);
    expect(parsed.rows.get("Padre")).toEqual([
      { Id: 1, N: "a" },
      { Id: 2, N: "b\nc" },
    ]);
    expect(parsed.rows.get("Hijo")).toEqual([{ Id: 9, PadreId: 2 }]);
    expect(parsed.footer.counts).toEqual(result.counts);
  });

  it("returns the compressed size as bytes and a gzip body", async () => {
    const reader = readerFor({ Padre: rows(50, (id) => `{"Id":${id}}`) });

    const result = await exportSnapshot(reader, [PADRE], NOW);

    expect(result.bytes).toBe(result.body.length);
    expect(result.body[0]).toBe(0x1f);
    expect(result.body[1]).toBe(0x8b);
  });
});

describe("exportSnapshot document list (BK-4 input)", () => {
  it("returns the pathname and content type of every exported document", async () => {
    const reader = readerFor({
      DocumentoRespaldo: [
        '{"Id":1,"Pathname":"solicitudes/1/a.pdf","TipoDetectado":"pdf"}',
        '{"Id":2,"Pathname":"solicitudes/1/b.png","TipoDetectado":"png"}',
        '{"Id":3,"Pathname":"solicitudes/2/c.jpg","TipoDetectado":"jpeg"}',
      ],
    });

    const result = await exportSnapshot(reader, [DOCUMENTO], NOW);

    expect(result.documents).toEqual([
      { pathname: "solicitudes/1/a.pdf", contentType: "application/pdf" },
      { pathname: "solicitudes/1/b.png", contentType: "image/png" },
      { pathname: "solicitudes/2/c.jpg", contentType: "image/jpeg" },
    ]);
  });

  it("uses octet-stream for a NULL detected type", async () => {
    const reader = readerFor({
      DocumentoRespaldo: [
        '{"Id":1,"Pathname":"solicitudes/3/p.bin","TipoDetectado":null}',
      ],
    });

    const result = await exportSnapshot(reader, [DOCUMENTO], NOW);

    expect(result.documents).toEqual([
      {
        pathname: "solicitudes/3/p.bin",
        contentType: "application/octet-stream",
      },
    ]);
  });

  it("fails closed on a document row without a pathname", async () => {
    const reader = readerFor({ DocumentoRespaldo: ['{"Id":1}'] });

    await expect(exportSnapshot(reader, [DOCUMENTO], NOW)).rejects.toThrow(
      /DocumentoRespaldo/,
    );
  });

  it("returns an empty list when the registry has no document table rows", async () => {
    const result = await exportSnapshot(
      readerFor({ Padre: ['{"Id":1}'] }),
      [PADRE],
      NOW,
    );

    expect(result.documents).toEqual([]);
    expect(result.counts).toEqual({ Padre: 1 });
  });
});

describe("exportSnapshot never leaks row content", () => {
  it("rejects with an error that names the table and carries no row text", async () => {
    const reader = readerFor({ Padre: ['{"Id":1,"N":"SENTINEL-ROW-TEXT"}'] });
    const failing = {
      ...reader,
      page: async (table: BackupTable, limit: number, offset: number) => {
        if (table.name === "Hijo") {
          throw new Error('invalid value {"N":"SENTINEL-ROW-TEXT"}');
        }
        return reader.page(table, limit, offset);
      },
    };
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    const outcome = await exportSnapshot(failing, [PADRE, HIJO], NOW).then(
      () => null,
      (e: unknown) => e as Error,
    );

    expect(outcome).toBeInstanceOf(Error);
    expect(outcome?.message).toContain("Hijo");
    expect(outcome?.message).not.toContain("SENTINEL-ROW-TEXT");
    expect(JSON.stringify(outcome)).not.toContain("SENTINEL-ROW-TEXT");
    for (const spy of [log, warn, error]) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain("SENTINEL-ROW-TEXT");
    }
  });

  it("writes nothing to the console on success", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const reader = readerFor({ Padre: ['{"Id":1,"N":"SENTINEL-ROW-TEXT"}'] });

    await exportSnapshot(reader, [PADRE], NOW);

    expect(log).not.toHaveBeenCalled();
  });
});
