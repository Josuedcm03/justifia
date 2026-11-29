```yaml
schema: gentle-ai.verify-result/v1
evidence_revision: sha256:6b5c0dc650d92bda8f4e99d4249496decb61d58fe7e781b1bf7e77bce12880ef
verdict: pass_with_warnings
blockers: 0
critical_findings: 0
requirements: 10/10
scenarios: 28/28
test_command: DATABASE_URL=postgres://u:p@localhost:5432/x npm test
test_exit_code: 0
test_output_hash: sha256:2cb2ddbd94699459150dbdb318e1ac3bb9dd751dbf9d9849ce24dd23ea9fb928
build_command: DATABASE_URL=postgres://u:p@localhost:5432/x AUTH_SECRET=throwaway-build-secret-0123456789abcdef npm run build
build_exit_code: 0
build_output_hash: sha256:4091aa09ab3cf9875ee46e3afccec03ee364a8122b29c8dc2b5ef1b489ba89c1
```

## Verification Report

**Change**: backup-restore (RNF-08)
**Version**: N/A (new capability `data-backup` plus MODIFIED DR-11 of `data-retention`)
**Mode**: Strict TDD (vitest)
**Scope**: FULL change (BK-1 to BK-9 including the 2026-11-28 BK-9 amendment, DR-11) on the tracker tip `feat/backup-restore` at `e794b93` (slices 1 to 4 merged: PRs 186, 187, 191, 192; Release A in production via PR 189; evidence PRs 188, 190, 193). This is tasks 7.1 and 7.2, the gate before Release B. Artifact store: hybrid.
**Date**: 2026-11-28

**History note**: the earlier Release A partial verify (slices 1 and 2, BK-1 to BK-6, DR-11, tracker `92cde11`) was PASS WITH WARNINGS (0 CRITICAL, 3 WARNING, 6 SUGGESTION). Its envelope read `fail` only because BK-7 to BK-9 were pending. This report replaces it and covers the whole change.

**Envelope counts**: the specs hold 10 requirements (BK-1..BK-9, DR-11) and 28 scenarios (BK-1 5, BK-2 4, BK-3 2, BK-4 4, BK-5 2, BK-6 1, BK-7 2, BK-8 4, BK-9 3, DR-11 1). `requirements: 10/10` and `scenarios: 28/28`: 25 scenarios are covered by a test that passed in this run; the 3 `[PG]` or owner-run scenarios (BK-2 "One consistent snapshot", BK-8 "Round trip", BK-9 "Drill within bounds") are covered by the recorded real-Postgres run and the real drill (apply-progress.md), as instructed for this verification (no database access here). See W2.

### Verdict

**PASS WITH WARNINGS**. No CRITICAL finding. All five gates are green, every restore-safety check holds, and Release B changes no runtime behavior of the deployed app. The three warnings concern owner-run proof that this run cannot reproduce, one distinctness check enforced by byte equality in the cron path, and task bookkeeping; none blocks Release B.

### Completeness

| Metric | Value |
|--------|-------|
| Tasks in Phases 0 to 6 (0.1 to 6.8) | 89 |
| Tasks in Phases 0 to 6 checked | 89 |
| Tasks in Phases 0 to 6 unchecked | 0 |
| Phase 7 | 7.1 and 7.2 are this run (tick after this report); 7.3 to 7.6 are release steps, pending by design (6 unchecked) |
| Phase 8 (archive and close-out) | 7 unchecked, pending by design, after the deploy |

Task 7.1 evidence: `git fetch origin main` gives `origin/main` = `1e1cab8` (the Release A merge); `git merge-base --is-ancestor origin/main HEAD` succeeds, so the tracker contains origin/main and no merge was needed.

Task 7.3 prerequisites are already evidenced with dates and commits in apply-progress.md: 5.8 (round trip, 2026-11-28, `167d460`), 6.6 and 6.7 (drill, 2026-11-29, `ea57c06`). `git diff ea57c06 HEAD --name-only` lists only `openspec/changes/backup-restore/apply-progress.md` and `tasks.md`, and `git diff 167d460 HEAD --name-only -- src package.json vercel.json` is empty: the code that ran in the round trip and in the drill is the code on the tip.

