// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

// BK-4 "Explicit token": every call of the adapter carries the backup token and
// never relies on the environment, so it can never reach the production store.

const { putMock, getMock, listMock, delMock } = vi.hoisted(() => ({
  putMock: vi.fn(),
  getMock: vi.fn(),
  listMock: vi.fn(),
  delMock: vi.fn(),
}));

vi.mock("@vercel/blob", () => ({
  put: putMock,
  get: getMock,
  list: listMock,
  del: delMock,
}));

import { createBackupBlobStore } from "@/lib/backup/adapters/blob-backup-store";

const TOKEN = "vercel_blob_rw_backupstore_fake0secret";

function streamOf(...chunks: number[][]): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (i < chunks.length) controller.enqueue(new Uint8Array(chunks[i++]));
      else controller.close();
    },
  });
}

function found(stream: ReadableStream<Uint8Array>, contentType: string) {
  return {
    statusCode: 200,
    stream,
    headers: new Headers(),
    blob: { contentType, size: 3 },
  };
}

beforeEach(() => {
  putMock.mockReset();
  getMock.mockReset();
  listMock.mockReset();
  delMock.mockReset();
});

describe("createBackupBlobStore: the token", () => {
  it.each(["", "   "])("refuses to build with the token %j", (token) => {
    expect(() => createBackupBlobStore(token)).toThrow(/token/i);
  });

  it("never quotes the token in the refusal", () => {
    expect.assertions(1);
    try {
      createBackupBlobStore("");
    } catch (error) {
      expect(String((error as Error).message)).not.toContain("vercel_blob");
    }
  });
});

describe("createBackupBlobStore: put", () => {
  it("writes a private object with the explicit token, overwrite and no suffix", async () => {
    await createBackupBlobStore(TOKEN).put(
      "db/2026-11-29.ndjson.gz",
      new Uint8Array([1, 2, 3]),
      "application/gzip",
    );

    expect(putMock).toHaveBeenCalledTimes(1);
    const [pathname, body, options] = putMock.mock.calls[0];
    expect(pathname).toBe("db/2026-11-29.ndjson.gz");
    expect(Array.from(body as Uint8Array)).toEqual([1, 2, 3]);
    expect(options).toEqual({
      access: "private",
      token: TOKEN,
      allowOverwrite: true,
      addRandomSuffix: false,
      contentType: "application/gzip",
    });
  });

  it("copies only the view of a Uint8Array that does not start at offset 0", async () => {
    const backing = new Uint8Array([9, 9, 1, 2, 3, 9]);
    await createBackupBlobStore(TOKEN).put(
      "docs/a.pdf",
      backing.subarray(2, 5),
      "application/pdf",
    );

    expect(Array.from(putMock.mock.calls[0][1] as Uint8Array)).toEqual([
      1, 2, 3,
    ]);
  });

  it("passes a stream through untouched, with the token and the content type", async () => {
    const body = streamOf([1]);
    await createBackupBlobStore(TOKEN).put(
      "docs/intake/1/a.pdf",
      body,
      "application/pdf",
    );

    expect(putMock.mock.calls[0][1]).toBe(body);
    expect(putMock.mock.calls[0][2]).toMatchObject({
      access: "private",
      token: TOKEN,
      contentType: "application/pdf",
    });
  });

  it("propagates a failure of the store", async () => {
    putMock.mockRejectedValue(new Error("store down"));

    await expect(
      createBackupBlobStore(TOKEN).put("db/x", new Uint8Array(1), "a/b"),
    ).rejects.toThrow("store down");
  });
});

