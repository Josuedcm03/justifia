```yaml
schema: gentle-ai.verify-result/v1
evidence_revision: sha256:844a0b4750aeb8e3f96b1a14703cb6ba9ac1bb7e8935b97022f2221434614984
verdict: fail
blockers: 0
critical_findings: 0
requirements: 6/10
scenarios: 18/28
test_command: DATABASE_URL=postgres://u:p@localhost:5432/x npm test
test_exit_code: 0
test_output_hash: sha256:d1a903dc21dba530b98c26b2b4707eaac7dbc7fe5c306ecff47c98b49abf32da
build_command: DATABASE_URL=postgres://u:p@localhost:5432/x AUTH_SECRET=throwaway-build-secret-0123456789abcdef npm run build
build_exit_code: 0
build_output_hash: sha256:fe38348f230579899d0440ec5ae811e4721137eb5d1ec389b873b0c8efbc70af
```

## Verification Report

**Change**: backup-restore (RNF-08)
**Version**: N/A (new capability `data-backup` plus MODIFIED DR-11 of `data-retention`)
**Mode**: Strict TDD (vitest)
**Scope**: PARTIAL, Release A only: slices 1 and 2 (BK-1 to BK-6, DR-11) on the tracker tip `feat/backup-restore` at `92cde11`. BK-7, BK-8 and BK-9 belong to slices 3 and 4 and are reported as PENDING, not as failures. Artifact store: hybrid.
**Date**: 2026-11-28

**Envelope counts**: the specs hold 10 requirements (BK-1..BK-9, DR-11) and 28 scenarios. `requirements: 6/10` counts BK-1, BK-3, BK-4, BK-5, BK-6 and DR-11 as complete; BK-2 is incomplete only because of its owner-run `[PG]` scenario; BK-7..BK-9 are pending. `scenarios: 18/28` counts 18 scenarios covered by a passing test; 1 is `[PG]` owner-run in the Release A scope (deferred to S4) and 9 are in the pending slices.

**Envelope note**: the native validator admits `verdict: pass_with_warnings` only when every requirement and scenario is complete, so a partial verification of the whole change must carry `verdict: fail`, which is persistable and not archive-ready. That machine value reflects the pending slices 3 and 4 only (`blockers: 0`, `critical_findings: 0`, no failing or untested scenario). The verdict for the requested Release A scope (BK-1 to BK-6, DR-11) is **PASS WITH WARNINGS**, stated in the sections below. Archive readiness requires the whole-change verification of task 7.2.

### Verdict

**PASS WITH WARNINGS** for the Release A scope (BK-1 to BK-6, DR-11). No CRITICAL finding. All four gates are green and every production-safety check (a) to (g) holds. The warnings concern owner-run proof and one distinctness check weaker than designed; none blocks the Release A merge.

### Completeness

| Metric | Value |
|--------|-------|
| Tasks in scope (Phase 1 and Phase 2: 1.0 to 1.15, 2.0 to 2.18) | 35 |
| Tasks in scope checked | 35 |
| Tasks in scope unchecked | 0 |
| Phase 0 tasks checked | 5 of 6 (0.1 unticked, see W3) |
| Phase 3 tasks (3.1 to 3.10) | 3.2 and 3.3 are this run; 3.1 evidenced below but unticked; 3.4 to 3.10 are owner or merge steps, pending |
| Phases 4 to 8 (S3, S4, drill, Release B, archive) | Pending by design, not counted as failures |

Task 3.1 evidence: `git merge-base --is-ancestor origin/main HEAD` succeeded after `git fetch origin main` (origin/main `0c3edfb`, tracker `92cde11`): the tracker contains origin/main.

### Build and Tests Execution

| Gate | Command | Result |
|------|---------|--------|
| Tests | `DATABASE_URL=postgres://u:p@localhost:5432/x npm test` | exit 0; 426 files passed (426); 11817 tests passed (11817); 0 failed, 0 skipped; duration 299 s |
| Typegen and typecheck | `npx next typegen`, then `npm run typecheck` | exit 0 and exit 0, no errors |
| Lint | `npx eslint --rule '{"prettier/prettier":["error",{"endOfLine":"auto"}]}' src` | exit 0; 0 errors, 1 warning (pre-existing `SidebarGroupLabel` unused in `src/components/app-sidebar.tsx`) |
| Build | `DATABASE_URL=postgres://u:p@localhost:5432/x AUTH_SECRET=throwaway-build-secret-0123456789abcdef npm run build` | exit 0; `/api/cron/backup` listed as dynamic, next to the three existing crons |

