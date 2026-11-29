# Tasks: Report Recurrence Count

Covers RF-13 (c, d), RN-14, RNF-01, RNF-06. Strict TDD: every RED task precedes its GREEN task. Scenario IDs below are the spec scenario titles.

## Review Workload Forecast

| Field                   | Value                                                  |
| ----------------------- | ------------------------------------------------------ |
| Estimated changed lines | 700-900 (about 250 production, 450-600 tests and docs) |
| 400-line budget risk    | High (800-line session budget: Medium)                 |
| Chained PRs recommended | Yes                                                    |
| Suggested split         | PR 1 (units 1-2) -> PR 2 (units 3-5) -> PR 3 (unit 6)  |
| Delivery strategy       | single-pr                                              |
| Chain strategy          | pending                                                |

Decision needed before apply: Yes
Chained PRs recommended: Yes
Chain strategy: pending
400-line budget risk: High

Under `single-pr`, apply needs an accepted `size:exception`, or the user switches to a chain strategy.

### Suggested Work Units

| Unit | Goal                   | Likely PR | Focused test command                                 | Runtime harness                                  | Rollback boundary                            |
| ---- | ---------------------- | --------- | ---------------------------------------------------- | ------------------------------------------------ | -------------------------------------------- |
| 1    | Pure core (1.x)        | PR 1      | `npx vitest run src/lib/signals`                     | N/A, pure functions                              | `issuer.ts`, `recurrence-count.ts`           |
| 2    | Data layer (2.x)       | PR 1      | `npx vitest run src/lib/data`                        | Integration task 2.5 (needs yes)                 | `report-recurrence.ts`, `report-requests.ts` |
| 3    | Workbook + route (3.x) | PR 2      | `npx vitest run src/lib/reports src/app/api/reports` | Download xlsx from `/api/reports/justifications` | `build-workbook.ts`, `route.ts`              |
| 4    | Screen + i18n (4.x)    | PR 2      | `npx vitest run "src/app/(dashboard)/reports"`       | Open `/reports/requests`                         | Table, page, i18n                            |
| 5    | Docs (5.x)             | PR 3      | N/A                                                  | N/A, docs only                                   | `docs/roadmap.md`                            |

## Phase 1: Pure core

- [x] 1.1 RED: add to `src/lib/signals/issuer.test.ts` a type-level case calling `evaluateRecurrence` with documents carrying only `extraction`. Confirm the existing cases stay green.
- [x] 1.2 GREEN: in `src/lib/signals/issuer.ts` export `RecurrenceInput` and widen `documents` to `readonly Pick<SignalDocument, "extraction">[]`.
- [x] 1.3 RED: create `src/lib/signals/recurrence-count.test.ts`. Cases: 4 requests, threshold 3 gives 2 on each row; a filter subset keeps the full history; doubled letter and accents; manual over OCR; non-`completada` OCR; multi-period is not present; `formatoEspecial` counts only on the current side; null `presentadaEn`; explicit 0. (Four requests, threshold 3; Full history outside the filter; Explicit zero)
- [x] 1.4 GREEN: create `src/lib/signals/recurrence-count.ts` with pure `countRecurrences(requests, documents, periods, params)` returning `Map<solicitudId, number>`. It uses `toEffectiveRow` and `evaluateRecurrence`.

## Phase 2: Data layer

