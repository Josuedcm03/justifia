# Apply progress: backup-restore (RNF-08)

Mode: Strict TDD (vitest). Artifact store: hybrid. Delivery: ask-on-risk, feature-branch-chain (tracker "feat/backup-restore").

## Owner decisions (2026-11-28)

Recorded from the owner's answers to the forecast flags of `tasks.md`:

| Flag | Decision                                                                                                                                   |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| D1   | Slices 1 to 3 are pre-approved up to 1500 changed lines each (above the 1000 budget). Over 1500 the apply stops and reports.               |
| D2   | Slice PRs merge into the tracker when the gates are green, stopping after each slice.                                                      |
| D3   | Two releases to main, each with the owner's explicit yes: A (S1 + S2) on Sunday 2026-11-29; B (S3 + S4) after the drill.                   |
| D4   | The round trip uses two extra empty databases inside the drill Neon project, created with the owner's yes; the drill database stays empty. |
| D5   | A document with no backup object is counted and reported without stopping the restore; the drill requires zero missing.                    |

Standing rules unchanged: merging to "main", Neon commands, Blob store changes and deletions always need an explicit yes for that exact action.

## Phase 0: owner facts and baseline (2026-11-28)

Owner-reported facts, recorded without any value (no token, id or key was read or received):

- The owner created the private Blob store "backup-blob" in region CLE1 (task 0.5).
- The owner set "BACKUP_BLOB_READ_WRITE_TOKEN" in the Vercel project (task 0.6).
- The store was connected to the project with the prefix "BACKUP_" (not created apart and left unconnected as task 0.5 words it). The prefix keeps the production "BLOB_READ_WRITE_TOKEN" untouched, but it also created "BACKUP_BLOB_STORE_ID" and "BACKUP_BLOB_WEBHOOK_PUBLIC_KEY". The code reads only the token; the other two are unused.

| Task | State | Evidence                                                                                                                                                                                                       |
| ---- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0.2  | done  | Decisions D1 to D5, the budget, ask-on-risk with feature-branch-chain, slice PR merges and the explicit-yes rule are recorded above (2026-11-28).                                                              |
| 0.3  | done  | Baseline from the slice 1 close run: 420 files, 11707 tests green, on the code of the tracker (slice 1 tip db1781d is the tracker code). Slice 2 close: 426 files, 11817 tests.                                |
| 0.4  | DONE  | Owner screenshot 2026-11-28: production store "justifia-production-blob" (private, region IAD1, created Nov 14): storage 136 kB of 1 GB, simple operations 9 of 10k, advanced operations 23 of 2k, data transfer 272 kB of 10 GB. Ample headroom for the mirror and seven snapshots. Backup store "backup-blob" is in CLE1, a different region from the source. The backup connection was set to Production only from the store Projects tab (owner, 2026-11-28); "BLOB_READ_WRITE_TOKEN" (Production, added Nov 14) is unchanged. |
| 0.5  | done  | Store exists, private (owner-reported), separate from the production store. Deviation: connected with prefix "BACKUP_" (see above).                                                                            |
| 0.6  | done  | Variable name set by the owner. Production environment only and "sensitive" are owner-reported by the task text, not verified by apply. Task 3.4 re-confirms before Release A.                                 |

Owner check suggested before Release A: after connecting a store with a prefix, confirm in the Vercel dashboard that "BLOB_READ_WRITE_TOKEN" still belongs to the production store and was not replaced. The route also answers `not_configured` if the two tokens are byte-equal.

## Batch 1: Slice 1, export and rotation (tasks 1.0 to 1.14)

Branch "feat/backup-restore-1-export", cut from the tracker at 795b667.

### Completed tasks

- [x] 1.0 Branch created from the tracker.
- [x] 1.1 to 1.4 Unit 1 (ports, registry): commit 969df05.
- [x] 1.5 to 1.7 Unit 2 (NDJSON format and parser): commit b7b5c38.
- [x] 1.8 to 1.10 Unit 3 (export and fakes): commit 0c86914.
- [x] 1.11 to 1.13 Unit 4 (rotation): commit db1781d.
- [x] 1.14 Slice close: gates run and size recorded (see below). The size is OVER the 1500 pre-approval, so the owner decision (cut at a unit boundary or `size:exception`) is open before task 1.15.
- [ ] 1.15 Not in this batch (the orchestrator pushes and opens the PR).

### TDD Cycle Evidence

| Task      | Test file                                                       | Layer | Safety net | RED                                                               | GREEN        | TRIANGULATE                                                                                                                                                                                                              | REFACTOR                                                                                                          |
| --------- | --------------------------------------------------------------- | ----- | ---------- | ----------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| 1.1       | none (types only)                                               | n/a   | N/A (new)  | Skipped: no behavior, per task text                               | `tsc` passes | Triangulation skipped: type declarations only                                                                                                                                                                            | Prettier applied                                                                                                  |
| 1.2/1.3   | `src/lib/backup/registry.test.ts`                               | Unit  | N/A (new)  | Written first; failed: module "./registry" not found              | 11/11 pass   | 11 cases: real inventory, injected table, two missing tables, FK order (over 20 references checked), composite keys, identity (concrete tables plus full scan), ordering rules, self-reference, cycle, outside reference | Prettier; one type-predicate fix (`Record<string, unknown>` cast)                                                 |
| 1.5/1.6   | `src/lib/backup/format.test.ts`                                 | Unit  | N/A (new)  | Written first; failed: module "./format" not found                | 22/22 pass   | line shapes, key date (UTC and Managua), hash vs independent SHA-256, valid parse, empty table, 9 refusals (one per check)                                                                                               | Prettier                                                                                                          |
| 1.8/1.9   | `src/lib/backup/export.test.ts`, `src/lib/backup/fakes.test.ts` | Unit  | N/A (new)  | Written first; failed: modules "./fakes" and "./export" not found | 16 + 8 pass  | 2500 rows (3 pages), exactly 1000 rows (2 pages), empty table, real registry order, footer vs independent hash, round trip, document list (typed, NULL type, missing pathname), no leak (error and console)              | Prettier; one test fixture fixed (document row needed a pathname, the implementation fails closed on its absence) |
| 1.11/1.12 | `src/lib/backup/rotation.test.ts`                               | Unit  | N/A (new)  | Written first; failed: module "./rotation" not found              | 9/9 pass     | 8 keys, 10 keys, 7 or fewer, shuffled order, months and years, foreign keys and impossible dates, duplicates, keep 0                                                                                                     | Prettier                                                                                                          |

### Test Summary

- Tests written: 66 (registry 11, format 22, fakes 8, export 16, rotation 9). All pass.
- Layers: Unit (66). No Integration or E2E in this slice.
- Pure functions created: `buildRegistry`, `assertRegistryComplete`, `schemaTables`, `encodeHeader`, `encodeRow`, `encodeFooter`, `snapshotKey`, `bodyHash`, `createBodyHasher`, `parseSnapshot`, `expiredKeys`.
- Approval tests: none (no refactoring of existing code; no existing file edited).

### Work Unit Evidence

| Unit                | Focused test command and result                                                                                         | Runtime harness                                           | Rollback boundary                      |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | -------------------------------------- |
| 1 (ports, registry) | `DATABASE_URL=postgres://u:p@localhost:5432/x npx vitest run src/lib/backup/registry.test.ts`: 1 file, 11 tests passed  | N/A: pure module over the schema                          | Revert 969df05; nothing imports it yet |
| 2 (format)          | `... npx vitest run src/lib/backup/format.test.ts`: 22 passed                                                           | N/A: pure                                                 | Revert b7b5c38                         |
| 3 (export, fakes)   | `... npx vitest run src/lib/backup/export src/lib/backup/fakes`: 2 files, 24 passed (before the extra test; now 16 + 8) | N/A: fake reader; the real snapshot is proven in task 5.8 | Revert 0c86914                         |
| 4 (rotation)        | `... npx vitest run src/lib/backup/rotation.test.ts`: 9 passed                                                          | N/A: pure selection                                       | Revert db1781d                         |

