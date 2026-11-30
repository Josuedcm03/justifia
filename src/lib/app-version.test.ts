import { describe, expect, it } from "vitest";

import { shortCommit } from "@/lib/app-version";

// U-02: the interface shows which commit is running, so each session can
// record it. Outside a Vercel deploy there is no commit to show.

describe("shortCommit", () => {
  it("keeps the first seven characters of the commit", () => {
    expect(shortCommit("afe022e1b2c3d4e5f60718293a4b5c6d7e8f9012")).toBe(
      "afe022e",
    );
  });

  it("answers local when there is no commit", () => {
    expect(shortCommit(undefined)).toBe("local");
  });
});
