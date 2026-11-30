/**
 * RNF-11 measurement: student screens show no horizontal scroll from 360 px.
 *
 * Opens every student screen at 360x800 in Chromium, once per locale, records
 * `document.documentElement.scrollWidth`, takes a full-page screenshot and
 * lists the widest elements that stick out of the viewport. It only reads:
 * it signs in through the real login form and never submits a request.
 *
 * Run: npx tsx scripts/rnf-11-360.ts (inputs are env vars only, see `config`).
 * Exits 0 even with FAIL rows: a FAIL is a finding, not a script error.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { chromium, type BrowserContext, type Page } from "@playwright/test";

const VIEWPORT = { width: 360, height: 800 } as const;
const LOCALES = ["es", "en"] as const;
/** The cookie next-intl reads in `src/i18n/locale.ts` (`LOCALE_COOKIE`). */
const LOCALE_COOKIE = "NEXT_LOCALE";
const MAX_OFFENDERS = 8;

type Locale = (typeof LOCALES)[number];
type Status = "PASS" | "FAIL" | "SKIPPED";

type Screen = {
  key: string;
  /** Path relative to BASE_URL; null when an env input it needs is missing. */
  path: string | null;
  /** The env var whose absence makes `path` null. */
  needs?: string;
  auth: boolean;
};

type Offender = {
  selector: string;
  left: number;
  right: number;
  width: number;
};

type Result = {
  locale: Locale;
  key: string;
  path: string | null;
  status: Status;
  reason?: string;
  scrollWidth?: number;
  httpStatus?: number | null;
  finalUrl?: string;
  redirected?: boolean;
  offenders?: Offender[];
  screenshot?: string;
};

const env = process.env;

const config = {
  baseUrl: (env.BASE_URL || "http://localhost:3000").replace(/\/+$/, ""),
  login: env.STUDENT_LOGIN || "",
  password: env.STUDENT_PASSWORD || "",
  outDir: path.resolve(env.OUT_DIR || "docs/evidence/rnf-11"),
  screens: (env.SCREENS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
};

function requestPath(id: string | undefined, suffix = ""): string | null {
  return id ? `/requests/${encodeURIComponent(id)}${suffix}` : null;
}

// Paths verified against src/app: `(auth)` and `(dashboard)` are route groups,
// so they add no segment. The intake wizard keeps its step only in `?step=`
// (src/app/(dashboard)/requests/new/steps.ts), so every step opens directly.
const SCREENS: Screen[] = [
  { key: "login", path: "/login", auth: false },
  { key: "home", path: "/", auth: true },
  { key: "requests", path: "/requests", auth: true },
  { key: "new-details", path: "/requests/new?step=1", auth: true },
  { key: "new-subjects", path: "/requests/new?step=2", auth: true },
  { key: "new-documents", path: "/requests/new?step=3", auth: true },
  { key: "new-review", path: "/requests/new?step=4", auth: true },
  {
    key: "request-pendiente",
    path: requestPath(env.REQ_PENDIENTE),
    needs: "REQ_PENDIENTE",
    auth: true,
  },
  {
    key: "request-devuelta",
    path: requestPath(env.REQ_DEVUELTA),
    needs: "REQ_DEVUELTA",
    auth: true,
  },
  {
    key: "request-aprobada",
    path: requestPath(env.REQ_APROBADA),
    needs: "REQ_APROBADA",
    auth: true,
  },
  {
    key: "correct",
    path: requestPath(env.REQ_DEVUELTA, "/correct"),
    needs: "REQ_DEVUELTA",
    auth: true,
  },
  { key: "enrollment", path: "/enrollment", auth: true },
  { key: "profile", path: "/profile", auth: true },
  { key: "change-password", path: "/change-password", auth: true },
];

/**
 * Runs in the page. Kept as a string so the TypeScript loader cannot inject
 * helpers (such as `__name`) that do not exist in the browser.
 */
const MEASURE_SCRIPT = `(() => {
  const vw = window.innerWidth;
  const describe = (el) => {
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && parts.length < 4) {
      let part = node.tagName.toLowerCase();
      if (node.id) {
        parts.unshift(part + "#" + node.id);
        break;
      }
      const classes = (node.getAttribute("class") || "")
        .split(/\\s+/)
        .filter(Boolean)
        .slice(0, 3);
      if (classes.length) {
        part += "." + classes.map((c) => CSS.escape(c)).join(".");
      }
      parts.unshift(part);
      node = node.parentElement;
    }
    return parts.join(" > ");
  };
  const clippedByAncestor = (el) => {
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const overflowX = getComputedStyle(a).overflowX;
      if (overflowX !== "visible") {
        const r = a.getBoundingClientRect();
        if (r.left >= -0.5 && r.right <= vw + 0.5) return true;
      }
    }
    return false;
  };
  const offenders = [];
  for (const el of document.body.querySelectorAll("*")) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    if (r.right <= vw + 0.5 && r.left >= -0.5) continue;
    if (clippedByAncestor(el)) continue;
    offenders.push({
      selector: describe(el),
      left: Math.round(r.left),
      right: Math.round(r.right),
      width: Math.round(r.width),
    });
  }
  offenders.sort((a, b) => b.right - a.right || a.left - b.left);
  return {
    scrollWidth: document.documentElement.scrollWidth,
    offenders: offenders.slice(0, ${MAX_OFFENDERS}),
  };
})()`;

function selected(screen: Screen): boolean {
  return config.screens.length === 0 || config.screens.includes(screen.key);
}

function pathnameOf(target: string): string {
  return new URL(target, config.baseUrl).pathname;
}

async function settle(page: Page): Promise<void> {
  // The dev server keeps an HMR socket open, so idle is best effort only.
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {
    /* fall through with the loaded page */
  });
  await page.evaluate("document.fonts.ready.then(() => true)");
}

