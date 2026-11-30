# Exploration: backup-restore (RNF-08)

Date: 2026-11-28. Base: `main` 0c3edfb. Read-only exploration; no database, Vercel, Neon or Blob access.

## 0. Current state

Nothing backs up anything today. Thesis 5.3 Table 16 reports RNF-08 as "No ejecutado"; 5.1 Table 14 says the copy to backups is missing. Thesis 4.7 promises a daily scheduled copy of the database and the documents to a private backup store, keeping the last seven copies. `docs/roadmap.md:51-52` says RNF-08/09/10 are verified in the pilot, not in a change; this change needs a new roadmap row (#20) and that note reworded. Three daily crons exist (`vercel.json:4-8`): intake-sweep 09:00, remission-retry 10:00, retention 11:00 UTC. Documents live in one private Blob store addressed by pathname. Database: Neon free plan, pooled endpoint, region cle1.

RNF-08 (thesis 4.2, `docs/requirements.md:78`): restore in at most 4 hours with at most 24 hours of data loss. Acceptance: a restore test recovers the database and the documents in 4 hours or less, with a loss no greater than 24 hours.

## 1. Scheduled tasks

- Auth: `src/app/api/cron/scheduler-auth.ts:17-25` (`isScheduler`, constant-time SHA-256 compare of `Bearer ${CRON_SECRET}`, fails closed when unset); `NO_STORE` header.
- Route shape (`src/app/api/cron/retention/route.ts`): only `GET`, literal `export const maxDuration = 300`, 401 before any data, one JSON log line with counts only, generic 500, optional `?dry=1`.
- Tests: colocated `route.test.ts` with the credential matrix, fail-closed, GET only, literal ceiling, counts-only body.
- Mandatory touch points for a new cron route: `src/test/access/matrix-table.ts:113-137` (scheduler-only row); `src/app/route-coverage.test.ts:57-70` (sibling test, RAC-1/RAC-6); `src/lib/intake/vercel-config.test.ts:39-46` (pins exactly three jobs); spec `data-retention` DR-11 ("three in total") needs a MODIFIED delta.
- Fit: a new route `src/app/api/cron/backup/route.ts`, own 300 s budget, scheduled `0 12 * * *` (after retention and the sweep, so the backup mirrors the day's deletions).
- Vercel Hobby (official docs): 100 cron jobs; at most once per day; per-hour precision (±59 min); no retries, duplicate delivery possible; production deployments only; functions 300 s default and maximum with Fluid compute. Consequence: the run must be idempotent; worst-case gap between two backups is 24 h 59 min.

## 2. Database copy without pg_dump

- 19 tables: 18 Drizzle tables in `src/db/schema.ts` plus hand-written `EventoAuditoria` (`src/db/audit-schema.ts`).
- 15 identity tables (`GENERATED ALWAYS`): explicit ids need `OVERRIDING SYSTEM VALUE`, then sequence resets.
- FK graph is acyclic and not deferrable: load in dependency order (computable from `getTableConfig(...).foreignKeys`).
- `EventoAuditoria` is partitioned, UPDATE/DELETE and TRUNCATE are blocked by triggers (`drizzle/0004_audit_log.sql`, `0014_data_retention.sql`); INSERT is allowed. A restore target must therefore have zero audit rows: a Neon child branch of production is not a valid target.
- A freshly migrated database already holds seeds (`Rol` 5 rows, `Usuario` `sistema`, `ParametroNormativo` 9 rows); a restore deletes them first.
- jsonb columns, no bytea; documents are not in the database (only `Pathname`).
- Size estimate (no queries): 10^4 to 10^5 rows, single-digit to tens of MB as NDJSON, 5-10x smaller gzipped; fits in 300 s if paged by table.
- Format: one gzipped NDJSON object per run, `db/YYYY-MM-DD.ndjson.gz`: header (format version, snapshot instant, migration level, table list), rows `{"t":"<Table>","r":<to_jsonb row>}` in FK order, footer (per-table counts, SHA-256 of the body). Exported inside one `repeatable read`, `read only` transaction (safe through the PgBouncer transaction pooler; to be proved on the first run).
- Restore: empty migrated database -> migration level must match -> refuse unless `Solicitud` and `EventoAuditoria` are empty -> delete seeds -> per table in FK order, chunked `INSERT ... OVERRIDING SYSTEM VALUE SELECT * FROM jsonb_populate_recordset(null::"T", $1::jsonb)` -> `setval` per identity -> verify counts against the footer and that a new insert gets a fresh id.
- Drift guard: a structural test comparing the registry with the schema exports plus `EventoAuditoria` (as `src/lib/data/retention-inventory.test.ts` does).

| Option | 24 h loss | 7 copies | Notes |
|---|---|---|---|
| Logical NDJSON to Blob (recommended) | Yes (jitter caveat) | Yes, rotation | Matches thesis 4.7; separate failure domain |
| Neon PITR only | No (6 h window on Free) | No | Only for failed migrations |
| Neon snapshots by API | Yes | No (Free: 1 manual snapshot; scheduled is paid) | Needs a powerful Neon API key in Vercel |
| pg_dump in GitHub Actions | Yes | Via artifacts | Second holder of production credentials and personal data |

## 3. Documents

- Uploaded with `addRandomSuffix: false`, `allowOverwrite: false` (`src/app/api/intake/upload-token/route.ts:90-91`); pathnames `intake/{solicitudId}/{uuid}.{ext}` (`src/lib/intake/pathnames.ts`); the database stores only the pathname; `HuellaSha256` holds the SHA-256 (NULL for staff uploads and pre-0013 rows); at most 10 MiB, 5 per draft. Deleted by the sweep and by retention.
- Immutable after finalize: each pathname is copied once.
- `@vercel/blob` `copy()` is same-store only (`index.d.ts:353`); cross-store needs `get` with the source token then `put` with the backup token (`allowOverwrite:false`, `addRandomSuffix:false`). The explicit `token` always wins; the adapter must always pass it.
- Incremental list-diff: pathnames in the database not in the backup -> copy (per-run cap and deadline); keys in the backup not in the database -> delete (mirrors retention, RN-27). No schema change.
- Restore: list `docs/` in the backup, `put` each under the same pathname into the target store; verify SHA-256 against `HuellaSha256` with `src/lib/intake/stream-digest.ts`.
- Ports: do not widen `DocumentStore` (`src/lib/intake/ports.ts`); add a `BackupStore { put, get, list, delete }` port in `src/lib/backup/` with one token-parameterized adapter.
- Blob Hobby: 1 GB storage, 2,000 advanced ops (put, copy, list), 10,000 simple ops, 10 GB transfer; over the limit Blob is inaccessible for 30 days. Quota likely shared across stores.

## 4. Restore drill

- Must show: time from start to verified restore at most 4 h (including manual steps); loss = failure instant minus manifest `snapshotAt` at most 24 h; per-table counts equal the footer; document count and SHA-256 match; a fresh insert gets a new id.
- Safety: the restore script refuses unless the URL is not production (`isProductionEndpoint`, `src/lib/data/integration/guard.ts`), differs from `DATABASE_URL`, `RESTORE_ALLOW_WRITES=1`, and the target is empty; the restore Blob token must be a store different from the backup and production stores. The script imports neither `@/env` nor `@/db`.
- Target: a new Neon project or a new database, then `db:migrate` (per-command owner confirmation).
- Tokens: the owner runs `npm run backup:restore` locally (tsx, like `db:seed:*`); the orchestrator never reads tokens. No restore HTTP route.
- Tests: pure logic with fakes; the real round trip is an owner-run integration test (two databases, fictitious fixtures).
- Evidence: best is the real chain (production backup, restored into the empty target) if production data is fictitious; otherwise the fixture round trip. The first backup is triggered by hand after deploy.

## 5. Owner configuration

- A new private Blob store for backups; its token in Vercel as `BACKUP_BLOB_READ_WRITE_TOKEN` (production; `optionalSecret(1)` in `src/env.ts`).
- Local only: `RESTORE_DATABASE_URL`, `RESTORE_BLOB_READ_WRITE_TOKEN`, `RESTORE_ALLOW_WRITES`, plus the backup token. `CRON_SECRET` reused. No Neon API key.
- Docs: `docs/setup-local.md` variables table and a Spanish restore runbook.

## 6. Constraints

- New capability spec `data-backup`; MODIFIED `data-retention` DR-11; `route-access-coverage` respected by the matrix row and sibling test; `supporting-documents` and `audit-log` untouched.
- RN-27/RNF-04: backups keep cancelled students' data until rotation (up to 7 days for the database); documents are mirror-deleted next run.
- Strict TDD; English artifacts, Spanish docs; per-command confirmation for Neon writes; check the merge gate before merging to main.

## 7. Approaches

| # | Approach | Pros | Cons |
|---|---|---|---|
| A (recommended) | New daily cron: NDJSON export plus document mirror to a separate private Blob store; owner-run restore script | Matches thesis 4.7; separate failure domain; no Neon API key; reuses cron patterns | ~2,150 lines with tests; shared Blob quota; 24 h 59 min worst case |
| B | Same Blob store under `backup/`, server-side `copy()` | No second store or token | One failed store loses both; deviates from "almacén privado de respaldos" |
| C | Neon API snapshot plus Blob mirror | Fastest restore | No 7 copies on Free; powerful API key; same vendor |
| D | pg_dump in GitHub Actions | Native dump | Second credential holder; contradicts thesis 4.7 |

Minimal rules for A: one database object per run with same-day overwrite; plain list-diff for documents; restore as a script; no audit rows, no alerting; cron `0 12 * * *`; literal `maxDuration = 300`.

## 8. Owner decisions

1. A (separate store) or B (same store).
2. Drill source: production backup (data confirmed fictitious) or fixture round trip.
3. Empty restore target: new Neon project or new database in a disposable branch.
4. Jitter wording: accept 24 h 59 min worst case, a second daily entry, or "daily, nominal 24 h".
5. Blob usage headroom and a per-run cap (e.g. 200 documents).
6. Up-to-7-day backup tail of cancelled students' data; `/privacy` line or not.
7. Application-level encryption or provider at-rest encryption (recommended: provider).
8. Create the store, set the token, trigger the first backup by hand, drill on Monday 2026-11-30.
9. Seven-copy rotation shown by unit test, not by calendar.
10. Roadmap row #20 and the note at lines 51-52.

## 9. Slice plan (estimates, tests included)

| Slice | Content | Lines |
|---|---|---|
| S1 backup-core | Table registry, FK order, inventory test; `BackupStore` port and fake; DB export; seven-copy rotation | ~600 |
| S2 documents + cron | Document mirror; Blob adapter with explicit token; orchestrator; cron route and tests; `vercel.json`, config, matrix, env; setup docs | ~650 |
| S3 restore | Restore library (guards, seed delete, ordered load, identity reset, document restore with SHA-256, timing); CLI; tests | ~550 |
| S4 drill + docs | Owner-run integration round trip; Spanish runbook; roadmap row; spec deltas | ~350 |

Critical path: S1-S2 merged and deployed Sunday, first manual backup Sunday, S3 Sunday or Monday morning, drill Monday, thesis edits Tuesday morning.

## 10. Risks

R1 Hobby cron is best effort (no retries, no alert). R2 worst-case gap 24 h 59 min. R3 shared Blob quota; exceeding it blocks uploads for 30 days. R4 privacy tail. R5 restore needs an empty target (immutable audit rows). R6 a wrong `RESTORE_DATABASE_URL` is the main hazard; all guard layers unit-tested. R7 snapshot consistency through the pooler, to prove on the first run. R8 time pressure. R9 cron order. R10 the real restore time will be minutes, dominated by manual steps.
