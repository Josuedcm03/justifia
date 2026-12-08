# Archive Report: backup-restore (RNF-08, roadmap row 20)

**Archived**: 2026-11-29
**Artifact store**: hybrid (openspec files plus Engram `sdd/backup-restore/archive-report`)
**Branch**: `docs/backup-restore-archive` (cut from `origin/main` at d5c5d90)
**Shipped**: PR 189 (Release A, 1e1cab8), PR 195 (Release B, d5c5d90), with the tracker `feat/backup-restore` and all slice branches kept.

## Closure state

- Change status: closed. Implementation, verification, the restore drill, and the production deploy are done.
- Open tasks at close (kept unticked on purpose):
  - 7.6 (owner-run, pending input): the first automatic run is due 2026-11-29 12:00 UTC. The owner reports the new `db/` key and the actual run time later. This is the input to the Chapter V jitter note.
  - 8.5 (owner): archive commit to `main` through a documentation PR, then tag `backup-restore-archived`.
  - 8.6 (owner, CONFIRM): delete the Neon project `justifia-restore-drill` (`lingering-frog-91671374`).
  - 8.7 (owner, CONFIRM): delete the restore Blob store `restore-drill` and the two disposable databases of task 5.7.
- Task Completion Gate: the four open tasks above are post-close or owner-run work. The archive closed with them open by explicit instruction of the orchestrator, not by reconciliation of stale checkboxes. No other task is open.

## Final-state facts

Ranked per the Final-State Authority section: the launch prompt of the archive phase outranks the intermediate `verify-report` and `apply-progress`.

- 7.4: the owner's explicit yes was given on 2026-11-29. PR 195 `feat/backup-restore` into `main` merged as d5c5d90. Scope: slices 3 and 4 (restore script, round-trip suite, runbook, setup notes, roadmap row). No migration, no schema change, no runtime change. All branches kept.
- 7.5: the Vercel production deploy of d5c5d90 reported success. `https://justifia-blue.vercel.app/login` answers 200. `GET /api/cron/backup` without a credential answers 401.
- Full verify (7.1 to 7.3, PR 194): PASS WITH WARNINGS, 0 critical, scenarios 28/28, BK-1 to BK-9 and DR-11 complete. Counts at the time of that run: 433 files, 11943 tests. Source: `verify-report` (Engram `sdd/backup-restore/verify-report`, observation 602, written 2026-11-28 at verification time).
- Drill (Phase 6, PR 193, tracker `ea57c06`, 2026-11-29): RNF-08 met. Restore 13 min 56 s including manual steps (CLI 11 s). The 13 min 56 s includes a first attempt that failed with SQLSTATE 42P01 because the target was not migrated; the owner migrated the target and the run was repeated. Loss 1 h 14 min (1.23 h). 358 of 358 rows. Documents: 1 restored and verified; 2 missing at the source, equal to the backup run's 2.
- Release A (PR 189, 1e1cab8): first backup 2026-11-29 00:08 UTC (19 tables, 358 rows, 1 document copied, 2 missing, 0 failures). Source: Engram observation 603 and the launch prompt.
- Round trip on real Postgres: 41/41 at `167d460` on 2026-11-28 (source: `verify-report` W2).

## Spec sync

| Main spec | Action | Result |
|-----------|--------|--------|
| `openspec/specs/data-backup/spec.md` | New, promoted from `specs/data-backup/spec.md` (BK-1 to BK-9) | Mechanical `cp`; `diff -r` empty. CRLF kept. |
| `openspec/specs/data-retention/spec.md` | MODIFIED DR-11 applied | Replaced the DR-11 block at its former lines 216 to 225 with the delta block (same heading, same scenario name). The readback diff between delta and main is empty. Every other requirement, including DR-10, DR-12 and MD-35, is untouched. Line endings are LF, as in HEAD. |

**Warning: the replaced three-job text.** The previous DR-11 said "in addition to the two existing jobs (three in total)" and its scenario said "exactly three jobs exist and retention is `0 11 * * *`". The current DR-11 says four jobs, retention at `0 11 * * *` and backup at `0 12 * * *`. The old text is gone from the main spec. The old wording is preserved in git history at the parent of the archive commit.