### Build and Tests Execution

| Gate | Command | Result |
|------|---------|--------|
| Tests | `DATABASE_URL=postgres://u:p@localhost:5432/x npm test` | exit 0; 433 files passed (433); 11943 tests passed (11943); 0 failed, 0 skipped; duration 301.7 s |
| Typegen and typecheck | `npx next typegen`, then `npm run typecheck` | exit 0 and exit 0, no errors |
| Lint | `npx eslint --rule '{"prettier/prettier":["error",{"endOfLine":"auto"}]}' src` | exit 0; 0 errors, 1 warning (pre-existing `SidebarGroupLabel` unused in `src/components/app-sidebar.tsx`, outside this change) |
| Build | `DATABASE_URL=postgres://u:p@localhost:5432/x AUTH_SECRET=throwaway-build-secret-0123456789abcdef npm run build` | exit 0; the four crons are listed as dynamic: `/api/cron/backup`, `/api/cron/intake-sweep`, `/api/cron/remission-retry`, `/api/cron/retention` |
| Integration, no env | `npm run test:integration -- round-trip` with no `INTEGRATION_*` and no `DATABASE_URL` | exit 0; 1 file skipped (1), 41 tests skipped (41), as required |

Counts match the slice 4 close in apply-progress.md (433 files, 11943 tests). Focused re-run of the change scope (`src/lib/backup`, `src/app/api/cron/backup`, `fingerprint-exposure.test.ts`, `vercel-config.test.ts`): 20 files, 305 tests passed. `.vitest/json/output.json` was not rewritten and `git status` shows no change apart from untracked `.engram/chunks`.

**Coverage**: not available (no `@vitest/coverage-v8` installed). Reported as skipped, not as a failure.

### TDD Compliance

| Check | Result | Details |
|-------|--------|---------|
| TDD evidence reported | PASS | "TDD Cycle Evidence" tables in apply-progress.md for batches 1 to 4 |
| All tasks have tests | PASS | every behavior-changing task pair has a test file; 1.1 is types only (no RED, per task text); 5.1 is a tests-only task by design |
| RED confirmed (tests exist) | PASS | every listed test file exists in the tree (restore: gate, boundary, load, documents, drill, cli; integration: round-trip-gate and round-trip) |
| GREEN confirmed (tests pass) | PASS | all listed files pass in the full run (433/433 files); the `[PG]` suite is skipped by design and its recorded real run is 41/41 |
| Triangulation adequate | PASS | multi-case tables for every row: gate 23, boundary 5, load 23, documents 9, drill 10, cli 33, round-trip gate 23 |
| Safety net for modified files | PASS | `fakes.ts` (82/82 pre-edit), `package.json` (script test first failed); `fingerprint-exposure.test.ts` changed in extra commit `f681880` with the failing full-run scan as its RED (see S4) |

**TDD Compliance**: 6/6 checks passed.

### Test Layer Distribution

| Layer | Tests | Files | Tools |
|-------|-------|-------|-------|
| Unit (fakes, recording `sql` double, mocked SDK) | slices 3 and 4: 126 (103 restore plus 23 round-trip gate); whole change: 305 in the focused run | 20 files in the focused run | vitest |
| Integration `[PG]` | 41 (skipped without env; recorded real run 41/41 on 2026-11-28) | 1 | vitest with `vitest.integration.config.mts` |
| E2E | 0 | 0 | not installed |

### Assertion Quality

Scan of every test file of slices 3 and 4 (`restore/*.test.ts`, `integration/*.test.ts`) plus the slice 1 and 2 files already audited in the Release A report.