describe("createBackupBlobStore: get", () => {
  it("returns the stream and the content type of a private read with the token", async () => {
    const stream = streamOf([1, 2, 3]);
    getMock.mockResolvedValue(found(stream, "application/gzip"));

    const result = await createBackupBlobStore(TOKEN).get(
      "db/2026-11-29.ndjson.gz",
    );

    expect(getMock).toHaveBeenCalledWith("db/2026-11-29.ndjson.gz", {
      access: "private",
      useCache: false,
      token: TOKEN,
    });
    expect(result?.stream).toBe(stream);
    expect(result?.contentType).toBe("application/gzip");
  });

  it("returns null for a missing blob", async () => {
    getMock.mockResolvedValue(null);

    expect(await createBackupBlobStore(TOKEN).get("db/none")).toBeNull();
  });

  it("returns null for a 304, which carries no body", async () => {
    getMock.mockResolvedValue({
      statusCode: 304,
      stream: null,
      headers: new Headers(),
      blob: { contentType: null, size: null },
    });

    expect(await createBackupBlobStore(TOKEN).get("db/x")).toBeNull();
  });
});

describe("createBackupBlobStore: list", () => {
  it("follows the cursor through every page and returns the pathnames", async () => {
    listMock
      .mockResolvedValueOnce({
        blobs: [{ pathname: "docs/a", url: "https://x" }],
        cursor: "c1",
        hasMore: true,
      })
      .mockResolvedValueOnce({
        blobs: [{ pathname: "docs/b", url: "https://x" }],
        cursor: "c2",
        hasMore: true,
      })
      .mockResolvedValueOnce({
        blobs: [{ pathname: "docs/c", url: "https://x" }],
        cursor: "stale",
        hasMore: false,
      });

    const keys = await createBackupBlobStore(TOKEN).list("docs/");

    expect(keys).toEqual(["docs/a", "docs/b", "docs/c"]);
    expect(listMock).toHaveBeenCalledTimes(3);
    expect(listMock).toHaveBeenNthCalledWith(1, {
      prefix: "docs/",
      cursor: undefined,
      token: TOKEN,
    });
    expect(listMock).toHaveBeenNthCalledWith(2, {
      prefix: "docs/",
      cursor: "c1",
      token: TOKEN,
    });
    expect(listMock).toHaveBeenNthCalledWith(3, {
      prefix: "docs/",
      cursor: "c2",
      token: TOKEN,
    });
  });

  it("returns an empty list for a store with no object under the prefix", async () => {
    listMock.mockResolvedValue({
      blobs: [],
      cursor: undefined,
      hasMore: false,
    });

    expect(await createBackupBlobStore(TOKEN).list("db/")).toEqual([]);
    expect(listMock).toHaveBeenCalledTimes(1);
  });
});

describe("createBackupBlobStore: delete", () => {
  it("sends chunks of 500 keys, each with the token", async () => {
    const keys = Array.from({ length: 1200 }, (_, i) => `docs/${i}`);

    await createBackupBlobStore(TOKEN).delete(keys);

    expect(delMock).toHaveBeenCalledTimes(3);
    const sizes = delMock.mock.calls.map(
      ([chunk]) => (chunk as string[]).length,
    );
    expect(sizes).toEqual([500, 500, 200]);
    for (const call of delMock.mock.calls) {
      expect(call[1]).toEqual({ token: TOKEN });
    }
    expect(delMock.mock.calls.flatMap(([chunk]) => chunk as string[])).toEqual(
      keys,
    );
  });

  it("sends exactly 500 keys in one call", async () => {
    await createBackupBlobStore(TOKEN).delete(
      Array.from({ length: 500 }, (_, i) => `docs/${i}`),
    );

    expect(delMock).toHaveBeenCalledTimes(1);
  });

  it("makes no call for an empty list", async () => {
    await createBackupBlobStore(TOKEN).delete([]);

    expect(delMock).not.toHaveBeenCalled();
  });
});

describe("blob-backup-store source", () => {
  const source = readFileSync(
    resolve(__dirname, "blob-backup-store.ts"),
    "utf8",
  );

  it("does not import server-only, so the tsx restore can use it", () => {
    expect(source).not.toMatch(/import\s+["']server-only["']/);
    expect(source).not.toMatch(/from\s+["']server-only["']/);
  });

  it("never reads the environment or the application env module", () => {
    expect(source).not.toMatch(/process\.env/);
    expect(source).not.toMatch(/@\/env/);
  });
});
