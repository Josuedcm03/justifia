import { describe, expect, it } from "vitest";

import { brandLogoAttachment } from "@/lib/escalation/brand";

import {
  MAX_AUTO_ATTEMPTS,
  MAX_REMISSION_ATTACHMENT_BYTES,
  exceedsAttachmentLimit,
} from "./limits";

describe("remission limits (D3, TR-10)", () => {
  it("caps the raw attachment total at 25 MiB", () => {
    expect(MAX_REMISSION_ATTACHMENT_BYTES).toBe(25 * 1024 * 1024);
  });

  it("allows a total exactly at the limit", () => {
    expect(
      exceedsAttachmentLimit([MAX_REMISSION_ATTACHMENT_BYTES - 10, 10]),
    ).toBe(false);
  });

  it("refuses a total one byte over the limit", () => {
    expect(
      exceedsAttachmentLimit([MAX_REMISSION_ATTACHMENT_BYTES - 10, 11]),
    ).toBe(true);
  });

  it("allows no attachments at all", () => {
    expect(exceedsAttachmentLimit([])).toBe(false);
  });

  it("bounds automatic retries at eight attempts", () => {
    expect(MAX_AUTO_ATTEMPTS).toBe(8);
  });
});

describe("remission message size headroom (D3, TR-10)", () => {
  it("leaves room for the inline brand image and the HTML body under the provider's 40 MB", () => {
    // The limit counts the request documents only: the blocker it feeds
    // (adjuntos_exceden_limite) is about the student's files. The inline logo
    // and the HTML part ride in the margin left between 25 MiB raw (about
    // 35 MB in base64) and the provider's 40 MB per message.
    const PROVIDER_MESSAGE_BYTES = 40 * 1000 * 1000;
    const base64 = (raw: number) => Math.ceil(raw / 3) * 4;
    const logo = brandLogoAttachment().content.byteLength;
    const bodyAllowance = 256 * 1024;
    expect(
      base64(MAX_REMISSION_ATTACHMENT_BYTES) + base64(logo) + bodyAllowance,
    ).toBeLessThan(PROVIDER_MESSAGE_BYTES);
  });
});
