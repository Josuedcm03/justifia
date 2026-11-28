import { del, get, list, put } from "@vercel/blob";

import type { BackupStore } from "../ports";

// Vercel Blob implementation of `BackupStore` (BK-4). It is built from an
// EXPLICIT token and passes it to every call: the SDK falls back to
// `BLOB_READ_WRITE_TOKEN` when no token is given, and that is the production
// document store, so no call may ever rely on the environment. The module reads
// no environment variable and has no `server-only` import, so the tsx restore
// script can reuse it with the restore store's own token. Every object is
// private (RNF-02).

/** Keys per delete call. */
const DELETE_CHUNK = 500;

export function createBackupBlobStore(token: string): BackupStore {
  if (token.trim() === "") {
    // The message never quotes the value it refused.
    throw new Error("A backup store token is required.");
  }

  return {
    async put(key, body, contentType) {
      await put(
        key,
        body instanceof Uint8Array
          ? Buffer.from(body.buffer, body.byteOffset, body.byteLength)
          : body,
        {
          access: "private",
          token,
          // A second run on the same day, or a repeated cron delivery, replaces
          // the object instead of failing or adding a suffix (BK-2).
          allowOverwrite: true,
          addRandomSuffix: false,
          contentType,
        },
      );
    },

    async get(key) {
      // `useCache: false`: an overwritten key must read as its latest bytes.
      const result = await get(key, {
        access: "private",
        useCache: false,
        token,
      });
      if (!result || result.statusCode !== 200) return null;
      return { stream: result.stream, contentType: result.blob.contentType };
    },

    async list(prefix) {
      const keys: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await list({ prefix, cursor, token });
        for (const blob of page.blobs) keys.push(blob.pathname);
        cursor = page.hasMore ? page.cursor : undefined;
      } while (cursor !== undefined);
      return keys;
    },

    async delete(keys) {
      for (let start = 0; start < keys.length; start += DELETE_CHUNK) {
        await del(keys.slice(start, start + DELETE_CHUNK), { token });
      }
    },
  };
}