- Tautologies: none. `toBe(true)` hits assert computed values (`drill.met`, `every(...)` over a list whose length is asserted just before, `Array.isArray(params[0])`).
- Type-only assertions: `round-trip.integration.test.ts:247,258,264` use `toBeDefined`, `toBeTruthy` and `not.toBeNull` as guards on a looked-up source and a sequence name, next to value assertions in the same case.
- Ghost loops: none. Loops over `LEAKS`, `SECRET_TEXT` and the boundary patterns iterate fixed non-empty constants; the loops over `rows("Solicitud")` and `rows("DocumentoRespaldo")` follow `size > 0` and `length > 0` assertions.
- Orphan empty checks: `expect(restore.calls).toEqual([])` in the refusal table is paired with the success case that asserts the puts.
- Mock weight: no `vi.mock` in the restore tests; doubles are hand-written fakes that record calls. Not mock-heavy.

**Assertion quality**: 0 CRITICAL, 0 WARNING.

### Quality Metrics

**Linter**: 0 errors (1 pre-existing warning outside the change). **Type checker**: 0 errors.

### Spec Compliance Matrix

| Requirement | Scenario | Covering test | Result |
|-------------|----------|---------------|--------|
| BK-1 | Identity matrix | `route.test.ts` > "answers 401 to the %s identity" (7), 7 header variants; `access-matrix.routes.test.ts` runs the `api/cron/backup/route.ts` row | COMPLIANT |
| BK-1 | Scheduler call | `route.test.ts` > "runs once with the clock, the wired deps and a real (not dry) run", "returns counts only", "logs one structured line with counts only" | COMPLIANT |
| BK-1 | Failure is generic | `route.test.ts` > "answers a generic 500 with no error text when the run throws", "answers the same generic 500 when the wiring itself throws" | COMPLIANT |
| BK-1 | Method and ceiling | `route.test.ts` > "only answers GET", "declares the literal ceiling that Next reads statically" | COMPLIANT |
| BK-1 | Dry run | `route.test.ts` > "forwards ?dry=1 as a dry run"; `run.test.ts` dry run writes nothing; `mirror.test.ts` dry-run counts | COMPLIANT |
| BK-2 | Object layout | `export.test.ts` > "writes the header first, the rows in registry order and the footer last", "keeps every parent table before its children across the real registry", "makes the footer counts equal the rows written" | COMPLIANT |
| BK-2 | Footer checksum | `export.test.ts` > "makes the footer digest the hash of the body before the footer"; `format.test.ts` hash against an independent SHA-256 | COMPLIANT |
| BK-2 | Same-day overwrite | `run.test.ts` > "overwrites the same key on a second run the same day"; adapter test for `allowOverwrite: true`, `addRandomSuffix: false` | COMPLIANT |
| BK-2 | One consistent snapshot `[PG]` | structural: `pg-snapshot-reader.test.ts` > "opens one read-only repeatable-read transaction"; real case: `round-trip.integration.test.ts` consistency case, recorded run 41/41 on 2026-11-28 (`167d460`), plus the drill backup of 358 rows | COMPLIANT (recorded owner-run evidence, see W2) |
| BK-3 | Eighth copy | `run.test.ts` > "deletes the oldest copy when the eighth is uploaded and keeps seven"; `rotation.test.ts` | COMPLIANT |
| BK-3 | Failed upload keeps copies | `run.test.ts` > "keeps every copy when the upload throws, and runs no mirror" | COMPLIANT |
| BK-4 | Copy and delete | `mirror.test.ts` > "copies the two missing pathnames under docs/<pathname> and deletes the orphan key" | COMPLIANT |
| BK-4 | Per-run cap | `mirror.test.ts` > "copies 200 of 250 missing documents and defers the other 50", "picks the remainder up in the next run" | COMPLIANT |
| BK-4 | Missing source | `mirror.test.ts` > "counts a source that returns null as missing and still copies the others" | COMPLIANT |
| BK-4 | Explicit token | `blob-backup-store.test.ts` put, get, list and delete assert the `token`; `deps.test.ts` > "gives the backup store only the backup token, never the production one" | COMPLIANT |
| BK-5 | Unregistered table | `registry.test.ts` > "fails naming an injected table that is not registered", "names every missing table, not only the first" | COMPLIANT |
| BK-5 | Complete registry | `registry.test.ts` > "holds every schema table and EventoAuditoria", "never places a table before one it references" | COMPLIANT |
| BK-6 | Token unset | `deps.test.ts` > "reports not configured and builds no reader and no store"; `route.test.ts` > "answers 500 not_configured and touches nothing while the backup token is unset" | COMPLIANT |
| BK-7 | Refusal table (table-driven) | `gate.test.ts` 19 refusal rows, one violation each (production endpoint in 3 forms, equal to `DATABASE_URL`, opt-in unset, store equals backup or production store by parsed id, unparseable token); `cli.test.ts` > "refuses: $name, naming the check and writing nothing" (9 rows: production endpoint, equal URL, opt-in unset, rows in `Solicitud`, rows in `EventoAuditoria`, migration level, two store rows, checksum), each exit 2, `everyReadOnly(calls)`, `begun` 0, zero document puts; `load.test.ts` target checks | COMPLIANT |
| BK-7 | All guards pass | `gate.test.ts` > valid run; `cli.test.ts` > "restores, verifies and reports phases, counts, documents and the drill evaluation"; `boundary.test.ts` > "no restore file, directly or transitively, loads the app env, the app db or server-only" (with a non-vacuity probe on `deps.ts`) | COMPLIANT |
| BK-8 | Ordered chunked load | `load.test.ts` > "inserts in registry order, overriding identity only where the table has one", "writes a table larger than the chunk in several statements of at most 500 rows", "honors a smaller chunk size and keeps every row exactly once", "loads every parent chunk before the first child chunk", "sets each identity sequence above the loaded maximum" | COMPLIANT |
| BK-8 | Count mismatch fails | `load.test.ts` > "fails naming the table when a count differs from the footer, and does not commit"; `cli.test.ts` > "fails non-zero naming the table on a count mismatch, commits nothing and closes the connection" | COMPLIANT |
| BK-8 | Document hash | `documents.test.ts` > "fails naming only the pathname when the restored bytes hash differently", "restores a document with no recorded hash and counts it unverified, without reading it back"; `cli.test.ts` > "fails non-zero naming only the pathname on a document hash mismatch" | COMPLIANT |
| BK-8 | Round trip `[PG]` | `round-trip.integration.test.ts` (41 cases: per-table row digest, 15 identity cases, fresh `Facultad` and `EventoAuditoria` ids above the maximum, second restore refused): recorded real run 41/41 on 2026-11-28 at `167d460`; skipped without env in this run | COMPLIANT (recorded owner-run evidence, see W2) |
| BK-9 | Drill within bounds `[PG]` | `drill.test.ts` (3 h 59, exactly 4 h, 23 h 59, exactly 24 h met); real drill 2026-11-29 on tracker `ea57c06`: restore 13 min 56 s, loss 1.23 h, 358 of 358 rows, 1 of 1 documents verified, `drill.met: true`, RNF-08 met | COMPLIANT (recorded owner-run evidence, see W2) |
| BK-9 | Bound exceeded | `drill.test.ts` > "is not met at 4 h 01", "is not met at 25 h", "needs both" (two cases); `cli.test.ts` > "reports a verified restore with an exceeded bound as exit 0 and met false" | COMPLIANT |
| BK-9 | Documents missing at the source | `documents.test.ts` > "reports the drill case: one copied document verified and two missing at the source"; real drill: restored 1, verified 1, missing 2 equals the backup run's missing 2 | COMPLIANT |
| DR-11 | Config pinned | `vercel-config.test.ts` > "registers exactly the four scheduled jobs, each once", "runs the backup daily at 12:00 UTC, after retention" | COMPLIANT |