### Gates

Per unit (G): focused run, `npx next typegen` then `npm run typecheck`, eslint over `src/lib/backup` with the prettier endOfLine "auto" rule, `npx prettier --check src/lib/backup --end-of-line auto`: all green after each unit.

Slice close (GS), run on the branch tip db1781d:

| Gate                                                                           | Result                                                                      |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `DATABASE_URL=postgres://u:p@localhost:5432/x npm test`                        | 420 files, 11707 tests passed                                               |
| `npx next typegen` and `npm run typecheck`                                     | exit 0, no errors                                                           |
| `npx eslint --rule '{"prettier/prettier":["error",{"endOfLine":"auto"}]}' src` | 0 errors, 1 warning (pre-existing `SidebarGroupLabel` in `app-sidebar.tsx`) |
| `npm run build` (dummy DATABASE_URL and AUTH_SECRET)                           | exit 0                                                                      |

### Slice size

`git diff --shortstat feat/backup-restore...HEAD` at db1781d (code only, before this docs commit): 11 files changed, 1628 insertions, 0 deletions. The `openspec`/`docs` exclusion of the task's numstat gives the same 1628 (the code commits touch neither).

| Unit                             | Added lines |
| -------------------------------- | ----------- |
| 1 ports, registry, registry.test | 321         |
| 2 format, format.test            | 483         |
| 3 export, fakes, tests           | 710         |
| 4 rotation, rotation.test        | 114         |
| Total                            | 1628        |

Design estimate was 830. The slice is over the 1000 budget and over the 1500 pre-approved by D1 (by 128). Without unit 4 the slice is 1514, still over 1500, so cutting unit 4 alone (the cut proposed by `tasks.md`) does not bring it under 1500. Why it cannot shrink: test files hold 969 lines against 659 of production and fakes code because each BK-2, BK-3 and BK-5 scenario has its own case plus triangulation; no test, comment or blank line was removed or compressed. The owner decides: `size:exception` for the slice, or cut at a unit boundary. Status: STOPPED for this decision before task 1.15.

## Slice 1 deviations and notes

- `src/lib/backup/fakes.test.ts` (new, 122 lines) is not listed in `tasks.md`. The fakes are test support code with behavior (sorted paging, recorded calls), so strict TDD asks for their own cases; it is committed with unit 3.
- Empty table paging: the task text says "an empty table none". A reader cannot know a table is empty without asking, so an empty table takes one `page` call that returns zero rows and writes no line. A table of exactly 1000 rows takes two calls (the second returns zero). The 2500-row table takes three calls as specified.
- Extra exports beyond the design list: `schemaTables`, `buildRegistry`, `assertRegistryComplete`, `BACKUP_REGISTRY` (registry); `SNAPSHOT_FORMAT`, `SnapshotFormatError` (with a `check` field), `createBodyHasher`, `ParsedSnapshot` (format); `BackupExportError`, `ExportResult`, `ExportedDocument` (export); `KEEP_COPIES` (rotation). `parseSnapshot` takes the decompressed text and returns `{ header, rows: Map<table, row[]>, footer }`.
- `exportSnapshot` wraps any reader failure in `BackupExportError`: the message names the table and the class of the original error, never its text, so no row content can reach a log (BK-1). The original error is not attached as `cause`.
- `exportSnapshot` fails closed on a `DocumentoRespaldo` row without a string pathname instead of skipping it.
- The registry builder throws on a foreign key that points outside the given set (design only requires cycle detection); the real schema has none.
- `drizzle-orm` typing: `Object.values(schema)` needs a `Record<string, unknown>` cast for the `is(x, PgTable)` type predicate.
- Task 0.2 (owner decisions) is recorded above but its checkbox is left to the orchestrator; tasks 0.x were not assigned to this batch.
- Design open question (`pg_get_serial_sequence` on the partitioned parent) is untouched: proven in task 5.8.

## Slice 1 risks

- Slice size over the pre-approved limit (see above); the PR must not be opened before the owner decides.
- Windows working tree is CRLF: committed files are normalized to LF by git; prettier and eslint were run with `endOfLine: auto`, as required.

## Batch 2: Slice 2, documents and cron route (tasks 2.0 to 2.17)

Branch "feat/backup-restore-2-route" (named by the orchestrator; `tasks.md` says "2-cron"), cut from the tracker c46c2fa (slice 1 merged as PR 186) plus the docs commit 07e9863. Mode: Strict TDD.

### Completed tasks

- [x] 2.0 Branch created from the tracker (name differs from `tasks.md`, see deviations).
- [x] 2.1 Next rule read and recorded (see "Next.js rule applied").
- [x] 2.2 to 2.4 Unit 5 (token-explicit Blob adapter): commit 72c82dd.
- [x] 2.5 to 2.7 Unit 6 (pg reader, deps, env): commit 441d2be.
- [x] 2.8 to 2.10 Unit 7 (document mirror): commit e98ae9d.
- [x] 2.11 to 2.13 Unit 8 (run orchestration): commit a1267b2.
- [x] 2.14 to 2.16 Unit 9 (route, vercel.json, matrix row): commit c87c0f4.
- [ ] 2.17 Gates and measurement done (below); NOT ticked because the slice is over the 1500 pre-approval and the owner decision (`size:exception` or cut) is not recorded. The orchestrator stops before 2.18.
- [ ] 2.18 Not in this batch (the orchestrator pushes and opens the PR).

### Next.js rule applied (task 2.1)

Read `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/route.md`, `.../02-route-segment-config/maxDuration.md` and `01-getting-started/15-route-handlers.md` (Next 16.3.4). Rules applied: a route file exports named HTTP method functions taking a Web `Request` (only `GET` here; Next answers OPTIONS itself); `maxDuration` is route segment config and must be a literal `export const maxDuration = 300;` (no import or computed value); route handlers are not cached by default and `GET` is cached only by an opt-in config such as `dynamic = 'force-static'`, which this route does not use; runtime stays the default `nodejs`. The pattern of `src/app/api/cron/retention/route.ts` (and its test) was mirrored.

### TDD Cycle Evidence

| Task      | Test file                                                                                              | Layer | Safety net                                                | RED                                                                      | GREEN       | TRIANGULATE                                                                                                                                                                                                                                                                              | REFACTOR                                                                                                |
| --------- | ------------------------------------------------------------------------------------------------------ | ----- | --------------------------------------------------------- | ------------------------------------------------------------------------ | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 2.2/2.3   | `src/lib/backup/adapters/blob-backup-store.test.ts`                                                    | Unit  | N/A (new)                                                 | Written first; failed: module not found                                  | 17/17 pass  | put (bytes, offset view, stream, failure), get (200, null, 304), list (3 pages, empty), delete (1200, 500, empty), empty token, source scans                                                                                                                                             | Prettier; one test fixed (a comment matched the `server-only` scan; the scan now matches imports)       |
| 2.5/2.6   | `src/lib/backup/adapters/pg-snapshot-reader.test.ts`, `src/lib/backup/deps.test.ts`, `src/env.test.ts` | Unit  | `env.test.ts` 34/34 before the edit                       | Written first; failed: modules not found, env expectation undefined      | 12 + 5 + 2  | reader: transaction config, now(), migration level (16 and empty), page SQL (single and composite key), 4 hostile identifiers; deps: unset, equal token, wiring, backup token only, production token unset; env: set, unset and empty                                                    | Prettier                                                                                                |
| 2.8/2.9   | `src/lib/backup/mirror.test.ts`, `src/lib/backup/fakes.test.ts`                                        | Unit  | `fakes.test.ts` 8/8 before the edit                       | Written first; failed: module not found (fake source tests failed first) | 20 + 4 pass | copy and delete, present skipped, delete before copy, docs/ only, no empty delete, duplicates, sort, content types, cap 250 and next run, cap with missing and failures, deadline (at and 1 ms before), missing, throw, put failure, delete failure, dry run (counts equal, cancel, cap) | Prettier                                                                                                |
| 2.11/2.12 | `src/lib/backup/run.test.ts`                                                                           | Unit  | N/A (new)                                                 | Written first; failed: module not found                                  | 10/10 pass  | order of calls, result shape, stored object, row count, eighth copy, upload failure, same-day overwrite, export failure, dry run vs real run, no leak                                                                                                                                    | Prettier; `// @vitest-environment node` added (the jsdom `Uint8Array` is not the base of a Node Buffer) |
| 2.14/2.15 | `src/app/api/cron/backup/route.test.ts`, `src/lib/intake/vercel-config.test.ts`                        | Unit  | config 5/5; cron, route-coverage and matrix files 233/233 | Written first; failed: route missing, config 2 failed (3 jobs)           | 31 + 6 pass | 7 header variants, 7 identities, unset secret, dry without bearer, GET only, literal 300, run args, dry variants, counts-only body and log, document failures, not_configured (real and dry), generic 500, failure log, wiring throw; config: four jobs, order                           | Prettier                                                                                                |

