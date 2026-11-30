# Design: Report Recurrence Count

## Technical Approach

Batch enrichment in the data layer (proposal approach 1). Three set queries read every request, document and period of the filter's students. A pure module rebuilds each request's `readIssuerHistory` result in memory and calls the unchanged `evaluateRecurrence`. Only `Map<solicitudId, number>` leaves the data layer. Covers RF-13 (c, d), RN-14, RNF-01, RNF-06.

## Architecture Decisions

| Topic                                                          | Option                                                                                                                                                                                                                                                                                       | Tradeoff                                                      | Decision                                                                     |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Shared RN-14 core                                              | Extract a new core from `evaluateRecurrence`                                                                                                                                                                                                                                                 | Two call shapes, churn in `issuer.test.ts`                    | Rejected                                                                     |
|                                                                | Call `evaluateRecurrence` as-is. Export `RecurrenceInput` and widen `documents` to `readonly (Pick<SignalDocument, "extraction"> & Partial<Omit<SignalDocument, "extraction">>)[]` (a bare `Pick` broke excess-property checks on the existing `issuer.test.ts` literals; adjusted in apply) | Type widening only, existing callers and tests unchanged      | **Chosen**                                                                   |
| Current-side issuer                                            | Re-derive in SQL                                                                                                                                                                                                                                                                             | Forks MD-21                                                   | Rejected                                                                     |
|                                                                | Build `ExtractionRowView` + `ManualFields` per document and call `toEffectiveRow` (as `listExtractions` does, excluding `no_aplica`)                                                                                                                                                         | Selects all 5 manual fields                                   | **Chosen**                                                                   |
| History side                                                   | Mirror `readIssuerHistory` in TS: same student, `presentadaEn` set, `(presentadaEn, id)` strictly earlier, a pair in the period, any state, documents valid / not retired / student-uploaded / not special format, issuer `coalesce(manual, ocr)` non-null                                   | Filters are duplicated                                        | **Chosen**, pinned by the parity test                                        |
| Output key                                                     | `solicitudId` → the student's count                                                                                                                                                                                                                                                          | Keeps `estudianteId` server-side                              | **Chosen** (a student key never leaves the module)                           |
| Screen count                                                   | Compute for the whole filter, look up the page ids                                                                                                                                                                                                                                           | One whole-filter pass per page view                           | **Chosen** (CR parity with the xlsx)                                         |
| Missing id in map (a request entered the filter between reads) | `?? 0`                                                                                                                                                                                                                                                                                       | Writes a false zero                                           | Rejected. The lookup throws, so the screen is degraded and the export fails. |
| xlsx cell type                                                 | Number cell                                                                                                                                                                                                                                                                                  | Sortable, not student-controlled, so there is no formula risk | **Chosen**                                                                   |
| `signals.ts`                                                   | Extract shared SQL terms                                                                                                                                                                                                                                                                     | Touches `loadSignals`                                         | Not in scope. Parity test instead.                                           |

## Data Flow

```
buildReportWhere(scope, filters, VISIBLE_STATES)  -- scope is the first term
   └─ S = SELECT EstudianteId FROM Solicitud WHERE <where>          (subquery)
      R = SELECT Id FROM Solicitud WHERE EstudianteId IN S          (subquery)
Q1 requests: id, estudianteId, presentadaEn, inFilter (id IN filter subquery)
             WHERE estudianteId IN S
Q2 documents: solicitudId, ocr estado/emisor, 5 manual fields, formatoEspecial
             WHERE solicitudId IN R AND valido AND not retired AND subidoPorId IS NULL
Q3 periods:  DISTINCT solicitudId, grupo.periodo WHERE solicitudId IN R
   │ (Promise.all, then throw on any failure)
   ▼
countRecurrences(pure) ─ per inFilter request: periods, current docs, history
   └─ evaluateRecurrence(...).outcome === "present" → sum per student
   ▼
Map<solicitudId, count>  (every inFilter id, explicit 0)
   ├─ loadReportRequests (try): row.recurrences = map.get(id) ?? throw → DEGRADED
   └─ listReportExport: same; throws → route answers with no file
```

There is no cross-career leak. The scope is a property of the student (their current `CarreraId`), so S only contains in-scope students. Every request of an in-scope student belongs to that student, and the histories never join on another student. Q1 and Q2/Q3 use subqueries, not id lists, so there is no parameter-limit risk.