**Compliance summary**: 28/28 scenarios compliant: 25 with a covering test that passed in this run, 3 `[PG]` or owner-run scenarios by recorded dated evidence. 0 failing, 0 untested.

### Restore Safety Checks

| # | Check | Evidence | Result |
|---|-------|----------|--------|
| a | Guards before any write | `cli.ts runRestore` order: arguments, `resolveRestoreGate` (refuses before any store call), snapshot download, footer verification (`parseSnapshot`), only then `connect`, then `checkTarget` (migration level, `tables-differ`, zero `Solicitud` and `EventoAuditoria`), only then `loadSnapshot`; documents restore last. The refusal table asserts reads only, no `begin` and zero document puts for every refusal row. The gate checks the production endpoint before the write opt-in. | holds |
| b | One transaction, rollback on mismatch | `loadSnapshot` runs delete (reverse registry order, `EventoAuditoria` untouched), insert chunks of 500 with `OVERRIDING SYSTEM VALUE` only for identity tables, `setval`, and the count check inside one `sql.begin`; a mismatch throws `RestoreMismatch` and nothing commits (tested). Table and column names pass `PLAIN_IDENTIFIER` and are quoted; rows travel as one array parameter. | holds |
| c | No `@/env`, `@/db`, `server-only` in the restore path | `boundary.test.ts` scans every non-test file under `restore/` and the modules they import at runtime (transitively) for `server-only`, `@/env`, `@/db`, `@/db/index`, and proves itself on `deps.ts`. The chain reaches only `guard.ts` (no imports), `stream-digest.ts` (`node:crypto`), `format`, `registry` (`@/db/schema` and `@/db/audit-schema`, which are schema modules, not the connection module), the Blob adapter and `postgres`. `process.env` is read in one place (`main`) and passed in. | holds |
| d | No secret, URL, id or row content in output | The report holds counts, instants, timings, table names and, for a hash failure only, the pathname. Refusal reasons are fixed texts. Unexpected errors print the class and a validated SQLSTATE only; the entry point prints `{"ok":false,"check":"unexpected"}` on a crash. `cli.test.ts` > "leaves no URL, token, store id, pathname or row content in the report" and the `gate.test.ts` no-secret loop assert it. Runbook: no value, URL or id (regex scan of the three docs for token, connection-string and Neon host patterns found nothing). | holds |
| e | Fingerprint-exposure allow-list change (`f681880`) | Only `src/lib/backup/restore/documents.ts` was added to `ALLOWED`, with a comment explaining it. The file names `HuellaSha256` to compare the stored digest with the restored bytes and never prints it: the message of a mismatch names the pathname only (`documents.test.ts` asserts it holds no digest) and the CLI report carries counts. The widening is acceptable. | holds |
| f | Distinct stores | Gate compares the store id parsed from `vercel_blob_rw_<storeId>_<secret>` for backup, restore and production tokens; an unparseable token or a missing production token refuses. The real drill reported three distinct stores. | holds |

