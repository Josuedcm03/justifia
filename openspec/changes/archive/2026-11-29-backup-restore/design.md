# Design: Daily backup and owner-run restore (RNF-08)

## Technical Approach

Approach A from the proposal (specs BK-1..BK-9, DR-11 delta). A hexagonal module
`src/lib/backup/` holds a pure core (registry, NDJSON format, export, rotation,
mirror, restore steps) behind two ports: `BackupStore` (one token-parameterized
Blob adapter, reused for the backup and the restore store) and `SnapshotReader`
(one read-only repeatable-read transaction). The cron route is a thin copy of
`retention/route.ts`. The restore is a tsx CLI with its own `postgres` client; it
never imports `@/env` or `@/db`. No schema change, no migration.

Verified against installed packages:
- `drizzle-orm` 0.45 `PgTransactionConfig { isolationLevel, accessMode }`;
  postgres-js `transaction()` runs `client.begin` then
  `set transaction isolation level repeatable read read only` as its first
  statement, so `db.transaction(cb, { isolationLevel: "repeatable read", accessMode: "read only" })` is valid.
- `@vercel/blob` 2.8: `put(pathname, body: string|Readable|Buffer|Blob|ArrayBuffer|ReadableStream|File, { access, token, addRandomSuffix, allowOverwrite, contentType })`;
  `get(p, { access, token, useCache })` returns `{ statusCode: 200, stream, blob.contentType } | 304 | null`;
  `list({ prefix, cursor, token })` returns `{ blobs, cursor, hasMore }`; `del(string[], { token })`. An explicit `token` wins over env.
- `postgres` 3.4: `sql.begin(cb)`, `sql.unsafe(query, params)`, `sql.end()`.
- Next 16 route segment config: `maxDuration` is a literal export; runtime defaults to `nodejs`.

## Architecture Decisions

| Decision | Choice | Rejected | Rationale |
|---|---|---|---|
| Body buffering | Stream lines through `zlib.createGzip()` in memory; collect only compressed chunks; `put` a Buffer after the transaction commits | Pipe gzip straight into `put` | Snapshot is MBs gzipped; keeps the transaction short, decouples DB from network failure, Buffer has a known size |
| Row text | `to_jsonb(t)::text` per row, paged `ORDER BY <pk> LIMIT 1000 OFFSET n` | Parsed jsonb; postgres-js cursor | Server-made JSON is exact and cheap; OFFSET is consistent inside one snapshot; drizzle `tx.execute` keeps one code path |
| Footer hash | SHA-256 hex over the UTF-8 bytes of every line before the footer, each with its `\n` | Hash of compressed bytes | Restore verifies decoded content, independent of gzip level |
| Document list | Pathnames taken from the exported `DocumentoRespaldo` rows | Separate query | Same snapshot as the database copy |
| Content type | `contentTypeFor(TipoDetectado)`, `application/octet-stream` when NULL; restore reuses the backup object's `contentType` | Widen `DocumentStore` | No port change; download route sets its own header anyway |
| Overwrite | `allowOverwrite: true`, `addRandomSuffix: false` for every backup put | `false` for documents | Duplicate cron delivery stays idempotent; documents are immutable |
| Source store | Existing `createVercelBlobStore().stream()` | New source adapter | Already private, explicit token |
| `server-only` | Only in `deps.ts` and the pg reader; never in the Blob adapter or core | Everywhere | tsx CLI would throw on `server-only` |
| Restore atomicity | One `sql.begin` for delete, load, `setval`, count check | Per-table commits | Failure leaves an empty migrated target to retry |
| CLI location | `src/lib/backup/restore/cli.ts`, `"backup:restore": "tsx src/lib/backup/restore/cli.ts"` | `scripts/` | Follows `src/db/seed-*.ts`; typechecked and linted |
| Store identity | Compare store id parsed from `vercel_blob_rw_<storeId>_<secret>`; unparseable refuses | Compare raw tokens | Two tokens of one store are caught |

## Data Flow

    GET /api/cron/backup ─ isScheduler ─ token? ─ runBackup(now, deps, {dryRun})
      1 withSnapshot(reader): header, rows (registry order), footer -> gzip Buffer
      2 backup.put("db/YYYY-MM-DD.ndjson.gz")          (skip on dry)
      3 list "db/" -> delete all but newest 7          (only after 2 succeeds)
      4 list "docs/" ; delete orphans ; copy missing   (cap 200, deadline)
      -> counts JSON + one log line

    cli: gate(env) -> backup.get(snapshot) -> gunzip -> parseSnapshot (verify)
      -> postgres(url,{max:1,prepare:false}) -> migration level -> emptiness
      -> begin{ delete non-audit tables reverse order; insert chunks; setval;
                count == footer } -> documents (put, read back, sha) -> report

## Interfaces / Contracts

```ts
// ports.ts
export interface BackupStore {
  put(key: string, body: Uint8Array | ReadableStream<Uint8Array>, contentType: string): Promise<void>;
  get(key: string): Promise<{ stream: ReadableStream<Uint8Array>; contentType: string } | null>;
  list(prefix: string): Promise<string[]>;            // all pages
  delete(keys: readonly string[]): Promise<void>;     // chunks of 500
}
export interface SnapshotReader {
  snapshotAt(): Promise<string>;                      // now() = transaction start
  migrationLevel(): Promise<{ count: number; last: string | null }>; // drizzle.__drizzle_migrations
  page(table: BackupTable, limit: number, offset: number): Promise<string[]>;
}
export type BackupTable = { name: string; orderBy: string[]; identity: string | null };
```

