# Archive Report: register-audit (RNF-06 (a))

**Archived on**: 2026-11-29
**Archived to**: `openspec/changes/archive/2026-11-29-register-audit/`
**Artifact store**: hybrid (openspec files + Engram)
**Close status**: archived and closed. Nothing is committed or pushed by this archive step.

## Artifacts Read (traceability)

Engram observations, read in full via `engram export` (the Engram MCP tool was not exposed in the archive session, so the CLI was used; content was not taken from search previews):

| Topic key | Observation ID | Read |
|-----------|----------------|------|
| `sdd/register-audit/proposal` | 402 | yes |
| `sdd/register-audit/spec` | 403 | yes |
| `sdd/register-audit/design` | 404 | yes |
| `sdd/register-audit/tasks` | 405 | yes |
| `sdd/register-audit/verify-report` | 414 | yes (header and issues sections read; verdict verified against the on-disk file) |
| `sdd/register-audit/apply-progress` | 406 | yes (intermediate snapshot, ranked 4) |
| `sdd/register-audit/state` | 408 | yes (superseded by the launch prompt, see Final State) |
| register-audit Postgres run (discovery) | 407 | yes (evidence of the 17/17 run) |

On-disk sources read: `proposal.md`, `design.md`, `tasks.md`, `specs/audit-log/spec.md`, `specs/auth-entry-access/spec.md`, `specs/staff-account-creation/spec.md`, `verify-report.md`, `apply-progress.md` (under the archived folder).

## Final State (per Final-State Authority)

Sources ranked: (1) native review authority, (2) persisted tasks artifact, (3) orchestrator launch prompt, (4) `verify-report` and `apply-progress` snapshots.

- **Review gate**: receipt-driven development is off (`gentle-ai review mode status`: off, decided by default). `reviewGate` is structurally absent, so archive proceeded under ordinary repository policy.
- **Tasks** (rank 2): 26 of 26 checked in `tasks.md`; 0 unchecked. No stale-checkbox reconciliation was needed at archive time.
- **Task 5.3** (rank 3, supersedes verify snapshot): resolved by owner decision on 2026-11-29. Only MC-PG-a ran on Postgres (RA-3 and RA-4 failed as expected). MC-PG-b and MC-PG-c are covered by unit mutation checks MC-2b and MC-3a. Verify-time snapshot (rank 4) listed 5.3 as open; that is no longer current.
- **Task 6.4** (rank 3, supersedes verify snapshot): done. PR #200 (`feat/register-audit` into main) and PR #201 (`feat/register-audit-integration`) were merged on 2026-11-29. Verify-time snapshot listed 6.4 as open; that is no longer current. Engram `sdd/register-audit/state` (408) still reads PRs as open; that is an older snapshot.
- **Neon disposable branch** `it-register-audit` (`br-winter-hall-ayxnugpo`): deleted on 2026-11-29 with the owner's yes. The recorded 17/17 integration run (commit `de91927`, rebased as `df55921` on main with an identical file) stays as evidence. Verify-time text that the branch is in use is historical.
- **Test counts** (rank 4, latest available): `DATABASE_URL=postgres://u:p@127.0.0.1:9/x npm test` gave 12069 passed / 0 failed / 0 skipped in 437 files, exit 0, at verify time. `npm run typecheck` exit 0. The Postgres suite (17 tests, RA-1..RA-9) was not re-executed at verify time and is not re-executed here.
- **Verdict** (rank 4, verify-time, `verify-report` 414): PASS WITH WARNINGS. Requirements 5/5, scenarios 32/32, critical findings 0, blockers 0. `gentle-ai sdd-verify-validate` valid at verify time.

No CRITICAL finding exists in the verification report, so the CRITICAL gate does not block archive.

## Specs Synced

| Domain | Action | Details |
|--------|--------|---------|
| `audit-log` | Updated | 1 requirement MODIFIED: "Audit record content" (self-registered account is its own actor; `origen` `registro` admitted for `usuario.creado` only). DM-AUD-1..3 unchanged. |
| `auth-entry-access` | Updated | 3 requirements ADDED: AEA-5 (one `usuario.creado` in the same transaction), AEA-6 (only a unique violation says "duplicate"; generic message otherwise), AEA-7 (registration payload carries field names only). Appended after FE-32. |
| `staff-account-creation` | Updated | 1 requirement MODIFIED: SAC-AUD-1 (student self-registration sentence and scenario "Student self-registration is unchanged" removed). Notes for archive applied: Assumption line replaced; `docente-maintenance` D5 decision sentence replaced with the superseded note. |

"(Previously: ...)" annotations in the delta specs were not copied into the main specs; they describe the delta, not the current behavior.

Notes for archive from the delta specs, applied:
- `audit-log`: no other requirement edited; no backfill (decision Q3) noted in its delta and reflected in the new scenario "Students registered before this change have no row (no backfill)" of the archived delta only.
- `auth-entry-access`: AEA-1..4 and FE-20..FE-25, FE-32 untouched.
- `staff-account-creation`: the Assumption and Decision lines edited as instructed; the removed scenario and the "Student self-registration" sentence removed.