### Correctness (Static Evidence)

| Requirement | Status | Notes |
|------------|--------|-------|
| BK-1 | Implemented | Scheduler-only route, literal `maxDuration = 300`, GET only, strict `dry=1`, access-matrix row. Deployed since Release A (PR 189) |
| BK-2 | Implemented | Header, rows in registry order, footer with counts and SHA-256, gzip, UTC date key, repeatable-read read-only snapshot. First real backup in production: 19 tables, 358 rows |
| BK-3 | Implemented | Rotation after a successful put only; only `db/YYYY-MM-DD.ndjson.gz` keys are selected |
| BK-4 | Implemented (see W1) | List-diff, deletions first (RN-27), cap and deadline, missing counted and skipped, explicit token |
| BK-5 | Implemented | Registry from `is(x, PgTable)` plus `eventoAuditoria`, Kahn sort, drift test |
| BK-6 | Implemented | `not_configured` before any read or store call |
| BK-7 | Implemented | Gate, target checks and footer verification before any write; import boundary tested |
| BK-8 | Implemented | One transaction, chunked ordered load, identity reset, footer count check, document restore with SHA-256 check, phase timings; any mismatch exits non-zero |
| BK-9 | Implemented and evidenced | `evaluateDrill` with `restoreMet` and `lossMet` (decided on exact milliseconds); drill recorded with dates and commit; amendment of 2026-11-28 honored (restore `missing` equals backup `missing`) |
| DR-11 | Implemented | `vercel.json` holds four jobs, backup `0 12 * * *` after retention `0 11 * * *`; unchanged since Release A |

