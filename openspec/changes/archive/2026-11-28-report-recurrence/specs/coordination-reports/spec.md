# Delta for Coordination Reports

Covers: RF-13 (c, d), RN-14, RNF-01, RNF-06 (`docs/requirements.md`). RN-15 is
respected: nothing is persisted. Slice tag **[S4]**.

## Purpose (editorial change, applied at archive)

- Remove the bullet "RF-13 (c) recidivism is OUT of scope ..." and its follow-up
  note. RF-13 (c) is now covered by CR-REC-1. Add RF-13 (c) and RN-14 to the
  traceability list.
- Keep the remark that the student ranking is not RN-14 recidivism.

## ADDED Requirements

### Requirement: CR-REC-1 Per-student recurrence count (RF-13 c, RN-14) [S4]

Each report row MUST carry an integer recurrence count for its student: the
number of that student's requests inside the report filter on which the RN-14
issuer-recurrence signal is present. The count is per request, not per issuer
group. RN-14 for a request MUST use the student's full issuer history, even when
that history lies outside the filter; the filter only selects which requests are
counted. The count MUST cover the whole filter, never only the visible page, and
the screen and the workbook MUST show the same value per student. A student
with no signal MUST show `0`. The count is repeated on each of the student's
rows, never summed; the total stays the number of requests. Only the integer
MAY leave the server layer (no student identifier in any row payload).

#### Scenario: Four requests, threshold 3

- GIVEN a student with 4 in-filter requests from the same issuer and threshold 3
- WHEN the report is built
- THEN the count is 2 (the 3rd and the 4th) on each of that student's rows

#### Scenario: Full history outside the filter

- GIVEN 2 earlier same-issuer requests outside the filter and 1 inside it
- WHEN the filter selects only the later one
- THEN RN-14 is present on it and the count is 1

#### Scenario: Whole-filter count on any page

- GIVEN a student whose rows fall on pages 1 and 2, and the workbook for the same filter
- WHEN page 2 and the workbook are produced
- THEN both show the same count as page 1

#### Scenario: Explicit zero

- GIVEN a student with no request where RN-14 is present
- WHEN the report is built
- THEN the column shows `0`, not blank

#### Scenario: No leak across careers

- GIVEN a student of career B with same-issuer requests and a coordinator of career A
- WHEN any report view or the workbook is built
- THEN no row, count or identifier of that student appears, and no other career contributes to any count

#### Scenario: Export fails on a failed read

- GIVEN the recurrence read fails
- WHEN the workbook is requested
- THEN the route fails, returns no workbook bytes and writes no download audit row

#### Scenario: Screen degrades on a failed read

- GIVEN the recurrence read fails
- WHEN `/reports/requests` renders
- THEN the shared degraded alert is shown, with no rows, zeros or error boundary

## MODIFIED Requirements

### Requirement: CR-DET-1 Detail rows and columns (RF-13 b, c) [S2]

`/reports/requests` MUST list one row per in-scope request in a visible state,
whatever its state, with: student name, CIF, recurrences (CR-REC-1, right after
CIF), cause, state, absence dates, submission date, and the classes with teacher
and period joined in one cell (8 columns). Filtering by period or teacher MUST
NOT multiply rows. The cause MUST appear here and never on the dashboard.
(Previously: 7 columns, no recurrences.)

#### Scenario: One row per request

- GIVEN a request with three pairs of two teachers
- WHEN the detail lists it
- THEN it is one row whose classes cell holds all three pairs with teacher and period

#### Scenario: Borrador and other careers excluded

- GIVEN a `borrador` and a request of another career
- WHEN the detail lists
- THEN neither appears and `rechazada` or `devuelta` requests do appear

#### Scenario: Recurrences after CIF

- GIVEN a student with two rows and count 2
- WHEN the detail lists them
- THEN each row shows `2` in the column right after CIF

### Requirement: CR-XLS-2 Workbook content (RF-13 a, b, c) [S3]

The workbook MUST be in the user's locale and hold: a data sheet with one row per
matching request (all pages) with the CR-DET-1 columns, including Recurrences
right after CIF (8 columns); and a summary with the applied filters and the
total. Text cells MUST stay text, so a value beginning with `=`, `+`, `-` or `@`
is never a formula. An empty result MUST still download, with the headers and
total 0. (Previously: 7 columns, no recurrences.)

#### Scenario: Locale, summary, formula-like text

- GIVEN a locale `en`, a filter on period, and a student name `=1+1`
- WHEN the workbook is read back
- THEN headers and labels are English, the summary lists the period and the total, and the name is text

#### Scenario: Empty download

- GIVEN filters matching nothing
- WHEN the route is called
- THEN a workbook with headers and total 0 is returned

#### Scenario: Recurrences column

- GIVEN a student with count 2 and two rows
- WHEN the workbook is read back
- THEN the Recurrences header follows CIF, both rows hold the number `2`, and the total is the row count

### Requirement: CR-LIMIT-1 Documented limitations [S1]

The teacher MUST be the live `Grupo.DocenteId`, not a snapshot; reassigning a
group MUST therefore change past rows. The career MUST be the student's current
career (CR-SCOPE-1). Both MUST be stated in this spec, the design and the
archive notes. The recurrence column of CR-REC-1 is the only RN-14 figure in the
report views; no other recidivism figure, column or placeholder MAY appear.
(Previously: no recidivism figure, column or placeholder at all.)

#### Scenario: Reassigned group

- GIVEN a counted pair whose group is reassigned from teacher T1 to T2
- WHEN the ranking is built
- THEN the pair counts for T2 and not for T1

#### Scenario: No recidivism on the dashboard

- GIVEN the dashboard `/reports`
- WHEN it renders
- THEN it shows no recidivism figure, column or placeholder