## Roadmap

- `docs/roadmap.md` row 20 `backup-restore`: state changed from "en curso" to "archivado". Table format kept. Prettier differs from the file in 42 lines both on HEAD and after the edit, so no new differing line was added.
- The note at lines 52 to 54 was already reworded in task 5.5 (RNF-08 is covered by row 20; RNF-09 and RNF-10 stay verified in the pilot). No edit was needed.

## Thesis Sync (owner-facing; flagged, not edited)

No thesis file was touched. The owner applies these in the thesis repository.

1. **5.1 Table 14 "Tarea programada"**: now four daily jobs, including the backup job at `0 12 * * *`. The copy to the backup store exists.
2. **5.3 Table 16 RNF-08**: change "No ejecutado" to "Cumple". Evidence: drill 2026-11-29 (`ea57c06`), restore 13 min 56 s including manual steps, loss 1 h 14 min, 358 of 358 rows, documents 1 restored and verified, 2 missing at source. Note the first failed attempt (42P01, target not migrated) inside the restore time.
3. **Anexo F, RNF-08 row**: same evidence as item 2.
4. **1.6 limitation (backups fall outside the cancellation; RNF-04, RN-27)**: database copies age out within 7 days; documents are mirror-deleted on the next run.
5. **Chapter V jitter note**: the Hobby cron can run up to 59 minutes late. Worst gap between runs: 24 h 59 min. The observed run time is pending task 7.6.
   - Placement conflict: `proposal.md` (Thesis Sync section) places this note under 4.7. Task 8.4 and the launch prompt place it in Chapter V. Both sources are recorded; the owner decides the location.
6. **Two documents missing at the source**: these are pre-existing rows created before 2026-11-14 with no blob and no `HuellaSha256`. They are not caused by this change. The owner approved reporting them as "missing" and not failing the run (decision D5 amendment, Engram observation 601). The count equals the backup run's count (2).
7. **4.7 and Figure 8**: consistent. The backup store is a separate private store in CLE1, and the source store is in IAD1. This is a resilience improvement to describe, not a conflict.

## Follow-ups

- The "estudiantes" instance needs the same code with its own `BACKUP_BLOB_READ_WRITE_TOKEN`.
- The mirror copies at most 200 documents per run (per-run cap).
- Out of scope: alerting, audit rows for backups, encryption of the backup store, a restore UI, and Neon point-in-time recovery.
- D5 behavior: a document with no backup object is reported as `missing` and does not fail the run.
- Suggested by `verify-report` S1: report a target without migrations as a named refusal (for example `target-not-migrated`) instead of `unexpected` with SQLSTATE 42P01. Found in the first drill attempt.
- Suggested by `verify-report` S2: the restore writes documents after the database transaction commits, so a hash failure leaves the database restored. The runbook should say that a retry needs a fresh target.
- Disposable resources still alive until the owner's yes (8.6, 8.7): Neon project `justifia-restore-drill` (`lingering-frog-91671374`; databases `neondb`, `rt_source`, `rt_target`) and Blob store `restore-drill`.

## Traceability (Engram observations read or referenced)

- 592 `sdd/backup-restore/explore`
- 594 `sdd/backup-restore/decisions-drill-source`
- 595 `sdd/backup-restore/proposal`
- 596 `sdd/backup-restore/spec`
- 598 `sdd/backup-restore/tasks`
- 600 `sdd/backup-restore/phase-0`
- 601 `sdd/backup-restore/decision-d5-amended`
- 602 `sdd/backup-restore/verify-report`
- 603 `sdd/backup-restore/release-a`
- 605 `sdd/backup-restore/drill`

The openspec files in this folder (`proposal.md`, `design.md`, `specs/`, `tasks.md`, `verify-report.md`, `apply-progress.md`, `exploration.md`) are the file-based locators for the hybrid store.

## Mechanical readback

- Spec copy `data-backup`: `diff -r` empty.
- Spec merge `data-retention`: delta block versus main block, `diff` empty.
- Change folder move: `diff -r` of the pre-move snapshot against `openspec/changes/archive/2026-11-29-backup-restore`, empty.
