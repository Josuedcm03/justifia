# Data Backup Specification (new capability)

> Delta type: this whole file is ADDED. There is no base spec for `data-backup`.

## Purpose

A daily scheduled task copies the whole database and the supporting documents
to a separate private backup store and keeps the last seven database copies. An
owner-run local script restores a copy into an empty migrated database and an
empty document store. Together they make RNF-08 provable: restore in at most
4 hours with at most 24 hours of data loss.

Traceability (`docs/requirements.md`): RNF-08 (thesis 4.7). Every requirement
below cites it. Related: RNF-01 (scheduler-only route), RNF-02 (private store),
RNF-04 and RN-27 (documents of cancelled students are mirror-deleted).

Vocabulary: *backup store* is the private Blob store addressed by
`BACKUP_BLOB_READ_WRITE_TOKEN`, separate from the production document store.
*Snapshot instant* is the header `snapshotAt`. *Restore store* is the Blob store
addressed by `RESTORE_BLOB_READ_WRITE_TOKEN`. Scenarios marked `[PG]` need a real
Postgres and are owner-run; all others run with fakes.

## Requirements

### Requirement: BK-1 Scheduled route (RNF-08, RNF-01)

`GET /api/cron/backup` MUST authenticate only by the scheduler bearer
(`CRON_SECRET`, constant-time, failing closed when unset). A missing or wrong
bearer MUST get 401 `private, no-store` with no data read, for every identity.
Only `GET` MUST be exported, with the literal `maxDuration = 300`. The success
body MUST carry counts only and the run MUST emit one log line with counts only
(no ids, names, pathnames or text). Any failure MUST return a generic 500 with
no detail. `?dry=1` MUST be read-only: it reports what would be copied and
deleted and writes nothing to the backup store. The route MUST appear in the
access matrix as a scheduler-only row.

#### Scenario: Identity matrix

- GIVEN each of the 7 identities, with no bearer
- WHEN the route is requested
- THEN the response is 401 `private, no-store` and no data module was called

#### Scenario: Scheduler call

- GIVEN the correct bearer
- WHEN the route is requested
- THEN the run executes, the body holds counts only and one counts-only line is logged

#### Scenario: Failure is generic

- GIVEN the correct bearer and an export that throws
- WHEN the route is requested
- THEN the response is a generic 500 whose body carries no error text

#### Scenario: Method and ceiling

- GIVEN the route module
- WHEN inspected
- THEN only `GET` is exported and `maxDuration` is the literal 300

#### Scenario: Dry run

- GIVEN documents to copy and keys to delete
- WHEN the route is called with `?dry=1` and the bearer
- THEN the body reports the counts and the backup store is unchanged

### Requirement: BK-2 Consistent snapshot export (RNF-08)

The export MUST read every table inside one read-only repeatable-read
transaction. It MUST write one gzipped NDJSON object `db/YYYY-MM-DD.ndjson.gz`
holding: a header line (format version, snapshot instant, migration level, table
list); row lines in foreign-key order, parents before children; a footer line
(per-table row counts and the SHA-256 of the body). A second run on the same day
MUST overwrite that object, so one object exists per day.

#### Scenario: Object layout

- GIVEN a database with rows in several tables
- WHEN the export runs
- THEN the object has header, rows and footer, no child row precedes its parent table, and footer counts equal the rows written

#### Scenario: Footer checksum

- GIVEN an exported object
- WHEN the body is hashed with SHA-256
- THEN the digest equals the footer digest

#### Scenario: Same-day overwrite

- GIVEN a `db/` object already written today
- WHEN the export runs again
- THEN the same key is overwritten and the `db/` object count is unchanged

#### Scenario: One consistent snapshot `[PG]`

- GIVEN rows being inserted in two tables while the export reads them
- WHEN the export finishes
- THEN every row reflects one instant, with no child row whose parent is absent

### Requirement: BK-3 Seven-copy rotation (RNF-08)

After a successful database upload the run MUST keep the newest seven `db/`
objects, ordered by date in the key, and delete the others. A failed upload MUST
NOT delete any copy.

#### Scenario: Eighth copy

- GIVEN seven `db/` objects and a new day
- WHEN the run uploads the eighth
- THEN the oldest is deleted and seven remain

#### Scenario: Failed upload keeps copies

- GIVEN seven `db/` objects and an upload that throws
- WHEN the run ends
- THEN all seven remain

### Requirement: BK-4 Document mirror (RNF-08, RNF-04, RN-27)

The run MUST mirror documents by list-diff, by pathname: pathnames present in
the database and missing from the backup store MUST be copied (read from the
production store, written to the backup store under the same pathname);
`docs/` keys in the backup store no longer in the database MUST be deleted. A run
MUST copy at most 200 documents and MUST stop at its deadline; the remainder MUST
be picked up by a later run. A source document that cannot be read MUST be
counted and skipped without failing the run. Every backup-store call MUST pass
the backup token explicitly. The backup store MUST be distinct from the
production store.

#### Scenario: Copy and delete

- GIVEN two pathnames in the database missing from the backup and one backup key not in the database
- WHEN the mirror runs
- THEN the two are copied under the same pathname and the orphan key is deleted

#### Scenario: Per-run cap

- GIVEN 250 missing documents
- WHEN the mirror runs
- THEN 200 are copied and the rest are copied by later runs