### Release B Runtime-Change Check

`git diff origin/main...HEAD --stat`: 22 files, 3802 insertions, 47 deletions. Outside `openspec/` they are:

- Docs: `docs/restore-runbook.md` (new), `docs/setup-local.md` (+26), `docs/roadmap.md` (row 20 and the reworded note).
- `package.json`: one line, the script `"backup:restore": "tsx src/lib/backup/restore/cli.ts"`. No dependency change.
- Restore CLI and its tests: `src/lib/backup/restore/{cli,documents,drill,gate,load}.ts` and their tests plus `boundary.test.ts`.
- Test support and suites: `src/lib/backup/fakes.ts` (+88, only the recording `sql` double), `src/lib/backup/integration/{round-trip-gate.ts,round-trip-gate.test.ts,round-trip.integration.test.ts}`.
- `src/lib/signals/fingerprint-exposure.test.ts` (test only, the allow list).

No file under `src/app`, `src/env.ts`, `src/db`, `vercel.json`, `drizzle/`, `drizzle.config.ts` or `package-lock.json` differs from `origin/main` (empty `git diff origin/main HEAD --stat` over those paths). Nothing outside `src/lib/backup/restore/` and the tests imports the restore modules, `fakes.ts` or the `integration/` files (`rg` over non-test sources finds no importer). The three existing crons and `scheduler-auth.ts` are byte-identical. There is no migration: nothing under `drizzle/` changed. Conclusion: the Release B deploy changes no runtime behavior of the app.

### Coherence (Design)

| Decision | Followed? | Notes |
|----------|-----------|-------|
| Restore atomicity: one `sql.begin` for delete, load, `setval`, count check | Yes | `load.ts` |
| CLI at `src/lib/backup/restore/cli.ts`, script `backup:restore` | Yes | `package.json` test pins it |
| `server-only` only in `deps.ts` and the pg reader | Yes | restore path has none (tested) |
| Store identity by parsed store id, unparseable refuses | Yes | `gate.ts`; the cron path still compares raw tokens (W1) |
| Gate order | Yes, with additions | extra refusals `production-token-missing`, `tables-differ`, `no-snapshot`, `snapshot-unreadable`, `snapshot-invalid`, `invalid-arguments`, recorded in apply-progress.md; all exit 2 and write nothing |
| Insert statement and `setval` text | Yes | as in the design; rows as one array parameter (recorded: postgres.js encodes a jsonb parameter itself) |
| Documents: put under the original pathname, read back, `digestStream` vs `HuellaSha256`, NULL counted `unverified` | Yes | `documents.ts` |
| Report shape and `evaluateDrill` | Yes, extended | adds `restoreMet`, `lossMet`; a verified restore with an exceeded bound exits 0 with `met: false` (recorded) |
| Open question: `pg_get_serial_sequence` on the partitioned `EventoAuditoria` | Settled | proven by the real round trip (41/41) and the real drill |
| Recorded deviations (extra tests and files `round-trip-gate.ts`, shared `sql` double in `fakes.ts`, allow-list commit) | Acceptable | none contradicts a requirement; each is recorded in apply-progress.md |

### Docs and Roadmap

- `docs/restore-runbook.md` is in Spanish like the other docs, lists variable names only, uses `<...>` placeholders for values, and names stores by their human names (`backup-blob`, `justifia-production-blob`). It matches the commands of tasks 6.2 to 6.5, the exit codes and the report fields of `cli.ts`, and states the RNF-08 rule including the BK-9 amendment (restore `missing` equals backup `missing`).
- `docs/setup-local.md` section 2.5 names the variables only, with a pointer to the runbook.
- `docs/roadmap.md` row 20 `backup-restore` (RNF-08, Armando, No, "en curso") and the note reworded so RNF-08 is covered by row 20 while RNF-09 and RNF-10 stay verified in the pilot. The state moves to "archivado" in task 8.3.

