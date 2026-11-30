```yaml
schema: gentle-ai.verify-result/v1
evidence_revision: sha256:a17ee4c24736ade7592f075ad069ad20875480403373b76775e9f1d46dbe3fe0
verdict: pass_with_warnings
blockers: 0
critical_findings: 0
requirements: 4/4
scenarios: 15/15
test_command: npm test
test_exit_code: 0
test_output_hash: sha256:ae44e50a474717f9ac36b0f798b5c49960a35bb033f0af32fa4270582d27d5b2
build_command: npm run typecheck
build_exit_code: 0
build_output_hash: sha256:67d1fc6f094cf715091e7d1a2d3052f1850098c09943bd7fa81afbe386e92a94
```

> **Re-verification (2026-11-28)**: the single CRITICAL is closed. A new `it.each` in `src/app/(dashboard)/reports/page.test.tsx`, "shows no recidivism on the dashboard (en|es)", asserts that the rendered dashboard text contains no `/recurrenc/i` (en) or `/reincidenc/i` (es). CR-LIMIT-1 "No recidivism on the dashboard" is now COMPLIANT (15/15). Warnings 2-4 are fixed:
> - `design.md` now records the `Pick & Partial` type and the `i18n/` path.
> - The stale 2.6 note in `tasks.md` is removed.
> - `docs/roadmap.md` records the EXPLAIN result and its 4-row caveat.
>
> Warning 1 (no apply-progress artifact; it now exists in Engram as `sdd/report-recurrence/apply-progress`) and the suggestions stand. Re-run: `npm test` passed 402 files / 11023 tests; `npm run typecheck` exit 0; prettier and eslint (eol auto) passed on the touched test file. The findings below are the original pass, kept for the record.

## Verification Report

**Change**: report-recurrence
**Version**: N/A (delta over `coordination-reports`)
**Mode**: Strict TDD (Vitest runner available)
**Branch**: feat/report-recurrence (uncommitted working tree)
**Date**: 2026-11-28

### Completeness
| Metric | Value |
|--------|-------|
| Tasks total | 17 |
| Tasks complete | 17 |
| Tasks incomplete | 0 |

All 17 checkboxes in `tasks.md` are checked and match the code state: every file named by a task exists (`recurrence-count.ts`, `report-recurrence.ts`, their tests, the integration test) and every modified file named by a task shows in `git status`.

### Build & Tests Execution
**Build (type-check)**: PASSED
```text
npm run typecheck  (tsc --noEmit)  -> exit 0
```
`npm run build` was deliberately not run (it needs the database; forbidden for this phase).

**Tests**: PASSED, 11021 passed / 0 failed / 0 skipped
```text
npm test  (vitest run, unit only, not test:integration)  -> exit 0
Test Files  402 passed (402)
     Tests  11021 passed (11021)
  Duration  208.80s
```
`issuer.test.ts` (task 1.1 requires it to stay green) is inside this run.

**Integration (not re-run, evidence accepted from the apply phase)**: task 2.5, 1 file, 2 tests passed on the disposable Neon branch `it-report-recurrence` with explicit user approval. Task 2.6 EXPLAIN ANALYZE is recorded in `tasks.md`.

**Static checks on CHANGED files only** (repo-wide `lint` and `format:check` fail because `core.autocrlf=true` leaves a CRLF worktree; environmental and pre-existing):
- `npx prettier --check --end-of-line auto` on the 23 changed/new source, test and i18n files: exit 0, all files formatted.
- `npx eslint` (endOfLine rule set to auto) on the changed/new `.ts`/`.tsx` files: exit 0.

**Coverage**: not available (no coverage run). Informational only.

