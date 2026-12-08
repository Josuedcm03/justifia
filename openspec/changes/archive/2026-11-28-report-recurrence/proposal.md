# Proposal: Report Recurrence Count

## Intent

RF-13 (c) is unbuilt: `coordination-reports` left it out, and roadmap row 5 claims it after archive. Coordinators cannot see which students repeat an issuer (RN-14) when they review or export requests. Add a per-student recurrence count to the report screen and the xlsx. Deadline: 2026-12-01.

Covers: RF-13 (c), (d); RN-14; RNF-01, RNF-06 (docs/requirements.md). RNF-11 does not apply (student screens only).

## Scope

### In Scope
- **Count rule.** Per student: their requests inside the report filter where the RN-14 signal is present. 4 same-issuer requests, threshold 3, gives 2. A request's RN-14 uses its full history, even outside the filter.
- **Column.** "Recurrences" right after CIF, on the Requests sheet and on the `/reports/requests` table. Repeated on each of the student's rows; never summed. Zero shows as `0`.
- **Whole-filter count.** The screen is paginated, but the count covers the whole filter. Screen and xlsx agree.
- **Failure.** A failed recurrence read fails the export and degrades the screen. It never writes zeros.
- es/en keys; roadmap row #20 `report-recurrence`; remove RF-13 (c) from row 5.

### Out of Scope
- Schema changes, migrations, indexes, persisted counters (RN-15).
- Configurable threshold UI (row 8 `normative-parameters`).
- Ranking or Summary changes; the total stays `rows.length`.
- Changing RN-14 behavior in `validation-signals`.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `coordination-reports`: new recurrence requirement; CR-DET-1 and CR-XLS-2 gain the column; Purpose drops the RF-13 (c) exclusion.

## Approach

Exploration approach 1: batch enrichment in the data layer.
- New `src/lib/data/report-recurrence.ts`: 2-3 set queries (students via `IN (buildReportWhere)` subquery, same filters as `readIssuerHistory`), histories built in memory.
- Small refactor in `src/lib/signals/issuer.ts` so both paths share one RN-14 core.
- Only an integer leaves the data layer; `estudianteId` stays server-side.

Rejected: `loadSignals` per row (N+1); SQL (forks `issuerKey` normalization).

## Affected Areas

| Area | Impact |
|------|--------|
| `src/lib/signals/issuer.ts` | Modified (shared core) |
| `src/lib/data/report-recurrence.ts` | New |
| `src/lib/data/report-requests.ts` | Modified |
| `src/lib/reports/build-workbook.ts` | Modified (column, widths, wrapText 7 to 8) |
| `src/app/api/reports/justifications/route.ts` | Modified |
| `src/app/(dashboard)/reports/requests/**` | Modified |
| `src/i18n/{es,en}.json`, `docs/roadmap.md` | Modified |

**DB schema: NO.** No frozen files.

## Risks

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| Batch filters drift from `readIssuerHistory` | Med | Shared core; parity test |
| New per-student aggregate leaks across careers | Low | Scope first; no-leak scenario |
| Unindexed `EstudianteId` scan | Low | Set queries; measure |
| Test churn (7-column pins) | High | Update in the same unit |

## Rollback Plan

Revert the PR. No data, schema or audit format touched.

## Dependencies

- None.

## Success Criteria

- [ ] Each row shows its student's count; the 4-request, threshold-3 case shows 2.
- [ ] Screen (any page) and xlsx show the same count per student.
- [ ] No-recurrence students show `0`; a failed read never shows zeros.
- [ ] Other careers never contribute to a count.
- [ ] `issuer.test.ts` stays green.

## Proposal question round (confirmed by the user)

1. Count unit: requests with the RN-14 signal, not issuer groups.
2. Screen and xlsx, whole-filter count.
3. Column after CIF in both.
4. Explicit `0`.