Counts match the slice 2 close recorded in `apply-progress.md` (426 files, 11817 tests). Focused re-run of the change scope (`src/lib/backup`, `src/app/api/cron/backup`, `vercel-config.test.ts`, `env.test.ts`, `route-coverage.test.ts`, `access-matrix.routes.test.ts`): 15 files, 369 tests passed. `.vitest/json/output.json` was not rewritten (git status clean apart from untracked `.engram/chunks`).

**Coverage**: not available (no `@vitest/coverage-v8` installed). Reported as skipped, not as a failure.

### TDD Compliance

| Check | Result | Details |
|-------|--------|---------|
| TDD evidence reported | ✅ | "TDD Cycle Evidence" tables in `apply-progress.md` for batch 1 and batch 2 |
| All tasks have tests | ✅ | 9 of 9 behavior-changing task pairs have a test file; 1.1 is types only (no RED, per task text) |
| RED confirmed (tests exist) | ✅ | every listed test file exists in the tree (the 28 changed files include all of them) |
| GREEN confirmed (tests pass) | ✅ | all listed files pass in the full run (426/426 files) |
| Triangulation adequate | ✅ | multi-case tables for every row (for example mirror 20 cases, route 31, format 22, registry 11) |
| Safety net for modified files | ✅ | `env.ts` (34/34), `vercel-config.test.ts` (5/5), cron and matrix files (233/233), `fakes.ts` (8/8) recorded before edit; `ports.ts` changed with types only |

**TDD Compliance**: 6/6 checks passed.

### Test Layer Distribution

| Layer | Tests | Files | Tools |
|-------|-------|-------|-------|
| Unit (fakes, mocked SDK, database double) | all slice 1 and 2 tests (66 in slice 1; 102 added or changed in slice 2, plus 8 matrix cases) | 13 test files under `src/lib/backup` and `src/app/api/cron/backup`, plus env, config and matrix edits | vitest |
| Integration | 0 | 0 | not in this scope; the `[PG]` suite is slice 4 |
| E2E | 0 | 0 | not installed |

Informational: the database transaction and the real Blob SDK are exercised only through a database double and a mocked SDK, which the plan assigns to the owner runs (tasks 3.7, 3.8, 5.8).

### Assertion Quality

Scan of every test file of the change for tautologies, ghost loops, orphan empty checks, type-only assertions and smoke tests.

- Tautologies and type-only assertions (`expect(true)`, `toBeDefined`, `toBeTruthy`): none.
- Loops that contain assertions: `export.test.ts:294` (fixed array of three console spies), `blob-backup-store.test.ts:227` (guarded by `toHaveBeenCalledTimes(3)` and the chunk sizes just above), `registry.test.ts:74`, `:111` and `:125` (non-empty inventory; the foreign-key loop keeps a `checked` counter). None can run on an empty collection.
- Empty-collection assertions (`rotation.test.ts:26-28,64`, `run.test.ts:190-191,216`, `export.test.ts:109,262`, `format.test.ts:160`, `blob-backup-store.test.ts:211`): each has a companion test with the same setup that asserts the non-empty case.
- Mock weight: `route.test.ts` and `deps.test.ts` mock only module boundaries and assert values; not mock-heavy.

**Assertion quality**: ✅ 0 CRITICAL, 0 WARNING.

### Quality Metrics

**Linter**: ✅ 0 errors (1 pre-existing warning outside the change). **Type checker**: ✅ 0 errors.

### Spec Compliance Matrix (Release A scope)

