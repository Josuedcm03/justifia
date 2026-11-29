/**
 * RNF-09 measurement: a 10 MB file over a 10 Mbps connection finishes
 * uploading in 30 s or less.
 *
 * Signs in as a student who has a draft, opens the documents step
 * (`/requests/new?step=3`), throttles the page with CDP and attaches a valid
 * dummy PDF of exactly 10,000,000 bytes, RUNS times. Each run is timed in the
 * page, from the file input's `change` event to the moment the document list
 * shows the file (the blob PUT, the server finalize and the page refresh all
 * done). Each upload is then removed through the UI, and every blob this run
 * created that is still in the store is deleted at the end.
 *
 * Run: npx tsx --env-file=.env scripts/perf/rnf-09-upload.ts
 * Inputs are env vars only (see `config`). Exits 0 even when the criterion
 * fails: a FAIL is a finding. Exits 1 only when the run itself breaks.
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  chromium,
  type Page,
  type Request,
  type Response,
} from "@playwright/test";
import { BlobNotFoundError, del, head } from "@vercel/blob";

const VIEWPORT = { width: 1280, height: 900 } as const;
/** The cookie next-intl reads in `src/i18n/locale.ts`. */
const LOCALE_COOKIE = "NEXT_LOCALE";
/** Fixed so the remove button's label is known (`intake.documents.remove`). */
const LOCALE = "es";
const REMOVE_LABEL = (name: string) => `Quitar ${name}`;

const FILE_BYTES = 10_000_000;
const THRESHOLD_MS = 30_000;
const UPLOAD_MBPS = 10;
const THROTTLE = {
  offline: false,
  latency: 0,
  /** 10 Mbps in bytes per second. */
  uploadThroughput: (UPLOAD_MBPS * 1_000_000) / 8,
  /** 100 Mbps: generous, so page loads and the refresh are not the bottleneck. */
  downloadThroughput: (100 * 1_000_000) / 8,
} as const;
/** The best a throttled upload can do: bytes / throughput. */
const THEORETICAL_MIN_MS = (FILE_BYTES / THROTTLE.uploadThroughput) * 1000;
const RUN_TIMEOUT_MS = 180_000;

const env = process.env;

const config = {
  baseUrl: (env.BASE_URL || "http://localhost:3000").replace(/\/+$/, ""),
  login: env.STUDENT_LOGIN || "",
  password: env.STUDENT_PASSWORD || "",
  runs: Number.parseInt(env.RUNS || "5", 10),
  outDir: path.resolve(env.OUT_DIR || "docs/evidence/rnf-09"),
};

type Run = {
  run: number;
  fileName: string;
  /** change event to the file shown in the list (the criterion). */
  uploadMs: number;
  /** The direct-to-Blob PUT alone, from Chromium's request timing. */
  blobPutMs: number | null;
  blobPathname: string | null;
  blobUrl: string | null;
  removedInUi: boolean;
  screenshot: string;
};

/** A blob this run created, as seen on the network. */
type CreatedBlob = { pathname: string; url: string | null };

class RunBroken extends Error {}

/**
 * A structurally valid PDF of exactly `size` bytes: one blank page with a line
 * of text, padded by an unreferenced stream of random bytes. The server only
 * checks the `%PDF-` signature, a size above 0 and within the limit
 * (`src/lib/intake/signature.ts`, `refusalFor` in `src/lib/data/documentos.ts`),
 * but a real xref keeps the file readable by any PDF parser too.
 */
