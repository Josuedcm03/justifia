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

## Deviations and notes

- `src/lib/backup/fakes.test.ts` (new, 122 lines) is not listed in `tasks.md`. The fakes are test support code with behavior (sorted paging, recorded calls), so strict TDD asks for their own cases; it is committed with unit 3.
- Empty table paging: the task text says "an empty table none". A reader cannot know a table is empty without asking, so an empty table takes one `page` call that returns zero rows and writes no line. A table of exactly 1000 rows takes two calls (the second returns zero). The 2500-row table takes three calls as specified.
- Extra exports beyond the design list: `schemaTables`, `buildRegistry`, `assertRegistryComplete`, `BACKUP_REGISTRY` (registry); `SNAPSHOT_FORMAT`, `SnapshotFormatError` (with a `check` field), `createBodyHasher`, `ParsedSnapshot` (format); `BackupExportError`, `ExportResult`, `ExportedDocument` (export); `KEEP_COPIES` (rotation). `parseSnapshot` takes the decompressed text and returns `{ header, rows: Map<table, row[]>, footer }`.
- `exportSnapshot` wraps any reader failure in `BackupExportError`: the message names the table and the class of the original error, never its text, so no row content can reach a log (BK-1). The original error is not attached as `cause`.
- `exportSnapshot` fails closed on a `DocumentoRespaldo` row without a string pathname instead of skipping it.
- The registry builder throws on a foreign key that points outside the given set (design only requires cycle detection); the real schema has none.
- `drizzle-orm` typing: `Object.values(schema)` needs a `Record<string, unknown>` cast for the `is(x, PgTable)` type predicate.
- Task 0.2 (owner decisions) is recorded above but its checkbox is left to the orchestrator; tasks 0.x were not assigned to this batch.
- Design open question (`pg_get_serial_sequence` on the partitioned parent) is untouched: proven in task 5.8.

## Risks

- Slice size over the pre-approved limit (see above); the PR must not be opened before the owner decides.
- Windows working tree is CRLF: committed files are normalized to LF by git; prettier and eslint were run with `endOfLine: auto`, as required.