| Requirement | Scenario | Covering test | Result |
|-------------|----------|---------------|--------|
| BK-1 | Identity matrix | `route.test.ts` > "answers 401 to the %s identity" (7), "rejects %s and reads nothing" (7 header variants); `access-matrix.routes.test.ts` runs the new `api/cron/backup/route.ts` row | ✅ COMPLIANT |
| BK-1 | Scheduler call | `route.test.ts` > "runs once with the clock, the wired deps and a real (not dry) run", "returns counts only", "logs one structured line with counts only" | ✅ COMPLIANT |
| BK-1 | Failure is generic | `route.test.ts` > "answers a generic 500 with no error text when the run throws", "logs the failure as an event with no text of the error", "answers the same generic 500 when the wiring itself throws" | ✅ COMPLIANT |
| BK-1 | Method and ceiling | `route.test.ts` > "only answers GET", "declares the literal ceiling that Next reads statically" | ✅ COMPLIANT |
| BK-1 | Dry run | `route.test.ts` > "forwards ?dry=1 as a dry run"; `run.test.ts` > dry run "writes nothing to the backup store"; `mirror.test.ts` > "reports the counts of a real run and writes nothing" | ✅ COMPLIANT |
| BK-2 | Object layout | `export.test.ts` > "writes the header first, the rows in registry order and the footer last", "keeps every parent table before its children across the real registry", "makes the footer counts equal the rows written" | ✅ COMPLIANT |
| BK-2 | Footer checksum | `export.test.ts` > "makes the footer digest the hash of the body before the footer"; `format.test.ts` (hash against an independent SHA-256, hash mismatch refusal) | ✅ COMPLIANT |
| BK-2 | Same-day overwrite | `run.test.ts` > "overwrites the same key on a second run the same day"; adapter test for `allowOverwrite: true` and `addRandomSuffix: false` | ✅ COMPLIANT |
| BK-2 | One consistent snapshot `[PG]` | structural only: `pg-snapshot-reader.test.ts` > "opens one read-only repeatable-read transaction"; the real concurrent-insert case is owner-run (task 5.8) | PENDING (owner-run, slice 4; not a failure) |
| BK-3 | Eighth copy | `run.test.ts` > "deletes the oldest copy when the eighth is uploaded and keeps seven"; `rotation.test.ts` > "selects the oldest key when an eighth copy exists" | ✅ COMPLIANT |
| BK-3 | Failed upload keeps copies | `run.test.ts` > "keeps every copy when the upload throws, and runs no mirror" | ✅ COMPLIANT |
| BK-4 | Copy and delete | `mirror.test.ts` > "copies the two missing pathnames under docs/<pathname> and deletes the orphan key" | ✅ COMPLIANT |
| BK-4 | Per-run cap | `mirror.test.ts` > "copies 200 of 250 missing documents and defers the other 50", "picks the remainder up in the next run" | ✅ COMPLIANT |
| BK-4 | Missing source | `mirror.test.ts` > "counts a source that returns null as missing and still copies the others" | ✅ COMPLIANT |
| BK-4 | Explicit token | `blob-backup-store.test.ts` > put, get, list and delete each assert the `token`; "never reads the environment or the application env module"; `deps.test.ts` > "gives the backup store only the backup token, never the production one" | ✅ COMPLIANT |
| BK-5 | Unregistered table | `registry.test.ts` > "fails naming an injected table that is not registered", "names every missing table, not only the first" | ✅ COMPLIANT |
| BK-5 | Complete registry | `registry.test.ts` > "holds every schema table and EventoAuditoria", "never places a table before one it references" | ✅ COMPLIANT |
| BK-6 | Token unset | `deps.test.ts` > "reports not configured and builds no reader and no store"; `route.test.ts` > "answers 500 not_configured and touches nothing while the backup token is unset" (and for a dry run) | ✅ COMPLIANT |
| DR-11 | Config pinned | `vercel-config.test.ts` > "registers exactly the four scheduled jobs, each once", "runs the backup daily at 12:00 UTC, after retention" | ✅ COMPLIANT |
| BK-7 | Refusal table; All guards pass | slice 3 not started | PENDING (S3) |
| BK-8 | Ordered chunked load; Count mismatch; Document hash; Round trip `[PG]` | slices 3 and 4 not started | PENDING (S3, S4) |
| BK-9 | Drill within bounds; Bound exceeded; Documents missing at the source | slices 3 and 4 and the owner drill not started | PENDING (S3, S4, Phase 6) |

**Compliance summary (Release A scope)**: 18/19 scenarios compliant, 1 pending owner-run (`[PG]`), 0 failing, 0 untested. Whole change: 18/28 scenarios compliant, 10 pending by design.

BK-9 amendment (2026-11-28, documents missing at the source): out of scope here. Code support is present and tested: the mirror counts a null source as `missing`, skips it, retries it every run and reports the count in the run body, which is the figure the drill must later equal.

### Production-Safety Checks (a) to (g)