### Spec Compliance Matrix
| Requirement | Scenario | Test (file > case) | Result |
|-------------|----------|--------------------|--------|
| CR-REC-1 | Four requests, threshold 3 | `src/lib/signals/recurrence-count.test.ts` > "Four requests, threshold 3: the 3rd and the 4th make 2 on every row" | COMPLIANT |
| CR-REC-1 | Full history outside the filter | `recurrence-count.test.ts` > "Full history outside the filter: 2 earlier requests outside it still make the 3rd present" (integration case "counts the full history outside the filter" also passed on the branch) | COMPLIANT |
| CR-REC-1 | Whole-filter count on any page | `src/lib/data/report-requests.test.ts` > "Whole-filter count on any page" (screen and export, one whole-filter read); `src/app/api/reports/justifications/parity.test.tsx` > "the screen and the file ask for the recurrence of the same whole filter and show the same counts" (calls carry scope and filters only, never a page) | COMPLIANT |
| CR-REC-1 | Explicit zero | `recurrence-count.test.ts` > "Explicit zero"; `report-requests.test.ts` > "Explicit zero: a count of 0 is kept"; `requests-table.test.tsx` > "Explicit zero: a count of 0 is shown as 0, never blank"; `build-workbook.test.ts` > "writes an explicit 0, not an empty cell" | COMPLIANT |
| CR-REC-1 | No leak across careers | `src/lib/data/report-recurrence.test.ts` > "%s: the scope is the first term of the student set" (Q1-Q3) and "a scope with no career matches nothing"; `recurrence-count.test.ts` > "never mixes two students"; `page.test.tsx` > "never puts a student identifier in a row"; `structure.test.ts` > single-reader and read-only guards; integration parity test with a second-career student (passed on the branch) | COMPLIANT |
| CR-REC-1 | Export fails on a failed read | `route.test.ts` > "Export fails on a failed read: a recurrence failure answers 500 with no workbook bytes and no audit row"; `report-requests.test.ts` > "Export fails on a failed read" and "Export fails on a missing id"; `report-recurrence.test.ts` > "Export fails on a failed read: any of the three statements rejects" | COMPLIANT |
| CR-REC-1 | Screen degrades on a failed read | `report-requests.test.ts` > "Screen degrades on a failed read" and "Screen degrades on a missing id"; `page.test.tsx` > "shows only the degraded status: no table, no filters, no zeros and no audit row" | COMPLIANT |
| CR-DET-1 | One row per request | existing `report-requests.test.ts` > "joins every pair of a request into its row, in one batch" and `page.test.tsx` > "puts every class of a request in its one cell with teacher and period" (green with 8 columns) | COMPLIANT |
| CR-DET-1 | Borrador and other careers excluded | existing `report-requests.test.ts` > "lists the visible states only: no borrador"; scope as first term in `report-scope-sql.test.ts` | COMPLIANT |
| CR-DET-1 | Recurrences after CIF | `requests-table.test.tsx` > "names the table and heads the eight columns ... Recurrences right after CIF" and "Recurrences after CIF: each row of a student shows the same count in tabular digits"; `page.test.tsx` > "Recurrences after CIF: two rows of a student show 2 and a student with no signal shows an explicit 0" | COMPLIANT |
| CR-XLS-2 | Locale, summary, formula-like text | `route.test.ts` > "keeps a student named like a formula as text in the downloaded file", "holds one data row per request ... in English for the en cookie", "lists the applied filters and the total in the summary" | COMPLIANT |
| CR-XLS-2 | Empty download | `route.test.ts` > "still downloads when nothing matches: headers and a total of 0"; `parity.test.tsx` > "reads no recurrence when nothing matches" | COMPLIANT |
| CR-XLS-2 | Recurrences column | `build-workbook.test.ts` > "puts the header right after CIF and the count as a NUMBER cell on every row"; `route.test.ts` > "Recurrences column: each row of a student holds the same number cell, and the total stays the row count" | COMPLIANT |
| CR-LIMIT-1 | Reassigned group | `src/lib/data/report-rankings.test.ts` > "teachers: pairs grouped by the live Grupo.DocenteId" pins the join on the live `Grupo.DocenteId` at SQL level; the query reads the live group teacher with no snapshot column, so a reassignment changes the ranking by construction | COMPLIANT |
| CR-LIMIT-1 | No recidivism on the dashboard | no test asserts the absence of a recidivism figure; `reports/page.test.tsx` > "shows the three rankings, each in its own card with one h2" bounds the dashboard only indirectly (a figure inside a card would still pass); the dashboard files are untouched by this change | UNTESTED |

