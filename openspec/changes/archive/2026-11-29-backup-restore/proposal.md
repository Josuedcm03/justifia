# Proposal: Daily backup and owner-run restore (RNF-08)

## Intent

Nothing is backed up today; thesis Table 16 reports RNF-08 "No ejecutado". Deliver exactly what declares RNF-08 met (restore <= 4 h, loss <= 24 h) by the thesis freeze on 2026-12-01, matching thesis 4.7 and Figure 8.

## Scope

### In Scope
- Daily cron `/api/cron/backup` (`0 12 * * *`, literal `maxDuration = 300`): gzipped NDJSON snapshot (header manifest, rows in FK order, footer with per-table counts and SHA-256), last seven copies kept.
- Document list-diff mirror (copy new, delete orphaned; cap 200 per run) into a separate private Blob store (`BACKUP_BLOB_READ_WRITE_TOKEN`).
- Local `npm run backup:restore` (tsx) into an empty migrated database only, with layered guards, verification (counts, `HuellaSha256`, identity reset) and timings.
- Restore drill on the real chain; Spanish runbook; roadmap row #20 and note at lines 51-52 reworded.

### Out of Scope
- Neon PITR/snapshots, GitHub Actions dumps, application-level encryption, alerting, audit rows for runs, restore UI or HTTP route.
- Backing up the "estudiantes" instance beyond deploying the same code with its own token.

## Capabilities

### New Capabilities
- `data-backup`: daily export, document mirror, rotation, guarded restore, drill evidence (RNF-08).

### Modified Capabilities
- `data-retention`: DR-11 becomes four scheduled jobs.
- `route-access-coverage`: no spec change; new matrix row and sibling test only.

## Approach

Exploration approach A: `BackupStore` port in `src/lib/backup/` with one token-parameterized adapter; export inside one read-only repeatable-read transaction. No production schema change, no migration, no Neon API key.

## Affected Areas

| Area | Impact |
|------|--------|
| `src/lib/backup/`, `src/app/api/cron/backup/`, `scripts/` restore CLI | New |
| `vercel.json`, `src/env.ts`, `src/lib/intake/vercel-config.test.ts`, `src/test/access/matrix-table.ts`, `src/app/route-coverage.test.ts` | Modified |
| `docs/setup-local.md`, `docs/roadmap.md`, runbook | Modified/New |

## Owner-Run Steps (each with explicit yes)

1. Create backup Blob store; set token in Vercel; check Blob usage.
2. Trigger first backup manually after deploy.
3. Create Neon project `justifia-restore-drill` (us-east-2), migrate, run drill, delete.

## Thesis Sync

5.1 Table 14 "Tarea programada"; 5.3 Table 16 RNF-08; Anexo F RNF-08; 4.7 jitter note (Hobby cron up to 59 min late); 1.6 limitation: backups fall outside RNF-04 cancellation.

## Risks

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| Best-effort cron, worst gap 24 h 59 min | Med | Idempotent run; stated in Chapter V |
| Shared Blob quota exhausted | Low | 200 cap; usage check |
| Wrong restore URL | Low | Unit-tested guard layers |
| Snapshot consistency via pooler | Low | Proved on first run |
| Only 1-3 real copies by Dec 1 | High | Rotation proven by unit tests |
| Time pressure | High | Slices, stop after each |

## Rollback Plan

Revert the merge and remove the cron entry; the backup store may remain.

## Slices (tracker `feat/backup-restore`, each < 1000 lines)

S1 export + rotation; S2 documents + cron route; S3 restore script; S4 drill test, runbook, roadmap, spec deltas.

## Success Criteria

- [ ] Drill restores DB and documents in <= 4 h including manual steps.
- [ ] Failure instant minus manifest `snapshotAt` <= 24 h.
- [ ] Counts equal footer; document SHA-256 matches; fresh insert gets new id.
- [ ] Seven-copy rotation and all guards covered by passing tests.