### Test Summary

- Tests written or changed: 102 in this slice (blob 17, reader 12, deps 5, fakes +4, mirror 20, run 10, route 31, env +2, config +1), plus 8 cases the existing access matrix now runs for the new route (110 more tests than at the slice 1 close).
- Layers: Unit (all). No Integration or E2E; the real snapshot, store and cron are proven in Phase 3 (owner-run).
- Pure functions created: `mirrorDocuments`, `runBackup`; adapters `createBackupBlobStore` (over a mocked SDK) and `createPgSnapshotRunner` (over a database double).
- Approval tests: none (existing files changed only to add behavior: `env.ts`, `vercel.json`, the matrix, `fakes.ts`, `ports.ts`).

### Work Unit Evidence

| Unit                   | Focused test command and result                                                                                                                                     | Runtime harness                                                                                               | Rollback boundary                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 5 (Blob adapter)       | `DATABASE_URL=postgres://u:p@localhost:5432/x npx vitest run src/lib/backup/adapters/blob-backup-store.test.ts`: 17 passed                                          | Task 3.8 (real store, owner-run)                                                                              | Revert 72c82dd; nothing calls it                                           |
| 6 (reader, deps, env)  | `... npx vitest run src/env.test.ts src/lib/backup/adapters src/lib/backup/deps.test.ts`: 4 files, 70 passed                                                        | Task 3.7 dry run (owner-run)                                                                                  | Revert 441d2be; the env variable is optional                               |
| 7 (mirror)             | `... npx vitest run src/lib/backup/mirror.test.ts src/lib/backup/fakes.test.ts`: 2 files, 32 passed                                                                 | Task 3.8                                                                                                      | Revert e98ae9d                                                             |
| 8 (run)                | `... npx vitest run src/lib/backup/run`: 10 passed                                                                                                                  | Task 3.8                                                                                                      | Revert a1267b2                                                             |
| 9 (route, config, row) | `... npx vitest run src/lib/intake/vercel-config.test.ts src/app/api/cron src/app/route-coverage.test.ts src/app/access-matrix.routes.test.ts`: 8 files, 273 passed | Task 3.7 (owner curl) and 3.9 (Vercel cron list); `npm run build` lists `/api/cron/backup` as a dynamic route | Revert c87c0f4: removes the route and the cron entry; the store may remain |

### Gates

Per unit (G): focused run, `npx next typegen` then `npm run typecheck`, eslint over the touched files with the prettier endOfLine "auto" rule, `npx prettier --check <touched files> --end-of-line auto`: green after each unit.

Slice close (GS), on the branch tip c87c0f4:

| Gate                                                                           | Result                                                                      |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `DATABASE_URL=postgres://u:p@localhost:5432/x npm test`                        | 426 files, 11817 tests passed                                               |
| `npx next typegen` and `npm run typecheck`                                     | exit 0, no errors                                                           |
| `npx eslint --rule '{"prettier/prettier":["error",{"endOfLine":"auto"}]}' src` | 0 errors, 1 warning (pre-existing `SidebarGroupLabel` in `app-sidebar.tsx`) |
| `npm run build` (dummy DATABASE_URL and AUTH_SECRET)                           | exit 0; `/api/cron/backup` listed as a dynamic route                        |

### Slice size

`git diff --shortstat feat/backup-restore...HEAD` at c87c0f4: 21 files changed, 2086 insertions, 5 deletions (includes one line of the docs commit 07e9863). Code only (`-- . ':(exclude)openspec' ':(exclude)docs'`): 20 files, 2085 insertions, 4 deletions = 2089 changed lines. Tests are 1607 added lines, production code 478.

| Unit                                                 | Added | Deleted |
| ---------------------------------------------------- | ----- | ------- |
| 5 blob adapter and test (72c82dd)                    | 334   | 0       |
| 6 reader, deps, env, ports and tests (441d2be)       | 444   | 0       |
| 7 mirror, fakes and tests (e98ae9d)                  | 630   | 2       |
| 8 run and test (a1267b2)                             | 327   | 0       |
| 9 route, test, config, matrix, vercel.json (c87c0f4) | 350   | 2       |

Design estimate was 900; the slice is over the 1000 budget and over the 1500 pre-approved by D1 (by 589). Without unit 9 (the cut `tasks.md` proposes) it is 1737, still over 1500; without units 8 and 9 it is 1410. Why it cannot shrink: the BK-1, BK-2, BK-3, BK-4 and BK-6 scenarios each have their own case plus triangulation (the mirror alone has 20 cases for the cap, deadline, missing, failure and dry-run branches, and the route has a 7-identity matrix and 7 header variants); no test, comment or blank line was removed or compressed. The owner decides: `size:exception` for the slice, or a cut at a unit boundary. Status: STOPPED for this decision before task 2.18 (the orchestrator owns the PR).

## Slice 2 deviations and notes