| # | Check | Evidence | Result |
|---|-------|----------|--------|
| a | Every Blob call passes the explicit backup token; nothing writes to the production store | `blob-backup-store.ts`: `put`, `get`, `list` and `del` all pass `token`; the factory refuses an empty token; the module reads no environment variable. The only other store in the run is the source `DocumentSource` (production store); the only method the mirror calls on it is `stream()`, a private `get`. No `put`, `del` or `list` is invoked on it (static scan of `mirror.ts` and `run.ts`). Writes (`put`, `delete`) go only through `deps.backup`. | ✅ holds (see W1 and S1) |
| b | Database access is read-only | `pg-snapshot-reader.ts`: one `db.transaction(..., { isolationLevel: "repeatable read", accessMode: "read only" })`; the drizzle pg-core session emits `set transaction isolation level repeatable read read only` (confirmed in `node_modules/drizzle-orm/pg-core/session.js`). Statements: a `select` of `now()`, a `select count(*)` and `max(created_at)` over `drizzle."__drizzle_migrations"`, and `select to_jsonb(t)::text ... order by ... limit ... offset ...`. Identifiers come only from the registry, quoted, and must match `SAFE_IDENTIFIER` (letters, digits and underscores). A keyword scan of `src/lib/backup` and the route (non-test) finds no INSERT, UPDATE, DDL or TRUNCATE; the only DELETE hits are the Blob `delete` methods and the in-memory fake. | ✅ holds |
| c | 401 before any data access; fails closed | `route.ts` calls `isScheduler(request, env.CRON_SECRET)` first. `isScheduler` returns false when the secret is unset and compares SHA-256 digests with `timingSafeEqual`. Tests assert `getBackupDeps` and `runBackup` are never called for 7 header variants, 7 identities and an unset secret. With no backup token the route answers 500 `not_configured` before `runBackup`; `getBackupDeps` builds no reader and no store in that case. | ✅ holds |
| d | Logs and bodies carry counts only | The success body and the single `backup.run` log line are the `BackupResult` (numbers and `dryRun`). Failure logs only the event `backup.failed` and answers `backup_failed`; `BackupExportError` names a table and the error class, never the original text, and the route does not log it. `not_configured` names no variable value. Tests assert no secret, URL or sentinel row text appears. | ✅ holds |
| e | Cap 200, deadline, idempotence | `mirror.ts`: `MIRROR_CAP = 200` counted per document attempted (copied, missing and failed), `MIRROR_DEADLINE_MS = 240_000` checked before each copy against the run start (which also covers export and upload time), the remainder is reported as `deferred`; pending sorted by pathname. Same-day key overwrite (`allowOverwrite: true`, `addRandomSuffix: false`) and duplicate delivery are covered by `run.test.ts`. | ✅ holds (see S2, S3, S4) |
| f | No migration, `drizzle/` unchanged | `git diff origin/main HEAD -- drizzle drizzle.config.ts src/db package.json package-lock.json` is empty. | ✅ holds |
| g | Existing three crons and routes unchanged | `git diff origin/main HEAD` over `src/app/api/cron/intake-sweep`, `remission-retry`, `retention` and `scheduler-auth.ts` is empty. `vercel.json` differs only by the added backup entry; the other three entries are byte-identical. The branch changes 28 files (3711 insertions, 2 deletions) outside `openspec/`, `docs/` and `.engram/`, all under `src/lib/backup`, `src/app/api/cron/backup`, `src/env.ts`, `src/env.test.ts`, `src/lib/intake/vercel-config.test.ts`, `src/test/access/matrix-table.ts` and `vercel.json`. | ✅ holds |

### Correctness (Static Evidence)

| Requirement | Status | Notes |
|------------|--------|-------|
| BK-1 | ✅ Implemented | Scheduler-only, `maxDuration = 300` literal (same as the retention and intake-sweep crons), GET only, `?dry=1` strictly `dry=1`, access-matrix row present |
| BK-2 | ✅ Implemented (real snapshot owner-run) | Header, rows in registry order, footer with counts and SHA-256; gzip; key `db/YYYY-MM-DD.ndjson.gz` from the UTC date; upload after the transaction closes |
| BK-3 | ✅ Implemented | Rotation only after a successful `put`; only keys matching `db/YYYY-MM-DD.ndjson.gz` are ever selected |
| BK-4 | ✅ Implemented (see W1) | List-diff by pathname, deletions first (RN-27), copies sorted, cap and deadline, missing counted and skipped, explicit token |
| BK-5 | ✅ Implemented | Registry derived from `is(x, PgTable)` plus `eventoAuditoria`, Kahn sort over foreign keys, a cycle or an outside reference throws |
| BK-6 | ✅ Implemented | `getBackupDeps` returns `{ configured: false }` without constructing anything; the route answers 500 `not_configured` |
| DR-11 | ✅ Implemented | `vercel.json` holds four jobs, backup `0 12 * * *` after retention `0 11 * * *` |

### Coherence (Design)