**Compliance summary**: 14/15 scenarios COMPLIANT, 1/15 UNTESTED (CR-LIMIT-1 "No recidivism on the dashboard", inherited from the archived `coordination-reports` change and unchanged by this delta), 0 FAILING. Every scenario of the changed behavior is COMPLIANT.

### Correctness (Static Evidence)
| Requirement | Status | Notes |
|------------|--------|-------|
| CR-REC-1 per-student count, per request, whole filter | Implemented | `src/lib/signals/recurrence-count.ts:103-160`; `src/lib/data/report-recurrence.ts:154-182` |
| RN-14 uses the full issuer history outside the filter | Implemented | Q1 selects every request of S flagged `inFilter` (`report-recurrence.ts:71-85`); only `inFilter` requests become keys (`recurrence-count.ts:155-157`) |
| Only the integer leaves the server layer | Implemented | `listReportRecurrence` returns `ReadonlyMap<number, number>`; `ReportRequestRow` has no `estudianteId` (`report-requests.ts:36-46`); no `estudianteId` in the page, table, route or workbook files |
| CR-DET-1 8 columns, Recurrences after CIF | Implemented | `requests-table.tsx:70,85`; `page.tsx:143,242` |
| CR-XLS-2 workbook, number cell, 8 columns | Implemented | `build-workbook.ts:45-54,62,72-98`; `route.ts:100,126` |
| Export fails and no audit row on a failed read | Implemented | `listReportExport` throws inside the route `try`; `recordReportDownload` runs only after the build (`route.ts:86-162`) |
| Screen degrades on a failed read | Implemented | `report-requests.ts:250-280` (single `try`, `DEGRADED`) |
| CR-LIMIT-1 recurrence is the only RN-14 figure | Implemented | no change to the dashboard files |

### Coherence (Design)
| Decision | Followed? | Notes |
|----------|-----------|-------|
| Call `evaluateRecurrence` as-is, widen `documents` | Yes, with a documented deviation | `issuer.ts:61-68`: the type is `Pick` of extraction intersected with `Partial` of the rest, not a bare `Pick` (a bare `Pick` broke existing `issuer.test.ts` literals); recorded in tasks 6.1 |
| Current side via `toEffectiveRow`, excluding `no_aplica` | Yes | `recurrence-count.ts:57-74,146` |
| History side mirrors `readIssuerHistory`, pinned by the parity test | Yes | `historyIssuer`, `presentedBefore` (`recurrence-count.ts:81-94`); integration parity passed on a branch |
| Output key `solicitudId` to count; a student key never leaves the module | Yes | `recurrence-count.ts:155-157` |
| No `?? 0` fallback for a missing id | Yes | `recurrenceOf` throws `recurrence_missing` (`report-requests.ts:234-241`); no `?? 0` in any production file of the change |
| Whole-filter pass per page view, looked up by page ids | Yes | `report-requests.ts:257-264`; skipped when `total === 0` |
| Scope is the first term of the student set S | Yes | `buildReportWhere` puts `reportInScope` first (`report-scope-sql.ts:114-116`); S built from it (`report-recurrence.ts:47-52`); pinned by `report-recurrence.test.ts:59-72` |
| S and R are subqueries, never id lists; no LIMIT | Yes | `report-recurrence.ts:63-68,81-84,121,143`; `report-recurrence.test.ts:109-125` |
| xlsx: Recurrences column 3, numeric cell, widths [28,14,14,24,22,28,14,56], wrapText on cell 8 | Yes | `build-workbook.ts:62,75,90,97`; asserted in `build-workbook.test.ts` |
| Table cell `tabular-nums` after CIF | Yes | `requests-table.tsx:85` |
| i18n `detail.columns.recurrences`: es "Reincidencias", en "Recurrences" | Yes | `i18n/es.json:1915`, `i18n/en.json:1915`; pinned by `src/i18n/reports-messages.test.ts:132-139` |
| Roadmap: row #20 added, RF-13 (c) removed from row 5 | Yes | `docs/roadmap.md` row 5 now "RF-05 (a) a (d); RN-07 ..."; row 20 `report-recurrence` covers RF-13 (c), (d); RN-14; RNF-01, RNF-06, status pendiente; the row-7 note now points RF-13 (c) to `report-recurrence` (#20); a new notes bullet describes the change |
| `signals.ts` untouched | Yes | not in `git status` |
| Signals allowlist for the read-only data module | Accepted by the user | `READ_ONLY_SIGNAL_READERS` in `display-only.test.ts:76-82`, with a test that the exempt module holds no write call (`display-only.test.ts:173-185`) |