NDJSON lines: `{"kind":"header","format":1,"snapshotAt":"<ISO>","migrations":{"count":N,"last":"<ms>"},"tables":[...]}`,
then `{"t":"<Table>","r":<row>}`, then `{"kind":"footer","counts":{"<Table>":n},"sha256":"<hex>"}`.
`parseSnapshot` refuses: missing header/footer, unknown format, unknown or
out-of-order table, count or hash mismatch.

Registry: schema exports filtered by `is(x, PgTable)` plus `eventoAuditoria`;
order by Kahn sort on `getTableConfig(t).foreignKeys` (self-reference ignored,
cycle throws); `orderBy` from primary columns or `primaryKeys[0]`; `identity`
from `column.generatedIdentity`.

Mirror: key `docs/<pathname>`; deletions first (RN-27), then copies sorted by
pathname while `copied+missing+failures < 200` and `clock() < start + 240 s`
(60 s headroom under 300); `missing` = source `null`; `deferred` = rest.
Response: `{ dryRun, tables, rows, bytes, rotated, documents: { copied, deleted, missing, deferred, failures } }`.
Unset `BACKUP_BLOB_READ_WRITE_TOKEN`: 500 `{ error: "not_configured" }` before
any read (BK-6); any other throw: 500 `{ error: "backup_failed" }`.

Restore gate order (pure, like `resolveIntegrationGate`): URL set and parses;
`!isProductionEndpoint`; `RESTORE_ALLOW_WRITES === "1"`; `!== DATABASE_URL`;
host/database not `/prod/i`; backup and restore tokens set; restore store id
differs from backup and from `BLOB_READ_WRITE_TOKEN` store. Then footer verify,
then DB checks (migration level, zero `Solicitud`/`EventoAuditoria`). Insert:
`INSERT INTO "T" [OVERRIDING SYSTEM VALUE] SELECT * FROM jsonb_populate_recordset(null::"T", $1::jsonb)`, 500 rows per chunk;
`setval(pg_get_serial_sequence('"T"','<Id>'), coalesce(max,0)+1, false)`.
Documents: put under original pathname, read back from the restore store,
`digestStream` vs `HuellaSha256` (NULL counted `unverified`).

Report (stdout JSON, no URLs, tokens, ids or pathnames on success; a hash
failure names the pathname only): phase ms (download, verify, load, documents,
total), table counts, document counts, `snapshotAt`, and `evaluateDrill({ drillStart, failureAt, end, snapshotAt })`
from `--drill-start` and `--failure-at` (default: run start) giving
`restoreHours <= 4`, `lossHours <= 24`, `met`.

## File Changes

| Slice | File | Action | Lines |
|---|---|---|---|
| S1 | `src/lib/backup/{ports,registry,format,export,rotation,fakes}.ts` | Create | 380 |
| S1 | `registry.test.ts` (BK-5 drift), `format.test.ts`, `export.test.ts`, `rotation.test.ts` | Create | 450 |
| S2 | `adapters/blob-backup-store.ts` (+test: every call carries token) | Create | 160 |
| S2 | `adapters/pg-snapshot-reader.ts`, `deps.ts`, `mirror.ts`, `run.ts` (+tests) | Create | 520 |
| S2 | `src/app/api/cron/backup/route.ts` + `route.test.ts` | Create | 190 |
| S2 | `src/env.ts`, `vercel.json` (`0 12 * * *`), `vercel-config.test.ts` (four jobs), `matrix-table.ts` | Modify | 30 |
| S3 | `restore/{gate,load,documents,drill,cli}.ts` + tests; `restore/boundary.test.ts` (no `@/env`/`@/db` imports); `package.json` | Create/Modify | 880 |
| S4 | `src/lib/backup/integration/round-trip.integration.test.ts` | Create | 160 |
| S4 | `docs/restore-runbook.md` (Spanish), `docs/setup-local.md`, `docs/roadmap.md` (#20, lines 51-52) | Create/Modify | 170 |

`route-coverage.test.ts` needs no edit: the sibling `route.test.ts` satisfies RAC-1.

## Testing Strategy

| Layer | What | Approach |
|---|---|---|
| Unit | registry, format, rotation, mirror, gate, drill, load SQL order | Strict TDD with fakes and a recording `sql` double |
| Unit | route | `vi.mock` deps; identity matrix, 401, GET only, literal 300, dry, not_configured |
| Integration `[PG]` | export -> restore round trip, consistent snapshot, fresh id | Owner-run; existing `INTEGRATION_*` gate for source plus `INTEGRATION_RESTORE_DATABASE_URL` through `resolveRestoreGate`; fake Blob stores |
| Drill | real chain | Owner-run per runbook; report JSON pasted as evidence |

## Threat Matrix

| Boundary | Applicability |
|---|---|
| Documentation-like paths | N/A: no file classification or execution |
| Git repository selection | N/A: no VCS automation |
| Commit state | N/A |
| Push state | N/A |
| PR commands | N/A |

The new route reuses `isScheduler`; the CLI spawns no subprocess.

## Migration / Rollout

No migration. Owner (each with explicit yes): create store, set token, deploy,
trigger first run by hand; drill: create Neon project `justifia-restore-drill`,
`db:migrate`, run CLI, record report, delete project. Rollback: revert merge.

## Open Questions

- [ ] `pg_get_serial_sequence` on the partitioned `EventoAuditoria` parent: proved by the round-trip test.
