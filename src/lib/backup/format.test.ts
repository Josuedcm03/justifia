import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  SNAPSHOT_FORMAT,
  SnapshotFormatError,
  bodyHash,
  createBodyHasher,
  encodeFooter,
  encodeHeader,
  encodeRow,
  parseSnapshot,
  snapshotKey,
} from "./format";

const HEADER = {
  snapshotAt: "2026-11-29T12:00:03.250Z",
  migrations: { count: 17, last: "1764000000000" },
  tables: ["Padre", "Hijo"],
};

const ROW_A = '{"Id":1,"Nombre":"Ana"}';
const ROW_B = '{"Id":2,"Nombre":"Luis \\"el\\" Sol"}';
const ROW_C = '{"Id":10,"PadreId":1,"Nota":"linea\\nsiguiente"}';

/** A valid snapshot text: header, rows, footer with the right checksum. */
function buildSnapshot(
  overrides: {
    header?: string;
    rows?: string[];
    footer?: (digest: string) => string;
  } = {},
): string {
  const header = overrides.header ?? encodeHeader(HEADER);
  const rows = overrides.rows ?? [
    encodeRow("Padre", ROW_A),
    encodeRow("Padre", ROW_B),
    encodeRow("Hijo", ROW_C),
  ];
  const body = [header, ...rows];
  const digest = bodyHash(body);
  const footer = (
    overrides.footer ?? ((d: string) => encodeFooter({ Padre: 2, Hijo: 1 }, d))
  )(digest);
  return [...body, footer].map((l) => `${l}\n`).join("");
}

describe("snapshot line shapes (BK-2 Object layout)", () => {
  it("encodes the header with the format version, instant, level and tables", () => {
    const line = encodeHeader(HEADER);

    expect(line).toBe(
      '{"kind":"header","format":1,"snapshotAt":"2026-11-29T12:00:03.250Z",' +
        '"migrations":{"count":17,"last":"1764000000000"},"tables":["Padre","Hijo"]}',
    );
    expect(SNAPSHOT_FORMAT).toBe(1);
  });

  it("keeps a null last migration in the header", () => {
    const line = encodeHeader({
      ...HEADER,
      migrations: { count: 0, last: null },
    });

    expect(JSON.parse(line).migrations).toEqual({ count: 0, last: null });
  });

  it("wraps the row text as is, without parsing it", () => {
    expect(encodeRow("Padre", ROW_A)).toBe(
      '{"t":"Padre","r":{"Id":1,"Nombre":"Ana"}}',
    );
    expect(encodeRow("Hijo", ROW_C)).toBe(
      '{"t":"Hijo","r":{"Id":10,"PadreId":1,"Nota":"linea\\nsiguiente"}}',
    );
  });

  it("encodes the footer with the counts and the digest", () => {
    expect(encodeFooter({ Padre: 2, Hijo: 0 }, "ab".repeat(32))).toBe(
      `{"kind":"footer","counts":{"Padre":2,"Hijo":0},"sha256":"${"ab".repeat(32)}"}`,
    );
  });

  it("never emits a raw newline inside a line", () => {
    expect(encodeRow("Hijo", ROW_C)).not.toContain("\n");
  });
});

describe("snapshotKey (BK-2 one object per day)", () => {
  it("names the object by the UTC date of the run", () => {
    expect(snapshotKey(new Date("2026-11-29T12:00:00.000Z"))).toBe(
      "db/2026-11-29.ndjson.gz",
    );
    expect(snapshotKey(new Date("2027-01-05T03:04:05.000Z"))).toBe(
      "db/2027-01-05.ndjson.gz",
    );
  });

  it("gives the same date in UTC and America/Managua at 12:00 UTC", () => {
    const run = new Date("2026-11-29T12:00:00.000Z");
    const managua = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Managua",
    }).format(run);

    expect(managua).toBe("2026-11-29");
    expect(snapshotKey(run)).toBe(`db/${managua}.ndjson.gz`);
  });
});

