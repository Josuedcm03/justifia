// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// Import boundary of the restore CLI (BK-7). The script runs under tsx, outside
// Next: a `server-only` import throws there, and the application `@/env` and
// `@/db` modules would read DATABASE_URL and open a pool against the very
// database the guards protect. The scan covers the restore files and everything
// they import at runtime, transitively.

const SRC = path.resolve(__dirname, "../../..");
const RESTORE_DIR = __dirname;

const BANNED = new Set(["server-only", "@/env", "@/db", "@/db/index"]);

/** Specifiers a source loads at runtime: type-only imports are erased. */
function runtimeSpecifiers(source: string): string[] {
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
  const found: string[] = [];
  const patterns = [
    /^\s*(?:import|export)\s+(?!type\b)[^;'"]*?from\s*["']([^"']+)["']/gm,
    /^\s*import\s*["']([^"']+)["']/gm,
    /\bimport\(\s*["']([^"']+)["']\s*\)/g,
    /\brequire\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of code.matchAll(pattern)) found.push(match[1]);
  }
  return found;
}

function resolveSource(specifier: string, from: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) base = path.join(SRC, specifier.slice(2));
  else if (specifier.startsWith("."))
    base = path.resolve(path.dirname(from), specifier);
  else return null; // a package
  for (const candidate of [
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** Banned specifiers reachable from the roots, as "file -> specifier". */
function scan(roots: string[]): { reached: Set<string>; found: string[] } {
  const reached = new Set<string>();
  const found: string[] = [];
  const queue = [...roots];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (reached.has(file)) continue;
    reached.add(file);
    for (const specifier of runtimeSpecifiers(readFileSync(file, "utf8"))) {
      if (BANNED.has(specifier)) {
        found.push(
          `${path.relative(SRC, file).replace(/\\/g, "/")} -> ${specifier}`,
        );
        continue;
      }
      const next = resolveSource(specifier, file);
      if (next) queue.push(next);
    }
  }
  return { reached, found };
}

function restoreSources(): string[] {
  return readdirSync(RESTORE_DIR)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .map((name) => path.join(RESTORE_DIR, name));
}

describe("runtimeSpecifiers", () => {
  it("lists value imports, side-effect imports, re-exports and dynamic imports", () => {
    const source = [
      `import { a } from "@/env";`,
      `import "server-only";`,
      `import {\n  b,\n  c,\n} from "../x";`,
      `export * from "./y";`,
      `const m = await import("@/db");`,
    ].join("\n");
    expect(runtimeSpecifiers(source)).toEqual([
      "@/env",
      "../x",
      "./y",
      "server-only",
      "@/db",
    ]);
  });

  it("skips type-only imports and commented-out imports", () => {
    const source = [
      `import type { Db } from "@/db";`,
      `export type { Env } from "@/env";`,
      `// import "server-only";`,
      `/* import { db } from "@/db"; */`,
      `import { ok } from "./ok";`,
    ].join("\n");
    expect(runtimeSpecifiers(source)).toEqual(["./ok"]);
  });
});

describe("restore import boundary", () => {
  it("scans real files: the restore sources and what they import", () => {
    const { reached } = scan(restoreSources());
    const relative = [...reached].map((f) =>
      path.relative(SRC, f).replace(/\\/g, "/"),
    );
    expect(relative).toContain("lib/backup/restore/gate.ts");
    expect(relative).toContain("lib/data/integration/guard.ts");
  });

  it("no restore file, directly or transitively, loads the app env, the app db or server-only", () => {
    expect(scan(restoreSources()).found).toEqual([]);
  });

  it("reports a banned import it reaches (the scan is not vacuous)", () => {
    const probe = path.join(SRC, "lib", "backup", "deps.ts");
    const { found } = scan([probe]);
    expect(found).toContain("lib/backup/deps.ts -> server-only");
    expect(found).toContain("lib/backup/deps.ts -> @/env");
    expect(found).toContain("lib/backup/deps.ts -> @/db");
  });
});