## File Changes

| File                                                                 | Action | Description                                                                                                                                           |
| -------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/signals/issuer.ts`                                          | Modify | Export `RecurrenceInput`. Widen `documents`.                                                                                                          |
| `src/lib/signals/recurrence-count.ts`                                | Create | Pure `countRecurrences(requests, documents, periods, params)`. It builds the histories and the current docs and returns `Map<solicitudId, number>`.   |
| `src/lib/data/report-recurrence.ts`                                  | Create | `server-only`. Q1–Q3 builders (exported for SQL tests) and `listReportRecurrence(scope, filters, params = DEFAULT_SIGNAL_PARAMS)`. Throws on failure. |
| `src/lib/data/report-requests.ts`                                    | Modify | `ReportRequestView.recurrences: number`. Added to the `Promise.all` of `loadReportRequests`; skipped when `total === 0`. Same for `listReportExport`. |
| `src/lib/reports/build-workbook.ts`                                  | Modify | `WorkbookRow.recurrences: number` and `columns.recurrences`. Column 3. `COLUMN_WIDTHS = [28, 14, 14, 24, 22, 28, 14, 56]`. `wrapText` on cell 8.      |
| `src/app/api/reports/justifications/route.ts`                        | Modify | `rowOf` passes `recurrences`. Adds the label.                                                                                                         |
| `src/app/(dashboard)/reports/requests/{page.tsx,requests-table.tsx}` | Modify | Row and column type `recurrences`. Cell after CIF (`tabular-nums`).                                                                                   |
| `i18n/{es,en}.json`                                                  | Modify | `detail.columns.recurrences`: "Reincidencias" / "Recurrences".                                                                                        |
| `docs/roadmap.md`                                                    | Modify | Row #20 `report-recurrence`. Removes RF-13 (c) from row 5.                                                                                            |

## Interfaces / Contracts

```ts
export async function listReportRecurrence(
  scope: ReportScope,
  filters: ReportFilters,
  params?: SignalParams,
): Promise<ReadonlyMap<number, number>>; // solicitudId -> student's count
```

## Testing Strategy

| Layer       | What                                                                                                                                 | Approach                                                                                                                                                                                                                                                                                                                                              |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit        | `countRecurrences`                                                                                                                   | 4 same-issuer requests, threshold 3 → 2 on each row. Filter subset: the full history still counts. Doubled letter / accents. Manual over OCR. Non-`completada` OCR. Multi-period → not present. `formatoEspecial` counts only on the current side. Null `presentadaEn`. Explicit 0.                                                                   |
| Unit        | `issuer.test.ts`                                                                                                                     | Unchanged, stays green.                                                                                                                                                                                                                                                                                                                               |
| Unit        | Q1–Q3 SQL                                                                                                                            | `toSQL()`: the scope is the first term of S. No `LIMIT`.                                                                                                                                                                                                                                                                                              |
| Unit        | `report-requests.test.ts`, `structure.test.ts`                                                                                       | `vi.mock("@/lib/data/report-recurrence")`, so the scripted DB order is untouched. Failure → `DEGRADED`. Missing id → `DEGRADED`. Export throws. Update the pinned call order.                                                                                                                                                                         |
| Unit        | `build-workbook.test.ts`, `route.test.ts`, `parity.test.tsx`, `requests-table.test.tsx`, `page.test.tsx`, `reports-messages.test.ts` | 8 columns. Header after CIF. `0` rendered. Number cell read back. Failed read → no file.                                                                                                                                                                                                                                                              |
| Integration | Parity vs `loadSignals`                                                                                                              | `src/lib/data/integration/report-recurrence.integration.test.ts`. Seeds the cases above plus a second-career student. Asserts that each student's map count equals the number of their in-filter requests whose `loadSignals` rn14 is `present`, and that the other career is absent. It needs a disposable Neon branch and the owner's explicit yes. |

## Threat Matrix

N/A. No routing, shell, subprocess, VCS/PR automation, executable-file classification or process-integration boundary.

## Migration / Rollout

No migration required. Performance: `Solicitud.EstudianteId` has no index. Q1 is one sequential scan with a hash semi-join. Q2 and Q3 probe `R`. The cost is constant in queries and linear in the students' requests. This is measured with read-only `EXPLAIN ANALYZE` on a branch. No index can be added (no migration).

## Open Questions

- None blocking.