### Strict TDD notes
- The `apply-progress` artifact was not available to this verifier (Engram not accessible). The "TDD Cycle Evidence" table could not be cross-checked. RED/GREEN ordering is attested only by the task list (every RED task precedes its GREEN task) and by the fact that every test file named by a RED task exists and passes now.
- Test layer: 4 new files (3 unit, 1 integration); the integration file is excluded from `npm test` by design and was proven on a disposable branch.
- Assertion quality scan of the new and changed tests: no tautologies and no ghost loops over possibly-empty collections found; the `structure.test.ts` and `display-only.test.ts` additions assert non-empty text lengths first.

### Issues Found
**CRITICAL**:
1. CR-LIMIT-1 scenario "No recidivism on the dashboard" has no test that asserts the absence of a recidivism figure, column or placeholder on `/reports`. The only related case, "shows the three rankings, each in its own card with one h2" in `src/app/(dashboard)/reports/page.test.tsx`, would still pass if a figure were added inside a card. The CR-LIMIT-1 text is part of this delta, so the gate applies. The gap is inherited from the archived change, the dashboard files are untouched here and the implementation is correct, so this is a test-only gap with a one-assertion fix: the dashboard renders no "Reincidencias" or "Recurrences" text, in both locales.

**WARNING**:
1. The Strict TDD evidence table (`apply-progress`) is not verifiable here; TDD compliance rests on task ordering and passing tests.
2. Documented design deviation: `RecurrenceInput.documents` is a `Pick` of extraction intersected with a `Partial` of the rest, not a bare `Pick` as `design.md` states (`src/lib/signals/issuer.ts:61-68`). Recorded in tasks 6.1 but `design.md` was not updated. No spec impact.
3. `openspec/changes/report-recurrence/tasks.md:50` keeps a stale line ("Apply note: not run ... Left open on purpose.") directly under the line that records the task 2.6 run. It contradicts the checked task.
4. Performance is not proven at scale: task 2.6 ran on 4 requests, every `Solicitud` access was a Seq Scan, and `Solicitud.EstudianteId` has no index. The tasks note already assigns scaling to the RNF-09 load test. The new `docs/roadmap.md` bullet (line 255) still says the EXPLAIN ANALYZE is yet to be done, which is now stale.

**SUGGESTION**:
1. `design.md` File Changes lists `src/i18n/{es,en}.json`; the real files are `i18n/{es,en}.json` (already noted in tasks 6.1).
2. Size: about 660 changed lines in tracked files plus 5 new files, over the 400-line budget. The user accepted `size:exception`; state it in the PR description.
3. Repo-wide `npm run lint` and `npm run format:check` cannot be green on this CRLF Windows checkout; confirm them in CI (LF) before merge.
4. The parity test mocks `listReportRecurrence`, so the screen/file parity of the real count rests on the integration test; keep it in any CI integration job.
5. At archive: set `docs/roadmap.md` row 20 to `archivado`, and apply the editorial spec change (remove the "RF-13 (c) recidivism is OUT of scope" bullet at `openspec/specs/coordination-reports/spec.md:19-20` and rewrite the sentence at line 191 "No recidivism figure, column or placeholder MAY appear in any view", which CR-LIMIT-1 now replaces).

### Verdict
FAIL

1 CRITICAL, 4 WARNING, 5 SUGGESTION. Type-check and all 11021 unit tests pass, and every scenario of the changed behavior has a passing covering test. The gate fails only because the inherited CR-LIMIT-1 scenario "No recidivism on the dashboard" has no covering test. One assertion on the dashboard test closes it; then the change is archive-ready (PASS WITH WARNINGS).