function buildPdf(size: number): Buffer {
  const content = "BT /F1 24 Tf 72 720 Td (RNF-09 upload test) Tj ET";
  const build = (padLength: number, padding: Buffer): Buffer => {
    const parts: Buffer[] = [];
    const offsets: number[] = [];
    let length = 0;
    const push = (chunk: string | Buffer) => {
      const buffer =
        typeof chunk === "string" ? Buffer.from(chunk, "latin1") : chunk;
      parts.push(buffer);
      length += buffer.length;
    };
    const object = (body: string | Buffer[]) => {
      offsets.push(length);
      push(`${offsets.length} 0 obj\n`);
      if (typeof body === "string") push(body);
      else body.forEach(push);
      push("\nendobj\n");
    };

    push("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n");
    object("<< /Type /Catalog /Pages 2 0 R >>");
    object("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
    object(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] " +
        "/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    );
    object(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    object("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
    object([
      Buffer.from(`<< /Length ${padLength} >>\nstream\n`, "latin1"),
      padding.subarray(0, padLength),
      Buffer.from("\nendstream", "latin1"),
    ]);

    const xref = length;
    const count = offsets.length + 1;
    push(`xref\n0 ${count}\n0000000000 65535 f \n`);
    for (const offset of offsets) {
      push(`${String(offset).padStart(10, "0")} 00000 n \n`);
    }
    push(
      `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
    );
    return Buffer.concat(parts, length);
  };

  const padding = randomBytes(size);
  let padLength = size - 1024;
  // The padding length changes the digits of /Length and startxref, so the
  // total is re-measured until it lands exactly on `size`.
  for (let attempt = 0; attempt < 10; attempt++) {
    const pdf = build(padLength, padding);
    if (pdf.length === size) return pdf;
    padLength += size - pdf.length;
  }
  throw new RunBroken(`could not build a PDF of exactly ${size} bytes`);
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function commit(): string {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      encoding: "utf8",
    }).trim();
  } catch {
    return "unknown";
  }
}

/** The direct-to-Blob requests of `@vercel/blob/client` (`vercel.com/api/blob`). */
function isBlobRequest(url: string): boolean {
  const { host, pathname } = new URL(url);
  return (
    (host === "vercel.com" && pathname.startsWith("/api/blob")) ||
    host.endsWith(".blob.vercel-storage.com")
  );
}

/** Signs in through the real form (email or CIF in `#login`). */
async function signIn(page: Page): Promise<void> {
  if (!config.login || !config.password) {
    throw new RunBroken("STUDENT_LOGIN or STUDENT_PASSWORD not set");
  }
  await page.goto(`${config.baseUrl}/login`, { waitUntil: "load" });
  await page.locator("#login").fill(config.login);
  await page.locator("#password").fill(config.password);
  await page.locator('form button[type="submit"]').click();
  try {
    await page.waitForURL((url) => url.pathname !== "/login", {
      timeout: 30_000,
    });
  } catch {
    const alert = await page
      .locator("#login-error")
      .textContent({ timeout: 1_000 })
      .catch(() => null);
    throw new RunBroken(`sign-in failed${alert ? `: ${alert.trim()}` : ""}`);
  }
}

// The page scripts below are strings so the TypeScript loader cannot inject
// helpers (such as `__name`) that do not exist in the browser.

/** Records the page time of the file input's next `change` event. */
const ARM_TIMER_SCRIPT = `(() => {
  window.__rnf09Start = undefined;
  document.addEventListener("change", (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.type === "file") {
      window.__rnf09Start = performance.now();
    }
  }, { capture: true, once: true });
  return true;
})()`;

/**
 * Polled until truthy: the end time once a list item shows the file name (the
 * span with `title={doc.nombreOriginal}` in documents-step.tsx, rendered only
 * after finalize returned and the page was re-read), or the step's error.
 */
function uploadedScript(name: string): string {
  return `(() => {
    const error = document.getElementById("documents-error");
    if (error) return { error: error.textContent || "error" };
    const shown = Array.from(document.querySelectorAll("li span[title]"))
      .some((span) => span.getAttribute("title") === ${JSON.stringify(name)});
    if (!shown || window.__rnf09Start === undefined) return false;
    return { start: window.__rnf09Start, end: performance.now() };
  })()`;
}

function removedScript(name: string): string {
  return `(() => {
    const error = document.getElementById("documents-error");
    if (error) return { error: error.textContent || "error" };
    const shown = Array.from(document.querySelectorAll("li span[title]"))
      .some((span) => span.getAttribute("title") === ${JSON.stringify(name)});
    return shown ? false : { removed: true };
  })()`;
}

async function openDocumentsStep(page: Page): Promise<void> {
  await page.goto(`${config.baseUrl}/requests/new?step=3`, {
    waitUntil: "load",
    timeout: 60_000,
  });
  const url = new URL(page.url());
  if (
    url.pathname !== "/requests/new" ||
    url.searchParams.get("step") !== "3"
  ) {
    throw new RunBroken(
      `the documents step redirected to ${url.pathname}${url.search}; ` +
        "the student needs a live draft with valid dates and subjects",
    );
  }
  await page.locator('input[type="file"]').waitFor({
    state: "attached",
    timeout: 30_000,
  });
}

async function measureRun(
  page: Page,
  run: number,
  pdf: Buffer,
  created: CreatedBlob[],
): Promise<Run> {
  const fileName = `rnf-09-run-${run}-${Date.now()}.pdf`;
  let blobPutMs: number | null = null;
  let blob: CreatedBlob | null = null;

  const onResponse = async (response: Response) => {
    const request = response.request();
    if (!isBlobRequest(request.url()) || request.method() !== "PUT") return;
    const fromQuery = new URL(request.url()).searchParams.get("pathname");
    const body = (await response.json().catch(() => null)) as {
      url?: unknown;
      pathname?: unknown;
    } | null;
    const pathname =
      typeof body?.pathname === "string" ? body.pathname : fromQuery;
    if (!pathname) return;
    blob = { pathname, url: typeof body?.url === "string" ? body.url : null };
    created.push(blob);
  };
  const onFinished = (request: Request) => {
    if (!isBlobRequest(request.url()) || request.method() !== "PUT") return;
    const { responseEnd } = request.timing();
    if (responseEnd > 0) blobPutMs = Math.round(responseEnd);
  };
  page.on("response", onResponse);
  page.on("requestfinished", onFinished);

  try {
    await openDocumentsStep(page);
    // Re-applied every run, right before the file is chosen.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", THROTTLE);

    await page.evaluate(ARM_TIMER_SCRIPT);
    await page.locator('input[type="file"]').setInputFiles({
      name: fileName,
      mimeType: "application/pdf",
      buffer: pdf,
    });

    const uploaded = (await (
      await page.waitForFunction(uploadedScript(fileName), undefined, {
        timeout: RUN_TIMEOUT_MS,
        polling: 50,
      })
    ).jsonValue()) as { start: number; end: number } | { error: string };
    if ("error" in uploaded) {
      throw new RunBroken(
        `run ${run}: the upload was refused: ${uploaded.error}`,
      );
    }
    const uploadMs = Math.round(uploaded.end - uploaded.start);

    const screenshot = `run-${run}.png`;
    await page.screenshot({
      path: path.join(config.outDir, screenshot),
      fullPage: true,
    });

    // The UI's own remove action. For a draft, removeDocument deletes the
    // row and then the blob (best effort; the orphan sweep is the backstop).
    await page
      .getByRole("button", { name: REMOVE_LABEL(fileName), exact: true })
      .click();
    const removed = (await (
      await page.waitForFunction(removedScript(fileName), undefined, {
        timeout: 60_000,
        polling: 100,
      })
    ).jsonValue()) as { removed: true } | { error: string };
    await cdp.detach().catch(() => undefined);

    const seen = blob as CreatedBlob | null;
    return {
      run,
      fileName,
      uploadMs,
      blobPutMs,
      blobPathname: seen?.pathname ?? null,
      blobUrl: seen?.url ?? null,
      removedInUi: "removed" in removed,
      screenshot,
    };
  } finally {
    page.off("response", onResponse);
    page.off("requestfinished", onFinished);
  }
}

/**
 * Deletes every blob this run created that is still in the store. Only the
 * pathnames seen on the network are touched; the token is never printed.
 */
async function cleanUp(created: readonly CreatedBlob[]) {
  const token = env.BLOB_READ_WRITE_TOKEN;
  const unique = [...new Map(created.map((b) => [b.pathname, b])).values()];
  if (unique.length === 0) return { created: 0, stillPresent: 0, deleted: 0 };
  if (!token) throw new RunBroken("BLOB_READ_WRITE_TOKEN not set; blobs left");

  const present: string[] = [];
  for (const blob of unique) {
    try {
      await head(blob.url ?? blob.pathname, { token });
      present.push(blob.url ?? blob.pathname);
    } catch (error) {
      if (!(error instanceof BlobNotFoundError)) throw error;
    }
  }
  if (present.length > 0) await del(present, { token });
  return {
    created: unique.length,
    stillPresent: present.length,
    deleted: present.length,
  };
}

function markdownTable(runs: readonly Run[]): string {
  const rows = runs.map(
    (r) =>
      `| ${r.run} | ${r.uploadMs} | ${r.blobPutMs ?? "-"} | ${
        r.uploadMs <= THRESHOLD_MS ? "PASS" : "FAIL"
      } | ${r.removedInUi ? "yes" : "no"} |`,
  );
  return [
    "| Run | Upload (ms) | Blob PUT (ms) | <= 30 s | Removed in UI |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
  ].join("\n");
}

async function main(): Promise<void> {
  if (!Number.isInteger(config.runs) || config.runs < 1) {
    throw new RunBroken("RUNS must be a positive integer");
  }
  // Checked first: without it the uploads could not be cleaned up.
  if (!env.BLOB_READ_WRITE_TOKEN) {
    throw new RunBroken("BLOB_READ_WRITE_TOKEN not set (use --env-file)");
  }
  await mkdir(config.outDir, { recursive: true });
  const pdf = buildPdf(FILE_BYTES);

  const created: CreatedBlob[] = [];
  const runs: Run[] = [];
  let cleanup: Awaited<ReturnType<typeof cleanUp>> | null = null;
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await context.addCookies([
      { name: LOCALE_COOKIE, value: LOCALE, url: config.baseUrl },
    ]);
    const page = await context.newPage();
    await signIn(page);
    for (let run = 1; run <= config.runs; run++) {
      runs.push(await measureRun(page, run, pdf, created));
      console.error(`run ${run}/${config.runs}: ${runs[run - 1].uploadMs} ms`);
    }
  } finally {
    await browser.close();
    cleanup = await cleanUp(created);
    console.log(
      `Blob cleanup: ${cleanup.created} created, ${cleanup.stillPresent} ` +
        `still present after UI removal, ${cleanup.deleted} deleted.`,
    );
  }

  const timesMs = runs.map((r) => r.uploadMs);
  const medianMs = median(timesMs);
  const maxMs = Math.max(...timesMs);
  const report = {
    requirement: "RNF-09",
    criterion: "a 10 MB file over a 10 Mbps connection uploads in <= 30 s",
    measuredAt: new Date().toISOString(),
    commit: commit(),
    baseUrlHost: new URL(config.baseUrl).host,
    browser: "chromium",
    file: { bytes: FILE_BYTES, contentType: "application/pdf" },
    throttle: {
      method: "CDP Network.emulateNetworkConditions (page session)",
      uploadMbps: UPLOAD_MBPS,
      ...THROTTLE,
    },
    timer:
      "file input change event -> list item showing the file name " +
      "(blob PUT + finalize + page refresh)",
    thresholdMs: THRESHOLD_MS,
    theoreticalMinMs: THEORETICAL_MIN_MS,
    // A blob PUT faster than the throttle allows means it was not throttled.
    throttleCoversBlobPut: runs.every(
      (r) => r.blobPutMs === null || r.blobPutMs >= THEORETICAL_MIN_MS * 0.9,
    ),
    timesMs,
    medianMs,
    maxMs,
    pass: medianMs <= THRESHOLD_MS && maxMs <= THRESHOLD_MS,
    runs,
    blobCleanup: cleanup,
  };
  await writeFile(
    path.join(config.outDir, "results.json"),
    `${JSON.stringify(report, null, 2)}\n`,
  );

  console.log(markdownTable(runs));
  console.log(
    `\nMedian ${medianMs} ms, max ${maxMs} ms, threshold ${THRESHOLD_MS} ms: ` +
      `${report.pass ? "PASS" : "FAIL"}` +
      (report.throttleCoversBlobPut
        ? ""
        : " (WARNING: a blob PUT beat the throttle; it was not throttled)"),
  );
}

main().catch((error: unknown) => {
  // Only a broken run (no browser, no draft, refused upload) is an error exit.
  console.error(
    "rnf-09-upload aborted:",
    error instanceof RunBroken ? error.message : error,
  );
  process.exitCode = 1;
});