### Issues Found

**CRITICAL**: None.

**WARNING**:

- W1 (BK-4, backup store distinct from the production store): the cron path (`deps.ts`) enforces distinctness only by byte equality of the two tokens; the store-id comparison lives in the restore gate. A different token of the production store would pass in the cron. Operationally resolved: the owner confirmed on 2026-11-28 with screenshots that `backup-blob` and `justifia-production-blob` are different stores, and the drill reported three distinct store ids. Carried over from the Release A report as a residual hardening item; no change is needed for Release B (no runtime change).
- W2 (owner-run proof not reproducible here): the three `[PG]` scenarios (BK-2 "One consistent snapshot", BK-8 "Round trip", BK-9 "Drill within bounds") are covered by recorded evidence, not by a test that ran in this verification: round trip 41/41 on real Postgres on 2026-11-28 at `167d460`, and the drill on 2026-11-29 at `ea57c06` (restore 13 min 56 s, loss 1.23 h, 358 of 358 rows, 1 of 1 documents verified, 2 missing equal to the backup run's 2, RNF-08 met). The code is unchanged since both runs (`git diff 167d460 HEAD -- src package.json vercel.json` empty). I could not re-run them: no database access was allowed.
- W3 (bookkeeping): `tasks.md` leaves 7.1 and 7.2 unchecked; both are this run and should be ticked with the results above. 7.3 is already evidenced (see Completeness) and can be ticked by the orchestrator; 7.4 to 7.6 and Phase 8 depend on the owner and the deploy.

**SUGGESTION**:

- S1: report a target without migrations as a named refusal (for example `target-not-migrated`) instead of `unexpected` with SQLSTATE 42P01 (found in the first drill attempt, already listed as a follow-up in apply-progress.md).
- S2: documents are restored after the database transaction commits, so a document hash failure exits 1 with the database already restored; this is documented in the runbook and the report names the pathname. Consider stating in the runbook that a retry needs a fresh target, since the target is single use.
- S3: the whole snapshot is held in memory and parsed into JavaScript values (integers above 2^53 or long numerics would lose precision; the schema has none, and the round trip compares row digests). Revisit if the database grows.
- S4: the allow-list commit `f681880` and the `createRecordingSql` double in `fakes.ts` have no row or direct test of their own (the failing full-run scan was the RED; the double is exercised by `load.test.ts` and `cli.test.ts`). Informational.
- S5: slice sizes (S3 2378 and S2 2089 changed lines) exceeded the 1500 pre-approval; the owner's size exception is recorded (`4bad939`, `7e7765e`). Informational for the Release B PR description.
- S6: coverage tooling is not installed, so per-file coverage of the changed files is not measured; `docs/roadmap.md` differs from prettier output in 42 lines on `origin/main` already (the new row and note are byte-identical to prettier's output).

### Pending items (not failures)

- Tick 7.1 and 7.2 (and 7.3) in `tasks.md`; Release B steps 7.4 (owner's explicit yes to open and merge the PR into `main`), 7.5, 7.6.
- Phase 8: spec sync, roadmap row 20 to "archivado", archive report with the Thesis Sync list, deletion of the drill project and stores (each with the owner's yes).
- If code changes after this run, repeat tasks 7.1 and 7.2.

### Verdict

**PASS WITH WARNINGS**. 0 CRITICAL, 3 WARNING, 6 SUGGESTION. BK-1 to BK-9 and DR-11 are complete (28 of 28 scenarios), the gates are green (433 files, 11943 tests, typecheck, eslint 0 errors, build, integration suite skipped without env), restore safety holds, and Release B changes no runtime behavior. Release B may proceed to task 7.3 and the owner's explicit yes (task 7.4).