#### Scenario: Missing source

- GIVEN a database pathname whose source object is absent
- WHEN the mirror runs
- THEN it is counted as missing, skipped, and the other documents are still copied

#### Scenario: Explicit token

- GIVEN the backup adapter
- WHEN any put, get, list or delete is issued
- THEN the call carries the backup token, never the ambient production token

### Requirement: BK-5 Table inventory guard (RNF-08)

A structural test MUST fail when any table exported by the Drizzle schema, plus
`EventoAuditoria`, is absent from the backup registry, naming the table. The
registry order MUST respect every foreign key.

#### Scenario: Unregistered table

- GIVEN a schema table not in the registry
- WHEN the inventory test runs
- THEN it fails naming the table

#### Scenario: Complete registry

- GIVEN every schema table and `EventoAuditoria` registered
- WHEN the test runs
- THEN it passes and no table precedes a table it references

### Requirement: BK-6 Missing backup token (RNF-08)

When `BACKUP_BLOB_READ_WRITE_TOKEN` is unset, the route MUST report a
configuration failure and MUST NOT read the database or touch any store. The
failure MUST NOT name the variable value or any secret.

#### Scenario: Token unset

- GIVEN the correct bearer and no backup token
- WHEN the route is requested
- THEN the response is a configuration failure and no database or store call was made

### Requirement: BK-7 Restore guards (RNF-08)

`npm run backup:restore` MUST refuse to write, before any write and naming the
failed check, unless all hold: the target URL is not the production endpoint; the
target URL differs from `DATABASE_URL`; `RESTORE_ALLOW_WRITES=1`; the target holds
zero `Solicitud` and zero `EventoAuditoria` rows; the target migration level
equals the header migration level; the restore store differs from the backup
store and from the production store; the footer SHA-256 matches the body. The
script MUST NOT import the application database or environment modules.

#### Scenario: Refusal table (table-driven)

| Violation | Result |
|---|---|
| Production endpoint | refuse |
| Equal to `DATABASE_URL` | refuse |
| `RESTORE_ALLOW_WRITES` unset | refuse |
| Rows in `Solicitud` or `EventoAuditoria` | refuse |
| Migration level differs from header | refuse |
| Restore store equals backup or production store | refuse |
| Footer checksum mismatch | refuse |

- GIVEN a restore with exactly one violation of the row
- WHEN the script starts
- THEN it refuses naming the check and writes nothing

#### Scenario: All guards pass

- GIVEN an empty migrated target and every check satisfied
- WHEN the script starts
- THEN it proceeds to the restore procedure

### Requirement: BK-8 Restore procedure (RNF-08)

After the guards, the restore MUST: delete the seed rows of the migrated target;
load tables in registry order in chunks, overriding identity values; reset each
identity sequence above the loaded maximum; verify per-table counts against the
footer; restore each backup document into the restore store under the same
pathname and, when `HuellaSha256` is present, verify its SHA-256. The script
MUST report elapsed time per phase and in total. Any mismatch MUST fail the run
non-zero.

#### Scenario: Ordered chunked load

- GIVEN a valid backup and a guarded target
- WHEN the load runs with a chunk size smaller than a table
- THEN each table is written in several chunks and parents precede children

#### Scenario: Count mismatch fails

- GIVEN a loaded table whose count differs from the footer
- WHEN verification runs
- THEN the run fails naming the table

#### Scenario: Document hash

- GIVEN a restored document whose digest differs from `HuellaSha256`
- WHEN verification runs
- THEN the run fails naming the pathname; a document with no `HuellaSha256` is restored without a hash check

#### Scenario: Round trip `[PG]`

- GIVEN a seeded database with fictitious data, exported, and an empty migrated target
- WHEN the restore runs
- THEN every table count equals the footer and a fresh insert receives an id above the restored maximum

### Requirement: BK-9 Restore drill evidence (RNF-08)

The restore drill MUST be run on the real chain (production backup, empty
target) and its result MUST be recorded. It MUST show: elapsed time from start to
verified restore, manual steps included, at most 4 hours; data loss, the failure
instant minus the header snapshot instant, at most 24 hours; counts equal to the
footer; document SHA-256 matching. Failing any bound MUST mean RNF-08 is not met.

Documents already missing at the source when the backup ran (reported by the
run as missing) are a pre-existing finding, not a drill failure. The drill MUST
show that every document copied to the backup is restored with a matching
SHA-256, and that the restore's missing count equals the backup run's missing
count. Owner decision 2026-11-28: production holds two document rows from
before 2026-11-14 with no blob in any store; the thesis declares them as found.

#### Scenario: Drill within bounds `[PG]`

- GIVEN a backup with snapshot instant S, a failure instant F and a drill start and end
- WHEN the drill report is read
- THEN end minus start is at most 4 hours, F minus S is at most 24 hours, and counts and hashes match

#### Scenario: Bound exceeded

- GIVEN a drill whose loss is 25 hours
- WHEN the report is evaluated
- THEN RNF-08 is recorded as not met

#### Scenario: Documents missing at the source

- GIVEN a backup run that reported 2 documents missing at the source and copied the rest
- WHEN the drill restores that backup
- THEN every copied document is restored with a matching SHA-256, the restore reports 2 missing, and the drill is evaluated on the bounds alone
