import { describe, expect, it } from "vitest";

import { KEEP_COPIES, expiredKeys } from "./rotation";

const key = (day: number) =>
  `db/2026-11-${String(day).padStart(2, "0")}.ndjson.gz`;

describe("expiredKeys (BK-3 Seven-copy rotation)", () => {
  it("keeps seven copies by default", () => {
    expect(KEEP_COPIES).toBe(7);
  });

  it("selects the oldest key when an eighth copy exists (Eighth copy)", () => {
    const keys = [1, 2, 3, 4, 5, 6, 7, 8].map(key);

    expect(expiredKeys(keys, 7)).toEqual([key(1)]);
  });

  it("selects every key beyond the newest seven", () => {
    const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(key);

    expect(expiredKeys(keys, 7)).toEqual([key(1), key(2), key(3)]);
  });

  it("selects nothing with seven or fewer copies", () => {
    expect(expiredKeys([1, 2, 3, 4, 5, 6, 7].map(key), 7)).toEqual([]);
    expect(expiredKeys([1, 2].map(key), 7)).toEqual([]);
    expect(expiredKeys([], 7)).toEqual([]);
  });

  it("orders by the date in the key, not by list order", () => {
    const shuffled = [5, 1, 8, 3, 7, 2, 6, 4].map(key);

    expect(expiredKeys(shuffled, 7)).toEqual([key(1)]);
    expect(expiredKeys([...shuffled].reverse(), 7)).toEqual([key(1)]);
  });

  it("orders across months and years", () => {
    const keys = [
      "db/2027-01-02.ndjson.gz",
      "db/2026-12-31.ndjson.gz",
      "db/2026-02-10.ndjson.gz",
      "db/2026-11-30.ndjson.gz",
    ];

    expect(expiredKeys(keys, 2)).toEqual([
      "db/2026-02-10.ndjson.gz",
      "db/2026-11-30.ndjson.gz",
    ]);
  });

  it("never selects a key that is not a dated snapshot", () => {
    const foreign = [
      "db/notes.txt",
      "db/2026-11-01.ndjson",
      "db/2026-11-01.ndjson.gz.bak",
      "docs/2026-11-01.ndjson.gz",
      "db/2026-13-45.ndjson.gz",
      "db/sub/2026-11-01.ndjson.gz",
    ];
    const keys = [...foreign, ...[1, 2, 3].map(key)];

    expect(expiredKeys(keys, 2)).toEqual([key(1)]);
    expect(expiredKeys(foreign, 0)).toEqual([]);
  });

  it("counts a repeated key once", () => {
    const keys = [key(1), key(2), key(2), key(3)];

    expect(expiredKeys(keys, 2)).toEqual([key(1)]);
  });

  it("selects every copy when asked to keep none", () => {
    expect(expiredKeys([key(2), key(1)], 0)).toEqual([key(1), key(2)]);
  });
});