| Decision | Followed? | Notes |
|----------|-----------|-------|
| Snapshot buffered through gzip, put after commit | ✅ Yes | `run.ts` closes the snapshot before `put` |
| `to_jsonb(t)::text` paged by primary key | ✅ Yes | one code path through `tx.execute` |
| Footer hash over UTF-8 body lines | ✅ Yes | `createBodyHasher` |
| Overwrite on every backup put | ✅ Yes | adapter |
| Source store is `createVercelBlobStore().stream()` | ✅ Yes | `deps.ts` |
| `server-only` only in `deps.ts` and the pg reader | ✅ Yes | adapter and core have none (tested) |
| Mirror rule `copied + missing + failures < 200`, deadline 240 s | ✅ Yes | implemented as attempts per run |
| Store identity by parsed store id | ⚠️ Partial | assigned to the restore gate (slice 3); the run compares raw tokens only (W1) |
| Deviations recorded in `apply-progress.md` (branch name `2-route`, extra types in `ports.ts`, `createFakeDocumentSource`, `useCache: false` on the backup `get`, `snapshotAt` via `to_char`, `createPgSnapshotRunner` shape, `deps` returns a wiring union) | ✅ Acceptable | none contradicts a spec requirement; each is recorded |

### Issues Found

**CRITICAL**: None.

**WARNING**:

- W1 (BK-4, the backup store MUST be distinct from the production store): the run enforces distinctness only by byte equality of the two tokens (`deps.ts`). A different token of the same production store would pass. Impact is bounded: production objects are `intake/<id>/<uuid>.<ext>` while the backup writes `db/` and `docs/`, and orphan deletion is limited to the `docs/` prefix, so production would be polluted but no production document deleted. The planned store-id comparison (token format `vercel_blob_rw_<storeId>_<secret>`) lives in the slice 3 restore gate. The owner reported a separate store `backup-blob` connected with the `BACKUP_` prefix; task 3.4 must re-confirm that `BLOB_READ_WRITE_TOKEN` still belongs to `justifia-production-blob` and that the backup token belongs to the other store. Optional hardening before Release A: reuse the store-id parse in `deps.ts`.
- W2 (owner-run proof): the real behavior of the repeatable-read read-only transaction over the Neon connection, the read permission on `drizzle."__drizzle_migrations"`, the real `@vercel/blob` `put` with a `ReadableStream`, and the `[PG]` consistent-snapshot scenario are proven only by doubles in the unit tests. Tasks 3.7 (dry run), 3.8 (first real run) and 5.8 cover them. A failure there surfaces as a generic 500 `backup_failed` with no detail, so the owner reads only the event name in the Vercel function log; this is by design (BK-1) but slows diagnosis.
- W3 (bookkeeping): `tasks.md` leaves 0.1 and 3.1 unticked although both are evidenced (planning commit `795b667`; the tracker contains origin/main, verified in this run). The orchestrator should tick them with the Phase 3 results.

**SUGGESTION**:

- S1: the object passed as `source` at runtime is the full production `DocumentStore` (it includes `delete`); read-only is enforced by the `DocumentSource` type and by `mirror.ts` calling only `stream()`. Wrapping it as `{ stream: store.stream }` in `deps.ts` would make the read-only property structural at runtime.
- S2: no run lock; two overlapping deliveries both list, upload and rotate. This is safe (same-key overwrite; deleting an absent key is a no-op) and the cron fires once a day.
- S3: the 240 s deadline is checked between documents only; one very slow single copy can overrun it, within the 60 s headroom under `maxDuration = 300`.
- S4: missing and failed documents count against the cap of 200 (design rule, recorded in the apply risks). With the 2 known permanently missing documents the effective cap is 198 per run; revisit only if the document count approaches 200.
- S5: slice sizes (1628 and 2089 changed lines) exceeded the 1500 pre-approval; the size exception of the owner is recorded (`7e7765e`). Informational for the Release A PR description.
- S6: coverage tooling is not installed, so per-file coverage of the changed files is not measured.

### Pending items (not failures)

- BK-7, BK-8, BK-9: slices 3 and 4, the round-trip run (task 5.8) and the drill (Phase 6).
- Owner steps before Release A: 3.4 (confirm store and token), 3.5 (explicit yes to open and merge), 3.6 to 3.10 (deploy check, dry run, first real run, cron list, rollback note).
- If code changes after this run, repeat tasks 3.2 and 3.3.

### Verdict

**PASS WITH WARNINGS** (Release A scope: BK-1 to BK-6, DR-11; envelope verdict is `fail` only because slices 3 and 4 are pending). 0 CRITICAL, 3 WARNING, 6 SUGGESTION. Release A may proceed to task 3.4 and the explicit yes of the owner (task 3.5).