describe("bodyHash (footer digest)", () => {
  it("hashes the UTF-8 bytes of every line with its newline", () => {
    const lines = ['{"a":"ñandú"}', '{"b":2}'];
    const expected = createHash("sha256")
      .update(Buffer.from('{"a":"ñandú"}\n{"b":2}\n', "utf8"))
      .digest("hex");

    expect(bodyHash(lines)).toBe(expected);
  });

  it("matches the incremental hasher and depends on the content", () => {
    const hasher = createBodyHasher();
    hasher.update("uno");
    hasher.update("dos");

    expect(hasher.digest()).toBe(bodyHash(["uno", "dos"]));
    expect(bodyHash(["uno", "dos"])).not.toBe(bodyHash(["dos", "uno"]));
    expect(bodyHash(["uno", "dos"])).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("parseSnapshot accepts a valid snapshot", () => {
  it("returns the header, the rows by table and the footer", () => {
    const parsed = parseSnapshot(buildSnapshot());

    expect(parsed.header).toEqual({
      kind: "header",
      format: 1,
      ...HEADER,
    });
    expect(parsed.rows.get("Padre")).toEqual([
      { Id: 1, Nombre: "Ana" },
      { Id: 2, Nombre: 'Luis "el" Sol' },
    ]);
    expect(parsed.rows.get("Hijo")).toEqual([
      { Id: 10, PadreId: 1, Nota: "linea\nsiguiente" },
    ]);
    expect(parsed.footer.counts).toEqual({ Padre: 2, Hijo: 1 });
    expect(parsed.footer.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("accepts a table with no rows", () => {
    const text = buildSnapshot({
      rows: [encodeRow("Padre", ROW_A)],
      footer: (d) => encodeFooter({ Padre: 1, Hijo: 0 }, d),
    });

    const parsed = parseSnapshot(text);

    expect(parsed.rows.get("Padre")).toHaveLength(1);
    expect(parsed.rows.get("Hijo")).toEqual([]);
  });
});

describe("parseSnapshot refuses a damaged snapshot", () => {
  function refusal(text: string): SnapshotFormatError {
    try {
      parseSnapshot(text);
    } catch (error) {
      expect(error).toBeInstanceOf(SnapshotFormatError);
      return error as SnapshotFormatError;
    }
    throw new Error("parseSnapshot did not refuse");
  }

  it("refuses a missing header", () => {
    const text = buildSnapshot().split("\n").slice(1).join("\n");

    const error = refusal(text);

    expect(error.check).toBe("missing header");
    expect(error.message).toMatch(/missing header/);
  });

  it("refuses a missing footer", () => {
    const lines = buildSnapshot().trimEnd().split("\n");
    const text = `${lines.slice(0, -1).join("\n")}\n`;

    expect(refusal(text).check).toBe("missing footer");
  });

  it("refuses an empty input as a missing header", () => {
    expect(refusal("").check).toBe("missing header");
  });

  it("refuses an unknown format", () => {
    const header = encodeHeader(HEADER).replace('"format":1', '"format":2');

    const error = refusal(buildSnapshot({ header }));

    expect(error.check).toBe("unknown format");
  });

  it("refuses a row of a table the header does not list", () => {
    const error = refusal(
      buildSnapshot({
        rows: [encodeRow("Padre", ROW_A), encodeRow("Intruso", ROW_B)],
      }),
    );

    expect(error.check).toBe("unknown table");
    expect(error.message).toContain("Intruso");
  });

  it("refuses a table out of header order", () => {
    const error = refusal(
      buildSnapshot({
        rows: [
          encodeRow("Hijo", ROW_C),
          encodeRow("Padre", ROW_A),
          encodeRow("Padre", ROW_B),
        ],
      }),
    );

    expect(error.check).toBe("out-of-order table");
    expect(error.message).toContain("Padre");
  });

  it("refuses a table that resumes after another one started", () => {
    const error = refusal(
      buildSnapshot({
        rows: [
          encodeRow("Padre", ROW_A),
          encodeRow("Hijo", ROW_C),
          encodeRow("Padre", ROW_B),
        ],
      }),
    );

    expect(error.check).toBe("out-of-order table");
  });

  it("refuses a footer count that differs from the rows read", () => {
    const error = refusal(
      buildSnapshot({
        footer: (d) => encodeFooter({ Padre: 3, Hijo: 1 }, d),
      }),
    );

    expect(error.check).toBe("count mismatch");
    expect(error.message).toContain("Padre");
  });

  it("refuses a footer that omits a table", () => {
    const error = refusal(
      buildSnapshot({ footer: (d) => encodeFooter({ Padre: 2 }, d) }),
    );

    expect(error.check).toBe("count mismatch");
    expect(error.message).toContain("Hijo");
  });

  it("refuses a body whose digest differs from the footer", () => {
    const tampered = buildSnapshot().replace("Ana", "Eva");

    const error = refusal(tampered);

    expect(error.check).toBe("hash mismatch");
  });

  it("refuses a line that is not JSON without echoing its content", () => {
    const lines = buildSnapshot().trimEnd().split("\n");
    lines[1] = "secret-not-json";
    const error = refusal(`${lines.join("\n")}\n`);

    expect(error.check).toBe("malformed line");
    expect(error.message).not.toContain("secret-not-json");
  });
});