async function measure(
  page: Page,
  locale: Locale,
  screen: Screen & { path: string },
): Promise<Result> {
  const base = { locale, key: screen.key, path: screen.path };
  try {
    const response = await page.goto(config.baseUrl + screen.path, {
      waitUntil: "load",
      timeout: 60_000,
    });
    await settle(page);

    const { scrollWidth, offenders } = (await page.evaluate(
      MEASURE_SCRIPT,
    )) as { scrollWidth: number; offenders: Offender[] };
    const file = `${locale}-${screen.key}.png`;
    await page.screenshot({
      path: path.join(config.outDir, file),
      fullPage: true,
    });

    const finalUrl = page.url();
    const redirected = pathnameOf(finalUrl) !== pathnameOf(screen.path);
    const httpStatus = response?.status() ?? null;
    const measured = {
      ...base,
      scrollWidth,
      httpStatus,
      finalUrl,
      redirected,
      offenders,
      screenshot: file,
    };

    // A redirect or an error page means the intended screen was not measured.
    if (redirected) {
      return {
        ...measured,
        status: "SKIPPED",
        reason: `redirected to ${pathnameOf(finalUrl)}`,
      };
    }
    if (httpStatus !== null && httpStatus >= 400) {
      return { ...measured, status: "SKIPPED", reason: `HTTP ${httpStatus}` };
    }
    return {
      ...measured,
      status: scrollWidth <= VIEWPORT.width ? "PASS" : "FAIL",
    };
  } catch (error) {
    return {
      ...base,
      status: "SKIPPED",
      reason: `error: ${(error as Error).message.split("\n")[0]}`,
      finalUrl: page.url(),
    };
  }
}

/** Signs in through the real form; returns null on success, else the reason. */
async function signIn(page: Page): Promise<string | null> {
  if (!config.login || !config.password) {
    return "STUDENT_LOGIN or STUDENT_PASSWORD not set";
  }
  try {
    await page.goto(`${config.baseUrl}/login`, { waitUntil: "load" });
    await page.locator("#login").fill(config.login);
    await page.locator("#password").fill(config.password);
    await page.locator('form button[type="submit"]').click();
    await page.waitForURL((url) => url.pathname !== "/login", {
      timeout: 30_000,
    });
    return null;
  } catch {
    const alert = await page
      .locator("#login-error")
      .textContent({ timeout: 1_000 })
      .catch(() => null);
    return `sign-in failed${alert ? `: ${alert.trim()}` : ""}`;
  }
}

async function newContext(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  locale: Locale,
): Promise<BrowserContext> {
  const context = await browser.newContext({ viewport: VIEWPORT });
  await context.addCookies([
    { name: LOCALE_COOKIE, value: locale, url: config.baseUrl },
  ]);
  return context;
}

function skipped(locale: Locale, screen: Screen, reason: string): Result {
  return {
    locale,
    key: screen.key,
    path: screen.path,
    status: "SKIPPED",
    reason,
  };
}

async function runLocale(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  locale: Locale,
): Promise<Result[]> {
  const results: Result[] = [];
  const screens = SCREENS.filter(selected);
  const context = await newContext(browser, locale);
  const page = await context.newPage();

  try {
    // The login screen is measured before signing in: a session redirects it.
    for (const screen of screens.filter((s) => !s.auth)) {
      results.push(
        screen.path
          ? await measure(page, locale, { ...screen, path: screen.path })
          : skipped(locale, screen, `${screen.needs} not set`),
      );
    }

    const authScreens = screens.filter((s) => s.auth);
    if (authScreens.length === 0) return results;

    const signInError = await signIn(page);
    for (const screen of authScreens) {
      if (signInError) {
        results.push(skipped(locale, screen, signInError));
      } else if (!screen.path) {
        results.push(skipped(locale, screen, `${screen.needs} not set`));
      } else {
        results.push(
          await measure(page, locale, { ...screen, path: screen.path }),
        );
      }
    }
    return results;
  } finally {
    await context.close();
  }
}

function markdownTable(results: Result[]): string {
  const rows = results.map((r) => {
    const status = r.reason ? `${r.status} (${r.reason})` : r.status;
    return `| ${r.locale} | ${r.key} | ${r.scrollWidth ?? "-"} | ${status} | ${
      r.finalUrl ?? "-"
    } |`;
  });
  return [
    "| Locale | Screen | scrollWidth | Result | Final URL |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
  ].join("\n");
}

async function main(): Promise<void> {
  await mkdir(config.outDir, { recursive: true });
  const browser = await chromium.launch();
  const results: Result[] = [];
  try {
    for (const locale of LOCALES) {
      results.push(...(await runLocale(browser, locale)));
    }
  } finally {
    await browser.close();
  }

  const report = {
    requirement: "RNF-11",
    measuredAt: new Date().toISOString(),
    baseUrl: config.baseUrl,
    viewport: VIEWPORT,
    browser: "chromium",
    rule: "PASS when document.documentElement.scrollWidth <= 360",
    results,
  };
  await writeFile(
    path.join(config.outDir, "results.json"),
    `${JSON.stringify(report, null, 2)}\n`,
  );

  console.log(markdownTable(results));
  const failing = results.filter((r) => r.status === "FAIL");
  for (const r of failing) {
    console.log(`\n${r.locale}-${r.key} offenders:`);
    for (const o of r.offenders ?? []) {
      console.log(`  ${o.selector} (left ${o.left}, right ${o.right})`);
    }
  }
}

main().catch((error: unknown) => {
  // Only a broken run (no browser, unwritable OUT_DIR) is an error exit.
  console.error("rnf-11-360 aborted:", error);
  process.exitCode = 1;
});