## Mechanical Readback (verbatim)

### Spec merge readback (main region vs delta block, Node byte comparison written to scratchpad)

- `audit-log` "Audit record content" region vs delta block: `diff` output empty, exit 0.
- `staff-account-creation` SAC-AUD-1 region vs delta block: `diff` output empty, exit 0.
- `auth-entry-access` appended AEA-5..AEA-7 region vs delta block: `diff` output empty, exit 0.
- `git diff --stat -- openspec/specs`: 3 files changed, 243 insertions(+), 19 deletions(-). CRLF line endings preserved in all three files (no bare LF).

### Archive move readback

Snapshot taken with `cp -R` before the move. Move with `git mv openspec/changes/register-audit openspec/changes/archive/2026-11-29-register-audit` (succeeded). Source path confirmed absent.

```
$ diff -r "<snapshot>/source" "openspec/changes/archive/2026-11-29-register-audit"
(no output)
exit=0
```

This archive-report is additive and was written after the readback, so it is excluded from the comparison.

### Roadmap readback

- `docs/roadmap.md`: row 22 `register-audit` status changed from `en curso` to `archivado`; one history entry added after the `report-recurrence` note. `git diff --stat`: 1 file, 11 insertions, 1 deletion.
- `npx prettier --check docs/roadmap.md --end-of-line auto`: before, exit 1, 46 differing lines; after, exit 1, 46 differing lines. Pre-existing on main; no new differing line.

## Archive Contents

- `proposal.md`, `design.md`, `tasks.md` (26/26), `apply-progress.md`, `verify-report.md`
- `specs/audit-log/spec.md`, `specs/auth-entry-access/spec.md`, `specs/staff-account-creation/spec.md` (delta specs, kept as the historical delta)
- `archive-report.md` (this file)

## Git State (not committed)

- Renames staged by `git mv`: all tracked change files moved to `openspec/changes/archive/2026-11-29-register-audit/`.
- `tasks.md` carries the unstaged verify-phase edits (5.3 and 6.4 marked done) and is shown as `RM` in git status.
- `verify-report.md` was untracked before the archive and is now at `openspec/changes/archive/2026-11-29-register-audit/verify-report.md` (untracked).
- Modified (unstaged): `openspec/specs/audit-log/spec.md`, `openspec/specs/auth-entry-access/spec.md`, `openspec/specs/staff-account-creation/spec.md`, `docs/roadmap.md`.
- No commit, no push. No file under `src/`, `drizzle/`, `src/db/schema.ts` was touched. No database command was run. `.env` was not read.

## Warnings Carried Forward (recorded at close, not blocking)

1. The Postgres scenarios ([PG] marks) rest on the recorded owner-approved 17/17 run on the disposable branch, not re-executed at verify or archive time. Main later received PR #202 (unrelated theme/version change).
2. MC-PG-b and MC-PG-c were not run on Postgres; covered by the unit mutation checks MC-2b and MC-3a (owner decision).
3. MC-1b: vitest does not typecheck, so the failure for that check was reported by `npm run typecheck` (TS2322 at `events.ts`), not by vitest. Recorded in `apply-progress`.
4. Apply commits used `--no-verify` to avoid the `.githooks/pre-commit` staging `.engram/`. PR 1 carried 8 changed lines of `.engram/manifest.json` (846 vs 838 measured), against the tasks.md rule.
5. Size: PR 1 measured 846 changed lines and PR 2 445 (1291 total), above the forecast of 560-750 and the session budget of 800. The owner raised the budget to 1050 and approved the two-PR split.
6. The full `npm run build` was not re-run at verify time; typecheck was the build gate there. Apply recorded a passing build with a dummy `DATABASE_URL`.
7. Lint: 1 pre-existing warning, `src/components/app-sidebar.tsx:23` (`SidebarGroupLabel` unused). Not touched by this change.

## Follow-ups (recorded only; not implemented by this change)

a. `/users/new` shows "duplicate" when its own audit insert fails (decision Q1, out of scope).
b. CIF hyphen finding: `normalizeCif` strips hyphens; fixture CIFs never collide, so a CIF stored with a hyphen by another path does not collide with the same digits typed in the form.
c. Confirm `/register` stays closed in production (`REGISTRATION_OPEN` not `true`) before enabling it.
d. `sharp-unpdf-preparer.test.ts` timed out once under full-suite load during apply (passes alone and in both verify runs); flake candidate.

## Accepted Gap

No backfill (decision Q3). Students created at `/register` before this change have no `usuario.creado` row, and this change writes none for them. Recorded in `audit-log` and `auth-entry-access` deltas and in the archived specs.

## Source of Truth Updated

- `openspec/specs/audit-log/spec.md`
- `openspec/specs/auth-entry-access/spec.md`
- `openspec/specs/staff-account-creation/spec.md`
- `docs/roadmap.md` (row 22 archived; history note added)

## Result

SDD cycle closed for `register-audit`. RNF-06 (a) is covered for self-registration from the archive date. The known gap is the absence of rows for accounts created before the change.
