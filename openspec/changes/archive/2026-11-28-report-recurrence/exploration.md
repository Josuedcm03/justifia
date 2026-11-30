# Exploration: report-recurrence (RF-13 c)

## Current state

- `coordination-reports` (archived 2026-11-18) built RF-13 (a), (b) and (d). It deliberately left (c) out (decision D-D: no empty recidivism column).
- `validation-signals` (roadmap row 5) was archived 2026-11-02 and never addressed RF-13. RF-13 (c) was added to row 5 on 2026-11-18, after the row was already archived. The pointer is dangling, and nobody built (c). The fix is a new roadmap row (#20).
- `openspec/changes/coordination-reports/` holds only empty, untracked directories. It is a stale ghost; the real change is `openspec/changes/archive/2026-11-18-coordination-reports`.

### RN-14 (`src/lib/signals/issuer.ts`, `evaluateRecurrence(input, params)`, pure)

- RN-14 is evaluated per request. Its inputs are:
  - the request id;
  - the current documents;
  - the distinct periods;
  - the history of earlier presented requests of the same student and period, as `{solicitudId, issuer}`;
  - `params.issuerRecurrenceThreshold`.
- The request is not evaluable, and counts as not present, when it has no single period, no documents or no issuer.
- When it is evaluable, RN-14 counts the distinct requests per `issuerKey`: this request plus its history. The signal is present when the top count is at least the threshold.
- "Earlier" means earlier by `(presentadaEn, id)`, so a later request never changes an earlier result. With 4 requests from the same issuer and a threshold of 3, the signal is present on 2 requests (the 3rd and the 4th).
- The threshold is `DEFAULT_SIGNAL_PARAMS.issuerRecurrenceThreshold = 3`, which already arrives through `params`.
- `loadSignals` (`src/lib/data/signals.ts`) is the only reader. It costs about 6 queries per request.
- `readIssuerHistory` keeps requests that:
  - share `estudianteId`;
  - have `presentadaEn` set and earlier than the reference;
  - share a pair in the period;
  - are in any state.
- `readIssuerHistory` keeps documents that are valid, not retired, uploaded by the student and not in special format. The issuer is `coalesce(manual, ocr)`.

### Scope

- The career scope is the student's current `Usuario.CarreraId`.
- The RN-14 history is keyed by `estudianteId`, so it never crosses students or careers. Only an integer leaves the data layer.

### Report

- The report has one row per request. The data path is:
  1. `requestsExportQuery` (no LIMIT, same `buildReportWhere` as the count);
  2. `listReportExport`;
  3. `route.ts` `rowOf`;
  4. `buildWorkbook`.
- The Requests sheet has 7 columns. The Summary total is `rows.length`.
- `ReportRequestRow` does not select `estudianteId`; it only carries the snapshot name and CIF.
- The screen also has 7 columns and 25 rows per page. It is fail-soft, while the export is fail-loud.
- `Solicitud.EstudianteId` has no index, and no migration is allowed. `readIssuerHistory` already filters by that column.

## Approaches

1. **Batch enrichment in the data layer reusing the RN-14 core (recommended).**
   - Run 2-3 set-based queries for the students' presented requests, periods and effective issuers, with the same filters as `readIssuerHistory`.
   - Select the students with `estudianteId IN (subquery of buildReportWhere)`, and put the scope first.
   - Build the histories in memory, evaluate them with the shared RN-14 core, and sum `present` per student.
   - Pros: a constant number of queries, one RN-14 logic, only a count leaves the data layer, no schema change.
   - Cons: the history filters are duplicated, so they can drift (mitigate with a parity integration test). Needs a small `issuer.ts` refactor. The query has no index.
2. **Call `loadSignals` per exported request.** Rejected: about 6 queries per row, unbounded (N+1).
3. **Compute it in SQL.** Rejected: `issuerKey` normalization lives in TypeScript (no `unaccent`), so SQL would fork RN-14.

Persisting a counter is ruled out by RN-15 and by the no-migration rule.

## Decisions for the spec

1. The unit of signal: per request (the student's requests inside the filter where RN-14 is present), or the number of (period, issuer) groups that reached the threshold.
2. Filters only select requests. A request's RN-14 uses its full history, even when that history falls outside the filter.
3. The count is a column on the Requests sheet, repeated on each of the student's rows. It is not summed, and the total stays `rows.length`.
4. `estudianteId` stays server-side only. It never appears in `WorkbookRow` or `RequestsTableRow`.
5. Open question: does the column go in the export only, or on the screen too?

## Affected areas

- `src/lib/signals/issuer.ts` (small refactor)
- `src/lib/data/report-recurrence.ts` (new)
- `src/lib/data/report-requests.ts`
- `src/lib/reports/build-workbook.ts`
- `src/app/api/reports/justifications/route.ts`
- `src/i18n/es.json`, `src/i18n/en.json` (new key only)
- `docs/roadmap.md`

No frozen file changes. No migration.

## Tests to extend

- `build-workbook.test.ts`: it hard-codes 7 columns.
- `report-requests.test.ts`: its scripted DB double depends on query order.
- `route.test.ts` and `parity.test.tsx`
- `reports-messages.test.ts`
- `issuer.test.ts`: must stay green.
- `structure.test.ts`: pins the call order.
- An optional real-DB parity test in `src/lib/data/integration/`. It needs a disposable Neon branch and the owner's yes.

## Risks

- The unit of signal changes the numbers.
- The batch logic can drift from `readIssuerHistory`.
- The coordination gains a new per-student aggregate, so a no-leak scenario is needed.
- History follows a student who changed career (existing CR-2 behavior).
- The query has no index.
- Test churn.
- A failed recurrence read must fail the export, not write zeros.
- Roadmap row 5 needs fixing.

No blocker.