- [x] 2.1 RED: create `src/lib/data/report-recurrence.test.ts`. Assert via `toSQL()` that the scope is the first term of S and that Q1-Q3 have no `LIMIT`. Assert that a failed query rejects. (No leak across careers; Export fails on a failed read)
- [x] 2.2 GREEN: create `src/lib/data/report-recurrence.ts` (`server-only`) with the Q1-Q3 builders and `listReportRecurrence(scope, filters, params?)`. It runs `Promise.all` and throws on failure.
- [x] 2.3 RED: extend `src/lib/data/report-requests.test.ts` and `structure.test.ts`. Add `vi.mock("@/lib/data/report-recurrence")`, update the pinned call order, then cover: a row carries `recurrences`; a missing id gives `DEGRADED`; a read failure gives `DEGRADED`; export throws; skipped when `total === 0`. (Whole-filter count on any page; Screen degrades on a failed read)
- [x] 2.4 GREEN: in `src/lib/data/report-requests.ts` add `ReportRequestView.recurrences` and wire the call into `loadReportRequests` and `listReportExport`. The lookup throws on a missing id.
- [x] 2.5 (Run 2026-11-28 with the user's yes, on the disposable Neon branch `it-report-recurrence` forked from production: 1 file, 2 tests passed.) **REQUIRES the user's explicit yes before it runs on any Neon branch.** Create `src/lib/data/integration/report-recurrence.integration.test.ts`. It seeds the unit cases plus a second-career student and asserts the map count equals the in-filter `loadSignals` rn14 `present` count, with the other career absent. Run with `npm run test:integration` on a disposable branch only. (No leak across careers; Whole-filter count on any page)
  - Apply note: the file is written and type-checks. The user approved the run on 2026-11-28 and it passed (see above).
- [x] 2.6 **Read-only `EXPLAIN ANALYZE` of Q1-Q3 on a branch. Needs the user's yes per command.** Record the plan in the PR notes.
  - Run on 2026-11-28 with the user's yes, on branch `it-report-recurrence` (production data, CarreraId 13). Execution times: Q1 0.073 ms, Q2 0.135 ms, Q3 0.089 ms. Every `Solicitud` access is a Seq Scan. With only 4 requests in the database, that is the planner's choice for tiny tables, not evidence about the missing `EstudianteId` index. Scaling is not proven; that belongs to the RNF-09 load test.

## Phase 3: Workbook and route

- [x] 3.1 RED: update `src/lib/reports/build-workbook.test.ts` for 8 columns, the header after CIF, the numeric cell `2` read back, and `wrapText` on cell 8. (Recurrences column; Locale, summary, formula-like text; Empty download)
- [x] 3.2 GREEN: in `src/lib/reports/build-workbook.ts` add `WorkbookRow.recurrences` and `columns.recurrences`, with `COLUMN_WIDTHS = [28, 14, 14, 24, 22, 28, 14, 56]` and the number cell.
- [x] 3.3 RED: update `src/app/api/reports/justifications/route.test.ts` and `parity.test.tsx`. A failed read gives no bytes and no audit row; screen and xlsx agree. (Export fails on a failed read; Whole-filter count on any page)
- [x] 3.4 GREEN: in `src/app/api/reports/justifications/route.ts`, `rowOf` passes `recurrences` and the label.

## Phase 4: Screen and i18n

- [x] 4.1 RED: update `requests-table.test.tsx`, `page.test.tsx` and `src/i18n/reports-messages.test.ts`. The cell after CIF shows `2` and `0`; es and en keys exist; degraded alert. (Recurrences after CIF; Explicit zero; Screen degrades on a failed read; One row per request)
- [x] 4.2 GREEN: update `src/app/(dashboard)/reports/requests/requests-table.tsx` and `page.tsx` (`tabular-nums` cell). Add `detail.columns.recurrences` to `src/i18n/es.json` ("Reincidencias") and `en.json` ("Recurrences").

## Phase 5: Docs

- [x] 5.1 In `docs/roadmap.md` add row #20 `report-recurrence`, covering RF-13 (c, d), RN-14, RNF-01, RNF-06. Remove RF-13 (c) from row 5.

## Phase 6: Verification

- [x] 6.1 Run `npm run typecheck`, `npm run lint`, `npm run format:check` and `npm test` (all green, including `issuer.test.ts` unchanged). Do not run `npm run build` against any DB.
  - Apply result: `npm run typecheck` exit 0; `npm test` 402 files, 11021 tests passed; `eslint` and `prettier --check src i18n` clean when line endings are ignored (this Windows checkout is CRLF, so the stock `npm run lint` and `npm run format:check` fail on every file, before and after this change); the only other findings are pre-existing (`docs/utils/ocr-spike/*.mjs`, `app-sidebar.tsx` unused import, `docs/roadmap.md` table width).
  - Apply deviations: `RecurrenceInput.documents` is `Pick<SignalDocument, "extraction"> & Partial<Omit<SignalDocument, "extraction">>` (a bare `Pick` broke the existing `issuer.test.ts` literals under excess-property checks). `src/lib/signals/display-only.test.ts` now exempts `src/lib/data/report-recurrence.ts` (read-only) from the "no data module imports the signals" guard, with a test that the exempt module holds no write call. The i18n files live at `i18n/{es,en}.json`, not `src/i18n/`.