- Branch name "feat/backup-restore-2-route" instead of "feat/backup-restore-2-cron" (orchestrator's choice).
- `src/lib/backup/ports.ts` (slice 1 file) gained `DocumentSource`, `WithSnapshot` and `BackupDeps`, pure types, committed with unit 6. `src/lib/backup/fakes.ts` gained `createFakeDocumentSource` (4 cases in `fakes.test.ts`), committed with unit 7. Neither is listed in `tasks.md`; the types keep `run.ts` free of `server-only`, and the fake serves the mirror and run tests.
- `deps.ts` returns `{ configured: false }` or `{ configured: true, deps }` (not a thrown error), so the route answers `not_configured` without reading anything (BK-6). A backup token byte-equal to `BLOB_READ_WRITE_TOKEN` is also reported not configured (BK-4, distinct store); the store-id comparison of the design stays in the restore gate (slice 3). A missing production token makes `createVercelBlobStore()` throw, which the route turns into the generic `backup_failed` 500.
- The pg reader is exposed as `createPgSnapshotRunner(db)` returning `withSnapshot(read)`; `runBackup` calls `exportSnapshot` inside it and uploads after the transaction closes (design: put after commit). `snapshotAt` uses `to_char(now() at time zone 'UTC', ...)` so the instant is ISO text whatever the driver does with dates; `migrationLevel` casts `count(*)::int` and `max(created_at)::text`.
- The reader refuses an identifier outside `[A-Za-z_][A-Za-z0-9_]*` (Drizzle quotes without escaping an inner quote): defense in depth over "identifiers only from the registry".
- `get` of the backup adapter passes `useCache: false` so an overwritten same-day key reads as its latest bytes (not in the design; the restore reads it).
- The single counts-only log line is written by the route (`backup.run`), like the retention route; `runBackup` logs nothing and returns counts, and its test asserts nothing is logged and the result holds no row text or pathname. On failure the route logs only `{"event":"backup.failed"}` (no error text).
- Mirror: a failed orphan delete counts one failure per orphan and the copies still run; a source that returns null counts `missing`; in a dry run the source is opened and its stream cancelled so `missing` and `copied` match a real run. Missing and failed documents count against the cap of 200, as the design says (see risks).
- Dry run `rotated` is the number of copies a real run would delete (the key of today is added to the listing).
- `route.test.ts` imports `IDENTITIES` from `@/test/access/matrix-table` for the 7-identity cases; the access matrix itself (`access-matrix.routes.test.ts`) also runs the new row.

## Slice 2 risks

- Slice size 2089 changed lines, over the 1500 pre-approval: the PR must not be opened before the owner decides (see above).
- Permanently missing source documents sort first and each run counts them against the cap of 200 (design rule `copied + missing + failures < 200`). With a few such rows the effect is nil; with 200 or more, no later document would be copied. The first real run (task 3.8) shows `missing`; the owner should explain any non-zero value before relying on the mirror.
- The mirror hands each source stream to the backup `put` as a stream; the real `@vercel/blob` `put` with a `ReadableStream` is proven only by the owner-run first backup (task 3.8), not by the unit tests (SDK mocked).
- The store was connected with the prefix "BACKUP_" instead of created apart (task 0.5): confirm in Vercel that "BLOB_READ_WRITE_TOKEN" still points at the production store. Task 0.4 (usage and limits) is still open.
- Windows working tree is CRLF: git normalizes to LF on commit; prettier and eslint run with `endOfLine: auto`, as required.

## Owner decision: documents missing at the source (2026-11-28)

A read-only query on production found 3 `DocumentoRespaldo` rows. Two were created before 2026-11-14 and have no `HuellaSha256`. They have no blob in any store, because of the store swap of 2026-11-14. The owner approved this handling:

- The first backup reports them as missing at the source. This is a pre-existing finding, not caused by this change.
- The drill passes when two things hold. Every copied document is restored with a matching SHA-256. The restore's missing count equals the backup run's missing count, expected to be 2.
- The thesis declares the finding.
- Deleting the two rows in production was rejected, because it writes to production and leaves an audit trace.

Spec BK-9 and task 6.7 were amended. No code change is needed.

## Release A pre-merge checks (2026-11-28, tracker 92cde11)

- 3.1: the tracker holds slices 1 and 2 (PRs 186 and 187, both merge commits) and contains origin/main 0c3edfb.
- 3.2 and 3.3: sdd-verify scoped to Release A (BK-1 to BK-6, DR-11) returned PASS WITH WARNINGS, with 0 critical findings. Gates: 426 files / 11817 tests, typecheck, eslint (0 errors), build. Safety checks (a) to (g) hold. The native envelope reads `fail` only because BK-7 to BK-9 are pending; see verify-report.md.
- 3.4: the owner confirmed on 2026-11-28, with screenshots:
  - 0.4: usage checked.
  - 0.5: `backup-blob` is private, in CLE1, and a separate store. Its store id is `BACKUP_BLOB_STORE_ID`, different from the production store `justifia-production-blob` in IAD1.
  - 0.6: `BACKUP_BLOB_READ_WRITE_TOKEN` is set, and its connection was set to Production only.

  This resolves verify warning W1 (token distinctness checked by bytes only) for Release A: the two tokens belong to different stores.

## Release A in production (2026-11-28)

| Task | Result |
|---|---|
| 3.5 | The owner gave an explicit yes. PR 189 (`feat/backup-restore` into `main`) was merged as `1e1cab8`. All branches kept |
| 3.6 | The Vercel production deploy of `1e1cab8` succeeded. `https://justifia-blue.vercel.app/login` answers 200, and `GET /api/cron/backup` with no credential answers 401 |
| 3.7 | Replaced: the owner has no access to the `CRON_SECRET` value and the Vercel CLI is not installed. The first run was triggered with the dashboard "Run" button of the cron job, which sends the scheduler credential and cannot add `?dry=1`. A real run only reads production and writes only to `backup-blob`, so the dry run was not needed |
| 3.8 | First real backup, run by the owner from the dashboard on 2026-11-28 18:08:22 (Vercel shows the owner's local time, Managua UTC-6, so 2026-11-29 00:08 UTC). Log: `{"event":"backup.run","dryRun":false,"tables":19,"rows":358,"bytes":9007,"rotated":0,"documents":{"copied":1,"deleted":0,"missing":2,"deferred":0,"failures":0}}`. `missing: 2` are the two pre-2026-11-14 rows with no blob (owner decision, BK-9 amendment). `deferred: 0`, so no repeat was needed. The `backup-blob` store shows the folders `db/` and `docs/`, 145 kB stored and 8 advanced operations. Nothing was written to the production store |
| 3.9 | The owner's screenshot of the Cron Jobs tab shows `/api/cron/backup` active, trigger "At 12:00 PM UTC", next run in 12 h |
| 3.10 | Rollback: revert the merge `1e1cab8` on `main` and redeploy, which removes the route and the cron entry. The backup store and its copies may remain |

The snapshot key uses the UTC date, so this manual run wrote `db/2026-11-29.ndjson.gz`. The scheduled run at 12:00 UTC on 2026-11-29 overwrites the same key, as designed: one copy per day.

## Batch 3: Slice 3, restore script (tasks 4.0 to 4.16)

Branch "feat/backup-restore-3-restore", cut from the tracker fe30c1a (slices 1 and 2 and the Release A evidence merged). Mode: Strict TDD. No database, Neon, Vercel or Blob access of any kind: every test runs over fakes and a recording `sql` double.

### Completed tasks

- [x] 4.0 Branch exists from the tracker tip.
- [x] 4.1 to 4.3 Unit 10 (gate, import boundary): commit 38d1a48.
- [x] 4.4 to 4.6 Unit 11 (ordered chunked load): commit 76bbb54.
- [x] 4.7 to 4.9 Unit 12 (documents and SHA-256): commit dca28e6.
- [x] 4.10 to 4.12 Unit 13 (drill evaluation): commit ea4bf80.
- [x] 4.13 to 4.15 Unit 14 (CLI, package script): commit 81bf890.
- [ ] 4.16 Gates and measurement done (below); NOT ticked because the slice is over the 1500 pre-approval and the owner decision (`size:exception` or cut) is not recorded. The orchestrator stops before 4.17.
- [ ] 4.17 Not in this batch (the orchestrator pushes and opens the PR).

Extra commit, not a task: f681880 "test(signals): allow the backup restore to read the stored fingerprint" (see deviations).

### TDD Cycle Evidence

| Task      | Test file                                                         | Layer | Safety net                                        | RED                                                                  | GREEN       | TRIANGULATE                                                                                                                                                                                                                                                                                                                                                                      | REFACTOR                                                                                      |
| --------- | ----------------------------------------------------------------- | ----- | ------------------------------------------------- | -------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 4.1/4.2   | `restore/gate.test.ts`, `restore/boundary.test.ts`                | Unit  | N/A (new)                                         | Written first; failed: module "./gate" not found, scan found no file | 23 + 5 pass | 19 refusal rows (one violation each, 3 production-endpoint forms, 3 unparseable-token forms, two tokens of one store), valid run, DATABASE_URL unset, order (production endpoint beats the opt-in), no URL/token/store id in any reason; boundary: scanner unit cases (value, side-effect, re-export, dynamic, type-only, commented) plus a non-vacuity probe on `deps.ts`       | Prettier                                                                                      |
| 4.4/4.5   | `restore/load.test.ts`                                            | Unit  | N/A (new)                                         | Written first; failed: module "./load" not found                     | 23 pass     | target checks (matching level, text count, count/last/empty level, both tables, 3 header drifts), one transaction, reverse deletes without the audit table, insert text with and without OVERRIDING, array parameter, chunks 500/500/203, chunk 2, parents before children, setval order, counts, count mismatch rollback, null sequence, hostile names, real registry           | Prettier; the `sql` double moved to `fakes.ts` during unit 14 (tests re-run green: 82 passed) |
| 4.7/4.8   | `restore/documents.test.ts`                                       | Unit  | N/A (new)                                         | Written first; failed: module "./documents" not found                | 9 pass      | verified copy, hash mismatch (pathname only, no digest in the message), unreadable read-back, NULL hash unverified (no read-back), missing object, the drill case (1 verified, 2 missing), empty list, row parsing (3 shapes, fail closed)                                                                                                                                       | Prettier; comment wording                                                                     |
| 4.10/4.11 | `restore/drill.test.ts`                                           | Unit  | N/A (new)                                         | Written first; failed: module "./drill" not found                    | 10 pass     | 3 h 59, 4 h, 4 h 01, 4 h + 1 ms (rounding shows 4), 23 h 59, 24 h, 25 h, restore-only and loss-only failures, invalid instant                                                                                                                                                                                                                                                    | Prettier; test fixture fixed (a default failure instant was outside the loss bound)           |
| 4.13/4.14 | `restore/cli.test.ts`, `fakes.ts` (shared double), `package.json` | Unit  | `fakes.test.ts` and `load.test.ts` 82/82 pre-edit | Written first; failed: module "./cli" not found; script test failed  | 33 pass     | 9 refusal rows (production endpoint, equal URL, opt-in, rows in Solicitud, rows in EventoAuditoria, level, two store rows, checksum) each exit 2 with zero writes; success report; defaults; exceeded bound exit 0; newest key; no leak; 5 argument refusals; empty store; non-gzip; count mismatch; hash mismatch; unexpected error; connection closed; script; entry detection | Prettier; eslint import order auto-fixed in `load.test.ts`                                    |

### Test Summary

- Tests written: 103 (gate 23, boundary 5, load 23, documents 9, drill 10, cli 33). All pass. Full suite: 432 files, 11920 tests (slice 2 close: 426 files, 11817).
- Layers: Unit (all). The real load, the Blob stores, the sequences and the document read-back are proven only by the owner-run round trip (5.8) and the drill (Phase 6).
- Pure functions created: `resolveRestoreGate`, `checkTarget` and `loadSnapshot` (over a narrow `sql` port), `restoreDocuments`, `documentsOf`, `evaluateDrill`, `runRestore` (over injected env, clock, stores and connection), `isCliEntry`.
- Approval tests: none (existing files touched only to share a test double: `fakes.ts`, plus the allow list of the RN-26 exposure scan).

### Work Unit Evidence

| Unit                | Focused test command and result                                                                                                                 | Runtime harness                                                                                                                                                                                                                                                | Rollback boundary                                                                                   |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 10 (gate, boundary) | `DATABASE_URL=postgres://u:p@localhost:5432/x npx vitest run src/lib/backup/restore`: 2 files, 28 passed                                        | N/A: pure gate                                                                                                                                                                                                                                                 | Revert 38d1a48                                                                                      |
| 11 (load)           | `... npx vitest run src/lib/backup/restore`: 3 files, 51 passed                                                                                 | Tasks 5.8 and 6.5 (real Postgres)                                                                                                                                                                                                                              | Revert 76bbb54                                                                                      |
| 12 (documents)      | `... npx vitest run src/lib/backup/restore`: 4 files, 60 passed                                                                                 | Tasks 5.8 and 6.5 (real stores)                                                                                                                                                                                                                                | Revert dca28e6 (and f681880)                                                                        |
| 13 (drill)          | `... npx vitest run src/lib/backup/restore/drill`: 10 passed                                                                                    | Task 6.7                                                                                                                                                                                                                                                       | Revert ea4bf80                                                                                      |
| 14 (cli)            | `... npx vitest run src/lib/backup`: 16 files, 237 passed. `env -i ... npx tsx src/lib/backup/restore/cli.ts` with an EMPTY environment: exit 2 | The tsx entry loads (alias resolution, registry, schema, no `server-only`) and refuses at the gate with `target-url-missing`, before any store or database call (the environment was emptied with `env -i`, so no variable could reach it). Real run: task 6.5 | Revert 81bf890: the script and the shared double disappear (`load.test.ts` returns to its own copy) |

### Gates

Per unit (G): focused run, `npx next typegen` then `npm run typecheck`, eslint over `src/lib/backup/restore` with the prettier endOfLine "auto" rule, `npx prettier --check ... --end-of-line auto`: green after each unit.

Slice close (GS), on the branch tip f681880:

| Gate                                                                           | Result                                                                      |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `DATABASE_URL=postgres://u:p@localhost:5432/x npm test`                        | 432 files, 11920 tests passed (a first run found 1 failure, see deviations) |
| `npx next typegen` and `npm run typecheck`                                     | exit 0, no errors                                                           |
| `npx eslint --rule '{"prettier/prettier":["error",{"endOfLine":"auto"}]}' src` | 0 errors, 1 warning (pre-existing `SidebarGroupLabel` in `app-sidebar.tsx`) |
| `npm run build` (dummy DATABASE_URL and AUTH_SECRET)                           | exit 0                                                                      |

### Slice size

`git diff --shortstat feat/backup-restore...HEAD -- . ':(exclude)openspec'` at f681880: 14 files changed, 2377 insertions, 1 deletion = 2378 changed lines (code only: test files 1497, production code and the shared double 876, plus 5 changed lines in the RN-26 scan). Per commit (insertions, deletions):

| Unit                                                         | Added | Deleted |
| ------------------------------------------------------------ | ----- | ------- |
| 10 gate, boundary, tests (38d1a48)                           | 533   | 0       |
| 11 load and test (76bbb54)                                   | 543   | 0       |
| 12 documents and test (dca28e6)                              | 295   | 0       |
| 13 drill and test (ea4bf80)                                  | 168   | 0       |
| 14 cli, test, package.json, shared double in fakes (81bf890) | 917   | 83      |
| RN-26 scan allow list (f681880)                              | 4     | 1       |

Design estimate was 880; the slice is over the 1000 budget and over the 1500 pre-approved by D1 (by 878). Without unit 14 (the cut `tasks.md` proposes) it is 1544, still over 1500 by 44 (units 10 to 13 plus the RN-26 allow list); unit 14 alone nets 834 lines. Why it cannot shrink: test files hold 1497 lines against 876 of production because each BK-7 refusal, BK-8 scenario and BK-9 bound has its own case plus triangulation (the CLI alone has a 9-row refusal table, 3 failure paths and the argument cases); no test, comment or blank line was removed or compressed. The owner decides: `size:exception` for the slice, or move unit 14 to "feat/backup-restore-3b-cli". Status: STOPPED for this decision before task 4.17 (the orchestrator owns the PR).

## Slice 3 deviations and notes

- Extra gate refusal `production-token-missing`: with `BLOB_READ_WRITE_TOKEN` unset the restore store cannot be told apart from the production store, so the gate fails closed instead of skipping the comparison. It is not in the BK-7 table; the drill (task 6.4) sets that variable anyway.
- Extra refusals `tables-differ` (the snapshot header tables must equal the registry of the code, in order), `no-snapshot`, `snapshot-unreadable`, `snapshot-invalid` and `invalid-arguments`. All exit 2 and write nothing.
- Rows are sent as ONE ARRAY parameter (`$1::jsonb` with `[...rows]`), not as a pre-encoded JSON string. Read in `node_modules/postgres/src/types.js` and `connection.js`: postgres.js describes the statement, learns the parameter is jsonb (3802) and applies `JSON.stringify` to the value; a string would reach the server as a JSON string scalar and `jsonb_populate_recordset` would fail. A test pins the array. The SQL text is the one of tasks.md.
- `setval` returns NULL for a sequence that does not exist instead of failing; the load throws a `sequence` mismatch naming the table (rolled back). `pg_get_serial_sequence` on the partitioned `EventoAuditoria` parent is still the design's open question: task 5.8 proves it.
- The boundary test is transitive: it scans every non-test file under `restore/` and every module they import at runtime (`@/` and relative imports, type-only imports skipped) for `server-only`, `@/env` and `@/db`. It also proves itself non-vacuous by scanning `deps.ts`, which does import all three.
- Documents are restored after the database transaction commits. A document hash failure therefore exits 1 with the database already restored and verified; the report names the pathname. Documents missing in the backup store are counted and never fail the run (D5).
- Report shape: `ok`, `snapshotAt`, `phasesMs` (download, verify, load, documents, total), `tables`, `documents` (restored, verified, unverified, missing), `instants` (drillStart, failureAt, end) and `drill` (restoreHours, lossHours, restoreMet, lossMet, met). Failure reports carry `check`, `subject` (a table or a pathname), `reason` (refusals: fixed text), `errorClass` and `code` (unexpected errors: class and SQLSTATE only) and the phases completed. `evaluateDrill` returns `restoreMet` and `lossMet` besides the task's three fields, so the failed bound is read from the report (task 6.7). A verified restore whose bound is exceeded exits 0 with `drill.met` false: the verdict is the report's, not the exit code's.
- The drill comparison of the 2026-11-28 amendment is read from `documents`: every copied document is `verified` (or `unverified` if it has no hash) and `missing` must equal the backup run's missing (2). No extra flag was added.
- The newest `db/YYYY-MM-DD.ndjson.gz` key is restored; there is no `--snapshot` flag.
- No environment file is loaded by the CLI (no `dotenv`): the owner sets the shell variables, and the guards read only those.
- The shared recording `sql` double lives in `src/lib/backup/fakes.ts` (+88 lines) and `restore/load.test.ts` imports it (-83 lines), both inside the unit 14 commit, so that commit lists 5 files and not the 3 of task 4.15. Net effect: no duplicated double.
- RN-26 exposure scan (`src/lib/signals/fingerprint-exposure.test.ts`): the full run failed once because `restore/documents.ts` names `HuellaSha256` (it must, to compare the stored digest). The scan's allow list was extended with that one file, in its own commit f681880, because unit 12 was already committed. The restore never prints the digest (a test asserts the failure message holds neither digest). The orchestrator and verify should confirm that widening this guard is acceptable.
- Sanity run: `env -i ... npx tsx src/lib/backup/restore/cli.ts` (empty environment) printed `target-url-missing` and exited 2, proving the entry loads under tsx. It touched no database, store or network, and no restore variable was set.

## Slice 3 risks

- Slice size 2378 changed lines, over the 1500 pre-approval: the PR must not be opened before the owner decides (see above).
- Not provable by unit tests: the real `INSERT ... SELECT * FROM jsonb_populate_recordset`, `OVERRIDING SYSTEM VALUE` and `setval` against Postgres (including the partitioned `EventoAuditoria` parent and its identity), the statement-level append-only triggers during the load, and the Blob read-back of a streamed `put`. Task 5.8 (round trip) must run before the drill; any failure there is fixed in slice 3 or 4.
- The snapshot is parsed into JavaScript values and the rows re-encoded for the insert. Integers above 2^53 or numerics with more than 15 significant digits would lose precision. The schema has none (ids are bigint counters); the round trip compares counts only, not row bytes.
- The whole snapshot is held in memory (the first real backup is 9007 bytes gzipped); fine for the thesis, not for a large database.
- The restore store is not checked for emptiness: a `put` overwrites an object with the same pathname. The runbook should say to use a fresh store.
- The load deletes every row of every non-audit table of the target before inserting (the seed rows of the migration). That is by design but is destructive: the guards (production endpoint, `/prod/i`, opt-in, equal URL, empty `Solicitud` and `EventoAuditoria`) are the only protection, and the target URL is whatever the owner exports in `RESTORE_DATABASE_URL`.

### Environment and usage for the drill (owner)

Variables, all exported in the shell session (no env file is read):

| Variable                        | Value                                                                     |
| ------------------------------- | ------------------------------------------------------------------------- |
| `RESTORE_DATABASE_URL`          | The drill database (empty, migrated with `npm run db:migrate`)            |
| `RESTORE_ALLOW_WRITES`          | `1`                                                                       |
| `BACKUP_BLOB_READ_WRITE_TOKEN`  | Token of the backup store (read only by the restore)                      |
| `RESTORE_BLOB_READ_WRITE_TOKEN` | Token of a separate, private restore store                                |
| `BLOB_READ_WRITE_TOKEN`         | Production token, read ONLY to prove the restore store differs (required) |
| `DATABASE_URL`                  | Optional: the application URL, read ONLY to refuse an equal target        |

Command: `npm run backup:restore -- --drill-start <ISO instant> --failure-at <ISO instant>` (both optional, default the run start; ISO with a time, for example `2026-11-30T14:00:00Z`). Output: one JSON report on stdout. Exit 0 restored and verified (read `drill.met`), 1 failed after the guards (count, hash, sequence or unexpected error; the database transaction rolls back, a document failure leaves the committed database), 2 refused before any write (the `check` field names the guard). The drill passes when exit is 0, `drill.met` is true, `documents.verified` plus `documents.unverified` equals the backup run's copied count (1) and `documents.missing` equals the backup run's missing (2).

## Batch 4: Slice 4, round trip, runbook, roadmap (tasks 5.0 to 5.6 and 5.9)

Branch "feat/backup-restore-4-drill", cut from the tracker 44b0b7e (slices 1 to 3 merged; slices 1 and 2 in production as Release A). Mode: Strict TDD. No database, Neon, Vercel or Blob access of any kind: the integration suite was only collected and skipped (no `INTEGRATION_*` variable was set), and its gate is unit-tested.

### Completed tasks

- [x] 5.0 Branch exists from the tracker tip.
- [x] 5.1 and 5.2 Unit 15 (round-trip suite, gate and its unit test): commit 7fbf339.
- [x] 5.3 to 5.6 Unit 16 (runbook, setup notes, roadmap row and note): commit 8ed2a0e.
- [x] 5.9 Gates and measurement done (below); 750 counted lines, under the 1000 budget.
- [ ] 5.7 and 5.8 Not in this batch: owner-gated runs against two disposable databases (the orchestrator coordinates them).
- [ ] 5.10 Not in this batch (the orchestrator pushes and opens the PR).

### TDD Cycle Evidence

| Task    | Test file                                                                                    | Layer              | Safety net | RED                                                                                | GREEN                                                                                                        | TRIANGULATE                                                                                                                                                                                                                                                                                      | REFACTOR                                         |
| ------- | -------------------------------------------------------------------------------------------- | ------------------ | ---------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| 5.1/5.2 | `src/lib/backup/integration/round-trip-gate.test.ts` (gate of the suite)                     | Unit               | N/A (new)  | Written first; failed: module "./round-trip-gate" not found                        | 23/23 pass                                                                                                   | skip (empty env, source skipped, target unset, empty target), source refusal with and without reason, 6 target refusal rows (production endpoint, its pooler form, application URL, production-looking name, not a URL, writes not allowed) each naming the check and never a URL, same database (same URL, other credentials, pooler host) refused, another database on the same server accepted, valid pair accepted by the restore gate, three distinct placeholder store ids and no real token read | Prettier                                         |
| 5.1/5.2 | `src/lib/backup/integration/round-trip.integration.test.ts` (tests only, Postgres, owner-run) | Integration `[PG]` | N/A (new)  | The suite is the test; it cannot fail or pass without two databases (task 5.8)     | Not executable here: typecheck and eslint pass, and `npm run test:integration -- round-trip` without any `INTEGRATION_*` variable reports "1 skipped (1) file, 41 tests skipped". The real pass is task 5.8   | 41 cases: export and restore exit 0 (the real `runBackup` and the real `runRestore`), seeded tables not empty, one row-by-row digest per table (19 tables, `EventoAuditoria` included), one identity case per identity table (15), a fresh `Facultad` and a fresh `EventoAuditoria` row above the maximum, documents (1 verified, 1 unverified, restore missing equals backup missing), second restore refused with `target-not-empty` and no write, one consistent snapshot under concurrent inserts | Prettier; one redundant filter in an assertion removed |

### Test Summary

- Tests written: 23 unit tests (gate) and 41 Postgres cases (skipped without the environment). Full suite: 433 files, 11943 tests passed (slice 3 close: 432 files, 11920; +1 file, +23 tests).
- Layers: Unit (23), Integration `[PG]` (41, owner-run).
- Pure functions created: `resolveRoundTripGate`.
- Approval tests: none (no existing code file changed; docs only changed otherwise).

### Work Unit Evidence

| Unit                    | Focused test command and result                                                                                                                                            | Runtime harness                                                                                                                                                                | Rollback boundary                                             |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| 15 (round-trip suite)   | `DATABASE_URL=postgres://u:p@localhost:5432/x npx vitest run src/lib/backup/integration`: 1 file, 23 passed. `env -u DATABASE_URL npm run test:integration -- round-trip`: 1 file skipped, 41 tests skipped | Task 5.8 (owner-run, two disposable databases). Not run here by rule: no database access                                                                                         | Revert 7fbf339 (three new files, nothing imports them)        |
| 16 (runbook, setup, roadmap) | `npx prettier --check docs/restore-runbook.md docs/setup-local.md --end-of-line auto`: pass. `docs/roadmap.md`: prettier output differs from the file in 42 lines before and after (baseline of main); the new row and the reworded note are byte-identical to prettier's output | Task 6.5 follows the runbook                                                                                                                                                  | Revert 8ed2a0e (docs only)                                    |

### Gates

Per unit (G): focused run, `npx next typegen` then `npm run typecheck`, eslint and `prettier --check ... --end-of-line auto` over the touched files: green.

Slice close (GS), on the branch tip 8ed2a0e:

| Gate                                                                           | Result                                                                      |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `DATABASE_URL=postgres://u:p@localhost:5432/x npm test`                        | 433 files, 11943 tests passed                                               |
| `npx next typegen` and `npm run typecheck`                                     | exit 0, no errors                                                           |
| `npx eslint --rule '{"prettier/prettier":["error",{"endOfLine":"auto"}]}' src` | 0 errors, 1 warning (pre-existing `SidebarGroupLabel` in `app-sidebar.tsx`) |
| `DATABASE_URL=... AUTH_SECRET=... npm run build`                               | exit 0                                                                      |
| `npm run test:integration -- round-trip` with no integration environment       | 1 file skipped, 41 tests skipped                                            |

### Slice size

`git diff --shortstat feat/backup-restore...HEAD -- . ':(exclude)openspec'` at 8ed2a0e: 6 files changed, 1098 insertions, 2 deletions. Counted (`-- . ':(exclude)openspec' ':(exclude)docs'`): 3 files, 750 insertions, 0 deletions. Design estimate was 160 counted (+170 docs); the budget is 1000, so no owner decision is needed.

| Commit                                  | Added | Deleted |
| --------------------------------------- | ----- | ------- |
| 15 suite, gate, gate test (7fbf339)     | 750   | 0       |
| 16 runbook, setup notes, roadmap (8ed2a0e, docs) | 348   | 2       |

Counted lines: suite 418, gate 109, gate test 223. The suite is larger than the design figure because it covers more than the two scenarios of the task text (see deviations); no test, comment or blank line was removed or compressed.

## Slice 4 deviations and notes

- Unit 15 lists three files, not the suite only (task 5.2): `round-trip-gate.ts` and `round-trip-gate.test.ts` were added. The suite needs a decision on TWO databases (the source from the existing `INTEGRATION_*` gate, the target through `resolveRestoreGate`), and a target that could be the source or the production endpoint would make the restore delete real data. That decision is pure logic, so it lives in a gate with its own RED/GREEN unit test in the default run, as `resolveIntegrationGate` does for the source.
- The gate refuses a target equal to the source (same URL, or the same host and database with other credentials or through the `-pooler` host) with the check `same-database`, which `resolveRestoreGate` does not cover. A target set with the source skipped, or no target with the source set, skips (the other integration suites keep running with the source alone). Placeholder Blob tokens (`vercel_blob_rw_roundtrip..._placeholder`) feed the restore gate; no real token is read or needed, since both stores are in-memory fakes.
- The suite drives the REAL `runBackup` (with `createPgSnapshotRunner(db)` and fake stores) and the REAL `runRestore` (real gate, newest-snapshot choice, footer check, migration level, emptiness, load and document restore), not only the pieces. The drill rule of the 2026-11-28 amendment is therefore exercised end to end: one document with no digest (unverified), one with a digest (verified), one missing at the source (restore `missing` equals the backup run's `missing`).
- Row equality: per table, `count(*)` and `md5(string_agg(to_jsonb(t)::text order by <primary key>))` on both databases, inside a transaction with `TimeZone` pinned to UTC so both print the same instants. A restore that changed any value, a numeric scale or a timestamp would fail it.
- The consistency case (task 5.1) plants a student and a draft in other connections right before `Solicitud` is read through a wrapper of the real reader (the parent `Usuario` is already read). A read-committed export would then hold a draft whose student it never read; the repeatable-read snapshot holds neither, and the case also checks that no `Solicitud` row lacks its student and no `DocumentoRespaldo` row lacks its request.
- The target is single use: the restore loads `EventoAuditoria` (cannot be emptied), so a second restore into the same target is refused. One case relies on that on purpose (`target-not-empty`, with the document store and every table digest unchanged). A repeat run needs a fresh target; the suite header and the runbook say so.
- The source keeps its audit rows and the catalog rows they pin (append-only), like every integration suite. `fixtures.cleanup()` removes the rest.
- Task 5.4 names the restore variables in `docs/setup-local.md` as a new section 2.5 (names only) and does not add a row to the section 2.3 variable table: a longer first cell would have made prettier realign every row of that table (10 changed lines for nothing).
- Roadmap: the table has no "migration" column; the "No" of task 5.5 went to the "Prototipo" column, like every other row without a prototype. The new row and the reworded note are byte-identical to what prettier emits for them, so the 42 lines that already differ on main are the same 42 after the change.
- The runbook's pass rule keeps the task's wording (restored equals the documents the backup copied) and adds that `copied` is per run: the first run copied 1 and later runs report 0 (they copy only what is missing), so the standing figure is the object count under `docs/` in `backup-blob`. The `missing` figure is reported by every run (2).
- Both commits were made with `engram` removed from PATH; no `.engram` path and no `Co-Authored-By` line was committed.

## Slice 4 risks

- The suite has never run: it is typechecked and linted only. A first real run (task 5.8) can fail for reasons only a database shows: the real `INSERT ... SELECT * FROM jsonb_populate_recordset` and `OVERRIDING SYSTEM VALUE` on the partitioned `EventoAuditoria` parent, `pg_get_serial_sequence` on it, the parameter encoding of the row array, a generated column or a trigger that rewrites rows on insert (the digest comparison would show it), and `to_jsonb` text differences on the same value. Any failure is a finding of the round trip: fix it in this slice (or slice 3) and repeat the run.
- The digest compares `to_jsonb` of the stored rows, so a precision loss in the JavaScript step (integers above 2^53, long numerics; slice 3 risk) would show as a digest mismatch. The schema has none.
- The suite seeds rows with the fixtures, so each source run leaves audit rows and catalog rows on the disposable source (append-only). Use a disposable source and a fresh target each time.
- The mirror cap (200 per run, missing documents counted against it) could starve the two seeded documents only if the source already holds about 200 documents missing at the store; the suite asserts `deferred` 0 and `copied` 2 and would say so.
- Windows working tree is CRLF: git normalizes to LF on commit; prettier and eslint run with `endOfLine: auto`.

### Environment and command for task 5.8 (owner)

Exported in the shell session (names only; no env file is read; never printed back):

| Variable                           | Value                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------- |
| `INTEGRATION_DATABASE_URL`         | Disposable SOURCE database, fully migrated (not production, not the drill DB)   |
| `INTEGRATION_ALLOW_WRITES`         | `1`                                                                             |
| `INTEGRATION_RESTORE_DATABASE_URL` | EMPTY, fully migrated TARGET (a different database; single use)                 |

Command: `npm run test:integration -- round-trip`. The suite fails loudly (refuses) when either URL is the production endpoint, when the target equals the source or the application database, or when `INTEGRATION_ALLOW_WRITES` is not `1`. Expected result: 1 file, 41 tests passed. Record the date, the commit and the counts in task 5.8.

## Round trip on real Postgres (tasks 5.7 and 5.8, 2026-11-28, branch feat/backup-restore-4-drill at 167d460)

The owner gave an explicit yes to five commands. The orchestrator ran them, checking the host before each one (not `ep-orange-math`, not a pooler). No URL or password was printed.

| # | Command | Result |
|---|---|---|
| 1 | `npx neonctl projects create --name justifia-restore-drill --region-id aws-us-east-2 --org-id org-bitter-shape-05875699 --pg-version 18` | Project `lingering-frog-91671374`, aws-us-east-2, Postgres 18, in the org of the production project (free plan). Its default database `neondb` stays empty for the drill |
| 2 and 3 | `npx neonctl databases create --name rt_source` and `--name rt_target` | Databases `rt_source` and `rt_target` (owner `neondb_owner`) on endpoint `ep-muddy-lab-bdmubl2k` |
| 4 | `npm run db:migrate` on `rt_source` and on `rt_target` (direct URL) | 18 migrations each. Read-only check: `Solicitud` 0 and `EventoAuditoria` 0 in both |
| 5 | `npm run test:integration -- round-trip`, with `INTEGRATION_DATABASE_URL` = `rt_source`, `INTEGRATION_ALLOW_WRITES=1` and `INTEGRATION_RESTORE_DATABASE_URL` = `rt_target` | 1 file, 41 of 41 tests passed on the first run (47.9 s) |

What the passing run settles: `INSERT ... OVERRIDING SYSTEM VALUE` through `jsonb_populate_recordset` works, including the partitioned `EventoAuditoria`. So do the identity reset (`setval` on the partitioned parent) and the jsonb array parameter encoding. The suite also confirmed four behaviours: rows are byte-equal per table, the snapshot is consistent under concurrent inserts, a second restore is refused as `target-not-empty`, and documents missing at the source show up as restore `missing`. The `[PG]` scenarios of BK-2 and BK-8 are covered. `rt_target` is now used and cannot be emptied; the drill uses `neondb`.

## Restore drill on the real chain (Phase 6, 2026-11-29, tracker ea57c06): RNF-08 met

| Task | Result |
|---|---|
| 6.0 | Slices 1 to 4 merged into the tracker. The owner's local checkout is the worktree `C:\justifia-worktrees\p1` on `feat/backup-restore` at ea57c06. One production backup exists: snapshot instant 2026-11-29T00:08:22.027Z, from the first manual run |
| 6.1 | Drill start D = 2026-11-29T01:22:00Z, the moment the owner said to run the drill. Failure instant F = D |
| 6.2 | The drill project was created earlier with the owner's yes (see "Round trip on real Postgres"): `justifia-restore-drill` (`lingering-frog-91671374`, aws-us-east-2, Postgres 18), database `neondb` on endpoint `ep-muddy-lab-bdmubl2k` |
| 6.3 | First attempt at 01:3x UTC. `neondb` had not been migrated, and the CLI stopped with `check: unexpected`, `PostgresError 42P01` (undefined table) on the empty-target check: download 729 ms, total 2371 ms, exit 1, nothing written. With the owner's yes, `npm run db:migrate` ran on `neondb` (host asserted `ep-muddy-lab`). Read-only check at 01:34:41Z: 18 migrations, `Solicitud` 0, `EventoAuditoria` 0 |
| 6.4 | The owner created the private restore store `restore-drill`, not connected to the project (store `tdYFFXdSO7cNylcs`). The local helper `.st-local/drill.mjs` (git-excluded) read the three Blob tokens without echoing them and fetched the drill URL with neonctl. It reported three distinct stores: backup `T4bTecjWIJ39CRTP` (`backup-blob`), production `eCrxmfZia3bvSFl7` (`justifia-production-blob`) and restore `tdYFFXdSO7cNylcs`. The orchestrator never saw a token |
| 6.5 | Second run, started by the owner: exit 0, `ok: true`. Report saved in `.st-local/evidence/drill-report.json` |
| 6.6 | See the evidence below |
| 6.7 | RNF-08 met (see the evaluation below) |
| 6.8 | The helper passes tokens only to its child process. Nothing is exported in the owner's shell, so nothing is left to clear. The drill project and the restore store stay until the archive; deleting them needs the owner's yes |

### Evidence (report of the second run)

- **Instants:** snapshot 2026-11-29T00:08:22.027Z, drill start and failure 2026-11-29T01:22:00Z, end 2026-11-29T01:35:56.288Z.
- **Phases (ms):** download 678, verify 1016, load 7335, documents 1756. The CLI total is 10785 ms, about 11 s.
- **Tables:** 19 restored.

  | Table | Rows | Table | Rows |
  |---|---|---|---|
  | Facultad | 6 | DocumentoDatoManual | 0 |
  | Carrera | 17 | ExtraccionDocumento | 3 |
  | Asignatura | 3 | Remision | 0 |
  | ParametroNormativo | 9 | ReporteInasistencia | 0 |
  | Rol | 5 | Escalamiento | 0 |
  | Usuario | 12 | SolicitudAsignatura | 3 |
  | Grupo | 4 | SolicitudRevision | 0 |
  | Inscripcion | 1 | SolicitudDecision | 0 |
  | Solicitud | 3 | EventoAuditoria | 289 |
  | DocumentoRespaldo | 3 | | |

  The total is 358 rows, equal to the backup run's 358 and to the footer, which the CLI verified before writing. An independent read-only count by the orchestrator on `neondb` also gives 358 rows (public tables, partition parents only).
- **Documents:** restored 1, verified 1 (SHA-256 equal to `HuellaSha256`), unverified 0, missing 2. `DocumentoRespaldo` holds 3 rows, 1 of them with a hash.

### RNF-08 evaluation

| Criterion | Bound | Measured | Result |
|---|---|---|---|
| Restore time: end minus drill start, manual steps included | at most 4 h | 13 min 56 s (0.23 h) | Met |
| Data loss: failure instant minus snapshot instant | at most 24 h | 1 h 14 min (1.23 h) | Met |
| Rows equal to the backup footer | equal | 358 = 358 | Met |
| Copied documents restored with a matching hash | all | 1 of 1 | Met |
| Restore missing equal to the backup run missing (BK-9 amendment) | equal | 2 = 2 | Met |

**Verdict: RNF-08 met** (`drill.met: true`).

The two missing documents are a pre-existing finding: they are rows from before 2026-11-14 with no blob in any store. The 13 min 56 s include the first failed attempt and the migration of `neondb`; the restore command itself took 11 s.

Follow-up, not needed for RNF-08: the gate should report a target without migrations as a named refusal (for example `target-not-migrated`) instead of `unexpected` 42P01.

## Release B and close-out (2026-11-29)

- 7.4 (owner's explicit yes, 2026-11-29): PR 195 `feat/backup-restore` into `main` merged as d5c5d90. Scope: slices 3 and 4 (restore script, round trip suite, runbook, setup notes, roadmap row); no migration, no schema change, no runtime change. All branches kept.
- 7.5: Vercel production deploy of d5c5d90 reported "success"; `https://justifia-blue.vercel.app/login` answers 200; `GET /api/cron/backup` without a credential answers 401.
- 7.6 pending (not ticked): the first automatic run is due 2026-11-29 12:00 UTC. The owner reports the new `db/` key and the actual run time later; this is the input to the Chapter V jitter note (see `archive-report.md`).
- Final-state facts for the close, from the launch prompt of the archive phase: full verify (7.1 to 7.3, PR 194) PASS WITH WARNINGS, 0 critical; drill (Phase 6, PR 193) RNF-08 met; Release A (PR 189, 1e1cab8) first backup 2026-11-29 00:08 UTC.
- Archived on 2026-11-29 with 7.6 and 8.5 to 8.7 still open; the reason is recorded in `archive-report.md`.
