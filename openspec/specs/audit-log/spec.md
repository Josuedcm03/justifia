# Audit Log Specification

## Purpose

RNF-02 requires an inalterable record of modifications of personal data. This
capability defines an append-only audit log of write events and of staff reads of
personal data: it is introduced by the catalog import (`catalog-excel-import`,
`imported-account-provisioning`) and is reusable by later changes. Staff opens of
the review queue and of request details, and supporting-document views and
downloads, are audited; a student reading their own requests is not. The log is
immutable at the database level, not merely by application convention, and is
written atomically with the change it describes. Exact table and column names and
the enforcement mechanism are design decisions; this spec constrains only
observable behavior.

## Requirements

### Requirement: Audit records are append-only and immutable

Audit records MUST be immutable once written. The database MUST reject every
`UPDATE` and every `DELETE` on the audit log, including when issued by the
application's own database role, independently of any application code. Only
`INSERT` and `SELECT` MUST succeed. Rejection MUST NOT depend on the caller being
well behaved.

#### Scenario: Update attempt is rejected

- GIVEN an existing audit record
- WHEN an `UPDATE` is issued against it through the application role
- THEN the database rejects the statement and the record is unchanged

#### Scenario: Delete attempt is rejected

- GIVEN an existing audit record
- WHEN a `DELETE` is issued against it through the application role
- THEN the database rejects the statement and the record still exists

#### Scenario: Bulk delete or truncate is rejected

- GIVEN an audit log with records
- WHEN a bulk `DELETE` without filter, or a `TRUNCATE`, is issued through the
  application role, targeting the log as a whole or any one of its child
  partitions directly
- THEN it is rejected and no record is removed

#### Scenario: Insert still works

- GIVEN the application role
- WHEN a new audit record is inserted
- THEN it succeeds and can be read back

### Requirement: Audit record content

Every audit record MUST carry: the actor, a timestamp assigned at write time, an
action identifier, the entity type and entity id it concerns, and a structured
summary payload. The actor MUST be the authenticated user who performed the
action, derived from the server-side session, never from client input. There are
exactly two exceptions, because in both there is no authenticated session user.
The first is the scheduled retention run: its `usuario.cancelado` records MUST
carry the system actor, a persisted account that cannot authenticate (inactive,
unusable credential), and no other writer MAY use the system actor. The second is
the self-registration of a student at `/register`: the visitor has no session
yet, so the account being created is its own actor, and the `usuario.creado`
record MUST carry as actor the id of the account row inserted in that same
transaction. That id MUST be derived on the server from the inserted row, never
from any value of the request, and no other action and no other writer MAY use
this exception. The origin discriminator `origen` of `usuario.creado` MUST admit
the value `registro` besides `manual` and `importacion`; no other action MAY carry
`origen` `registro`, and `usuario.creado` MUST carry it only when it is written by
the self-registration. Records that describe a whole operation rather than one
entity MUST identify that operation as their entity type.

#### Scenario: Record carries all fields

- GIVEN any audited write
- WHEN its audit record is read
- THEN actor, timestamp, action, entity type, entity id and a structured summary
  are all present and non-empty

#### Scenario: Actor comes from the session

- GIVEN a request whose body claims a different actor
- WHEN the audited write runs
- THEN the record's actor is the authenticated session user

#### Scenario: Structured summary is machine-readable

- GIVEN an audit record
- WHEN its summary is read
- THEN it is structured data, not free text

#### Scenario: Retention rows carry the system actor

- GIVEN a student cancelled by the scheduled run
- WHEN its `usuario.cancelado` row is read
- THEN the actor is the system actor and no session user is involved

#### Scenario: System actor is not usable

- GIVEN the system actor account
- WHEN a login with any password is attempted, or any non-retention writer builds an event
- THEN the login fails and no non-retention row has the system actor

#### Scenario: A self-registered account is its own actor [PG]

- GIVEN a student who registers successfully at `/register` and has no session
- WHEN the `usuario.creado` row of that registration is read
- THEN the actor equals the entity id, and both are the id of the account created
  by that registration
- AND the entity type is `Usuario`, the origin is `registro` and the timestamp was
  assigned at write time

#### Scenario: A posted actor is ignored at registration [PG]

- GIVEN a hand-crafted registration request that also posts an actor, a user id or
  a session claiming another account, such as `actorId=1`
- WHEN the registration succeeds
- THEN the row's actor is still the id of the account just created
- AND no value of the request reaches the actor of the row

#### Scenario: The exception covers only `usuario.creado` of the registration

- GIVEN the staff form creating a docente, a manual edit of a docente and a catalog
  write, each performed by a session user
- WHEN their audit rows are read
- THEN each row's actor is the authenticated session user, never the entity
  affected, and none carries `origen` `registro`

#### Scenario: `registro` is closed to every other action

- GIVEN the builders of every audit action other than the registration's
  `usuario.creado` (catalog events, `usuario.actualizado`, `usuario.desactivado`,
  `usuario.reactivado`, import events)
- WHEN one of them is asked to carry the origin `registro`
- THEN it cannot be built with it, and an event that exists keeps the origin it had
  before this change

#### Scenario: Existing `usuario.creado` rows keep their origin

- GIVEN an account created at `/users/new` and an account created by the catalog
  import
- WHEN their `usuario.creado` rows are read
- THEN the origins are `manual` and `importacion`, identical in shape to those
  written before this change

#### Scenario: Students registered before this change have no row (no backfill)

- GIVEN a student account that was created at `/register` before this change
- WHEN the audit log is read after the change is applied
- THEN no `usuario.creado` row exists for that account, and the change has written
  none for it

### Requirement: No secrets in audit payloads

Credentials MUST NEVER appear in any audit record: no plaintext password, no
temporary password and no password hash (bcrypt or otherwise), in any field or
nested value of the payload. Personal data in payloads MUST be minimised: a
payload MUST identify people by stable identifiers (entity id, `Cif`) and MUST NOT
copy attributes that are not needed to understand the event.

#### Scenario: Payload-leak check after an import that creates accounts

- GIVEN an apply that created accounts with generated temporary passwords
- WHEN every audit record written by that apply is serialized and searched
- THEN none contains any of the temporary passwords, any `HashClave` value or any
  bcrypt hash pattern

#### Scenario: Personal data is minimised

- GIVEN an audit record for a created or updated account
- WHEN its payload is inspected
- THEN it contains no attribute beyond the identifiers and the changed-field
  names or non-credential values needed to describe the event

#### Scenario: Credential fields are never accepted

- GIVEN a caller attempting to write an audit record whose payload includes a
  credential field
- WHEN the record is built
- THEN the credential is excluded or the write is refused, and it is never
  persisted

### Requirement: Audit record is written in the same transaction as its change

An audit record MUST be written inside the same database transaction as the change
it describes, so that both commit together or neither does. If the transaction
rolls back for any reason, the audit records written within it MUST NOT remain. A
change that writes data MUST NOT succeed without its audit record, and an audit
record MUST NOT exist for a change that did not commit.

#### Scenario: Happy path commits change and audit together

- GIVEN an audited write that succeeds
- WHEN the transaction commits
- THEN the change and its audit record both exist

#### Scenario: Rollback leaves no audit record

- GIVEN an audited write followed by a failure that rolls the transaction back
- WHEN the transaction ends
- THEN neither the change nor any audit record from that transaction exists

#### Scenario: Audit write failure aborts the change

- GIVEN an audited write whose audit insert fails
- WHEN the transaction runs
- THEN the whole transaction rolls back and the change does not persist

#### Scenario: Failed import leaves no audit row

- GIVEN a catalog import apply that fails or is aborted
- WHEN the outcome is returned
- THEN the audit log contains no record from that apply

### Requirement: Scope limited to write events

This capability MUST audit write events and, by explicit exception, the
following reads of personal data: supporting-document reads (`documento.descargado`,
introduced by `justification-intake` D13), staff opens of the review queue
and of a request detail (`solicitud.consultada`, `solicitud.cola.consultada`),
and the coordinator's opens of the escalation list and of an escalated request
detail (`escalamiento.cola.consultada`, `solicitud.consultada`), and the
coordination report views and downloads (`solicitud.ranking.consultado`,
`solicitud.reporte.consultado`, `solicitud.reporte.descargado`). Other reads
of personal data (viewing, exporting, previewing) MUST NOT be required to
produce audit records, a student's reads of their own requests MUST NOT be
audited, and the dry-run preview MUST NOT write any.

#### Scenario: Preview writes no audit record

- GIVEN a valid workbook
- WHEN it is only previewed
- THEN the audit log is unchanged

#### Scenario: Staff read is in scope

- GIVEN an in-scope secretary opening a request detail
- WHEN the audit log is read
- THEN a `solicitud.consultada` row exists

#### Scenario: Coordinator read is in scope

- GIVEN a coordinator opening the detail of an escalated request of their career
- WHEN the audit log is read
- THEN a `solicitud.consultada` row exists with the coordinator as actor

#### Scenario: Coordination report read is in scope

- GIVEN a coordinator opening the dashboard
- WHEN the audit log is read
- THEN a `solicitud.ranking.consultado` row exists

#### Scenario: Student own read is out of scope

- GIVEN a student opening their own request
- WHEN the audit log is read
- THEN no row was added

### Requirement: Closed set of manual catalog events

The set of audit actions MUST gain exactly these eight: `asignatura.creada`,
`asignatura.actualizada`, `asignatura.desactivada`, `asignatura.reactivada`,
`grupo.creado`, `grupo.actualizado`, `grupo.desactivado`, `grupo.reactivado`.
All eight are written by manual writes by staff; `asignatura.reactivada` is
also written by the import apply (see "Import audit"); no import writes any
other of the eight. The set of audit entity types MUST gain
`Asignatura` and `Grupo`. An event with one of these actions MUST identify the
affected record by its id as the entity id and its entity type. Events MUST
continue to be constructible only through the central builders; no other action
or entity type is introduced by this change. Existing events and their payloads
MUST be unchanged, except that the import-level record gains two counts (see
the `catalog-excel-import` delta). No schema change to the audit log is required.

#### Scenario: Action to entity type (table-driven)

| Action | Entity type |
|---|---|
| `asignatura.creada`, `.actualizada`, `.desactivada`, `.reactivada` | `Asignatura` |
| `grupo.creado`, `.actualizado`, `.desactivado`, `.reactivado` | `Grupo` |

- GIVEN a manual write of the kind in the row
- WHEN its audit row is read
- THEN the action and entity type are as shown and the entity id is the id of
  the affected record

#### Scenario: Existing events are unaffected

- GIVEN an import apply that creates accounts
- WHEN its audit rows are read
- THEN the account events are identical in shape to those written before this
  change

### Requirement: One audit row per manual write, in the same transaction

Every successful manual create, update, deactivation and reactivation of an
`Asignatura` or a `Grupo` MUST write exactly one audit row, inside the same
transaction as the data change (per "Audit record is written in the same
transaction as its change"). A refused, invalid, unauthorized, no-op or failed
write MUST write no audit row and leave no data change. The actor MUST be the
authenticated session user, never a value from the request.

#### Scenario: Successful writes (table-driven)

| Write | Audit rows added |
|---|---|
| create Asignatura | 1 (`asignatura.creada`) |
| edit Asignatura with changed fields | 1 (`asignatura.actualizada`) |
| deactivate Asignatura | 1 (`asignatura.desactivada`) |
| reactivate Asignatura | 1 (`asignatura.reactivada`) |
| create Grupo | 1 (`grupo.creado`) |
| edit Grupo with a changed docente, changed days, or both | 1 (`grupo.actualizado`) |
| deactivate Grupo | 1 (`grupo.desactivado`) |
| reactivate Grupo | 1 (`grupo.reactivado`) |

- GIVEN a valid in-scope request by a staff actor
- WHEN the write succeeds
- THEN exactly the audit rows in the row exist for it, with the session user as
  actor

#### Scenario: Writes that must leave no row (table-driven)

| Case |
|---|
| validation failure |
| duplicate key |
| deactivate Asignatura with active groups |
| out-of-scope record |
| unauthorized role |
| edit with no changed field |
| deactivate an already inactive record |
| the data write fails after the audit insert |
| the audit insert fails |
| the write cannot start because catalog writes are busy |

- GIVEN the case from the row
- WHEN the action runs
- THEN no audit row exists for it and the data is unchanged

#### Scenario: Actor from the session

- GIVEN a request whose body claims another actor
- WHEN a manual write succeeds
- THEN the audit row's actor is the session user

### Requirement: Manual event payloads carry field names only

The payload of a manual catalog event MUST be structured data that carries the
discriminator `origen` with value `manual`. For `asignatura.actualizada` and
`grupo.actualizado` it MUST list the names of the fields that changed, and MUST
NOT contain the old or the new values of any field. For
`asignatura.creada` and `grupo.creado` it MUST list field names only. A manual
payload MUST NOT carry a file digest. Where a
payload needs to relate a record to its parent it MUST use stable identifiers
(for example the parent record id), not names or other personal data. No
payload may contain any credential (password, temporary password or hash).
Only a closed list of auditable field names is allowed; a field not on the list
can never be reported as changed. Amendment 2026-10-07: the closed list of
auditable `Grupo` fields MUST include `dias` (the meeting days). A change to the
set of days is reported by the name `dias` only, never by the day values, and
never by the number of days. Two selections of the same set in a different
order are not a change.

#### Scenario: Update lists names, not values

- GIVEN an Asignatura whose `Nombre` and `HorasTotales` are edited
- WHEN its audit payload is read
- THEN it names the two fields and `origen` is `manual`
- AND neither the old nor the new `Nombre` nor hours appear anywhere in it

#### Scenario: Days-only update names `dias` and no day

- GIVEN a Grupo meeting on Monday whose days are edited to Monday and Thursday
  and nothing else changes
- WHEN its audit payload is read
- THEN the field list is exactly `dias` and `origen` is `manual`
- AND the serialized payload contains no day name, day number or count of days

#### Scenario: Created Grupo payload carries no day values

- GIVEN a Grupo created manually with Tuesday and Friday
- WHEN its `grupo.creado` payload is serialized and searched
- THEN it may list the field name `dias` and contains no day value

#### Scenario: Same set in another order is not audited

- GIVEN a Grupo meeting on Monday and Wednesday
- WHEN an edit submits Wednesday and Monday and nothing else changes
- THEN no audit row is written

#### Scenario: Origin discriminator present

- GIVEN any manual catalog event
- WHEN its payload is read
- THEN `origen` equals `manual`

#### Scenario: No values in create, deactivate, reactivate

- GIVEN a created Grupo
- WHEN its payload is serialized and searched
- THEN it contains no `Periodo`, `NumeroGrupo` or docente name or email value

#### Scenario: Payload-leak check

- GIVEN a set of manual catalog events written for a Grupo with a docente
- WHEN every audit payload is serialized and searched for any `HashClave`,
  password or bcrypt pattern
- THEN none is found

### Requirement: Import audit: import-level record plus one event per reactivated Asignatura

The import MUST continue to describe its catalog writes through the single
import-level record. The only per-record catalog events it writes are
`asignatura.reactivada`, one for each `Asignatura` the apply reactivated, so
that a durable record exists of which manual deactivations the import undid.
Each such event MUST be written in the same transaction as the apply, have
entity type `Asignatura` and the reactivated record's id as entity id, and carry
a payload that lists field names only from the closed list (here only `activo`),
no value of any field, the discriminator `origen` with value `importacion`, and
the SHA-256 of the imported file. The payload MUST NOT contain `Codigo`, `Nombre`
or any other cell content, nor any credential. The import MUST NOT write any
other `asignatura.*` or `grupo.*` event; the manual-origin events are otherwise
written only by manual actions.

#### Scenario: Reactivation by import is audited per record

- GIVEN an apply that reactivates asignaturas A and B
- WHEN the audit rows written by it are read
- THEN there are exactly two `asignatura.reactivada` events, one per record id,
  each with entity type `Asignatura`, `origen` `importacion` and the file's
  SHA-256, in addition to the import-level record

#### Scenario: Import emits no other per-record catalog events

- GIVEN an apply that creates, updates, deactivates and reactivates asignaturas
  and grupos
- WHEN the audit rows written by it are read
- THEN the only `asignatura.*` or `grupo.*` actions among them are the
  `asignatura.reactivada` events for the reactivated asignaturas

#### Scenario: No reactivation, no event

- GIVEN an apply that reactivates no asignatura
- WHEN the audit rows written by it are read
- THEN none has an `asignatura.*` or `grupo.*` action

#### Scenario: Import reactivation payload has no values

- GIVEN an `asignatura.reactivada` event written by an import
- WHEN its payload is serialized and searched
- THEN it contains no `Codigo`, `Nombre`, hours or credential value, and the
  origin is distinguishable from a manual event by `origen`

#### Scenario: Event and data change commit together

- GIVEN an apply that fails or rolls back after planning a reactivation
- WHEN the audit log is read
- THEN no `asignatura.reactivada` event and no import-level record exist for it

### Requirement: Closed set of request and document events

The audit actions MUST gain exactly these five: `solicitud.presentada`,
`documento.adjuntado`, `documento.eliminado`, `documento.rechazado`,
`documento.descargado`. The audit entity types MUST gain `Solicitud` and
`DocumentoRespaldo`. Actions map to entity types and the entity id is the
affected record's id: `solicitud.presentada` to `Solicitud`;
`documento.adjuntado`, `documento.eliminado`, and `documento.descargado` to
`DocumentoRespaldo`. `documento.rechazado` concerns no persisted document and
MUST use entity type `Solicitud` with the draft's id. There is no event for
draft creation, autosave, discard, expiry, or orphan cleanup (D14).
Events MUST be built only through the central builders. Existing events and
payloads MUST be unchanged, except that the `solicitud.presentada` payload
carries `consentimientoVersion` (see "Request and document payloads minimise
personal data"); no schema change to the audit log is required.

#### Scenario: Action to entity type (table-driven)

| Action | Entity type |
|---|---|
| `solicitud.presentada` | `Solicitud` |
| `documento.adjuntado`, `documento.eliminado`, `documento.descargado` | `DocumentoRespaldo` |
| `documento.rechazado` | `Solicitud` |

- GIVEN an event of the kind in the row
- WHEN its audit row is read
- THEN action, entity type, and entity id are as shown

#### Scenario: Existing events unchanged

- GIVEN an import apply or a manual catalog write
- WHEN its audit rows are read
- THEN they are identical in shape to those before this change

### Requirement: One audit row per request operation, same transaction (RNF-06)

Each of these MUST write exactly one audit row inside the same transaction as
its data change: successful submit (`solicitud.presentada`), successful
finalize (`documento.adjuntado`), document removal (`documento.eliminado`). A
rejected finalize MUST write one `documento.rechazado` row (nothing else
changes). A blocked, unauthorized, failed, or cancelled operation MUST write no
row and leave no data change. The actor MUST be the session user, never request
input.

#### Scenario: Successful operations (table-driven)

| Operation | Rows added |
|---|---|
| submit valid draft | 1 `solicitud.presentada` |
| finalize accepted | 1 `documento.adjuntado` |
| remove document | 1 `documento.eliminado` |
| finalize rejected (spoofed) | 1 `documento.rechazado` |

- GIVEN an authorized student performing the operation
- WHEN it completes
- THEN exactly the rows in the row exist with the session user as actor

#### Scenario: Operations that leave no row

- GIVEN a blocked submit, an unauthorized call, or a transaction that rolls back
- WHEN the outcome is read
- THEN no audit row exists for it

#### Scenario: Audit failure aborts the change

- GIVEN a submit whose audit insert fails
- WHEN the transaction runs
- THEN the request stays `borrador`

#### Scenario: Actor from the session

- GIVEN a payload claiming another actor
- WHEN a submit succeeds
- THEN the row's actor is the session user

### Requirement: Draft operations are not audited (D14, RNF-06)

Draft creation, autosave of draft fields, confirmed discard, the expiry sweep,
and the orphan blob sweep MUST write no audit row. A `borrador` is not yet a
presented request, and the system-run sweeps have no human actor while
`EventoAuditoria.ActorId` is NOT NULL; auditing of the request starts at
submission. Sweeps MAY emit structured logs with counts only.

Explicit student actions on a supporting document (`documento.adjuntado`,
`documento.eliminado`, `documento.rechazado`) ARE audited from the first file,
even while the request is a `borrador`: the documents carry sensitive data
(RNF-02) and always have a human actor. Document deletions cascaded by discard,
expiry, or sweeps MUST write no audit row.

#### Scenario: Draft lifecycle leaves no row (table-driven)

| Operation | Rows added |
|---|---|
| create draft | 0 |
| autosave a step | 0 |
| confirmed discard | 0 |
| expiry sweep deletes a draft | 0 |
| orphan sweep deletes a blob | 0 |

- GIVEN the operation in the row completes successfully
- WHEN the audit log is read
- THEN the rows added are as shown

### Requirement: Every supporting-document download is audited (D13, RNF-06 a)

Each successful read of a supporting document, in mode `ver` or `descarga`,
by any authorized reader (owning student, in-scope `secretaria`, or
`coordinacion` of the request's career for a request in coordination) MUST
write exactly one `documento.descargado` row with entity type
`DocumentoRespaldo`, the document's id as entity id, the reading session user
as actor, and the mode in the payload. The row MUST be written after
authorization succeeds and the stored file is opened, and before any file
bytes are sent; if the audit insert fails, the download MUST fail with no file
bytes. A denied, unknown-id, out-of-scope or failed download (stored file
missing or unreadable) MUST write no row. Repeated downloads MUST each write
their own row. The payload MAY carry the request id and detected content type;
it MUST follow the payload minimisation rules.

#### Scenario: Successful download

- GIVEN the owning student and a `valido` document
- WHEN they download it
- THEN exactly one `documento.descargado` row exists with entity `DocumentoRespaldo`, the document id, and the student as actor

#### Scenario: Coordinator read audited

- GIVEN a coordinator of career C and a `valido` document of a request of career C in `en_revision_coordinacion`
- WHEN they open it in mode `ver`
- THEN exactly one `documento.descargado` row exists with the coordinator as actor and mode `ver`

#### Scenario: Two downloads, two rows

- GIVEN the owner downloads the same document twice
- WHEN the audit log is read
- THEN two `documento.descargado` rows exist for it

#### Scenario: No row on denial or failure (table-driven)

| Case | Rows added |
|---|---|
| anonymous caller | 0 |
| another student | 0 |
| out-of-scope secretary | 0 |
| coordinator of another career | 0 |
| unknown document id | 0 |
| stored file missing | 0 |

- GIVEN the case in the row
- WHEN the download route is called
- THEN no file bytes are returned and the rows added are as shown

#### Scenario: Audit failure blocks the download

- GIVEN an authorized download whose audit insert fails
- WHEN the route runs
- THEN no file bytes are returned

#### Scenario: Staff read carries the mode

- GIVEN an in-scope secretary opening a document in mode `ver` and then `descarga`
- WHEN the audit log is read
- THEN two rows exist with the secretary as actor and modes `ver` and `descarga`

### Requirement: Request and document payloads minimise personal data (RNF-02, RN-02, RN-25)

Payloads MUST be structured and identify records by stable ids. They MAY carry
counts (subjects, documents), the detected content type, size, and for
`documento.rechazado` the rejection reason code. The `solicitud.presentada`
payload MUST also carry `consentimientoVersion`, the consent version stored on
the request in the same transaction. They MUST NOT carry the cause, dates,
student name, CIF, email, career, file name, file content, or storage location
or URL, nor any credential, nor the consent text or the consent timestamp.

#### Scenario: Submit payload

- GIVEN a submitted request
- WHEN the `solicitud.presentada` payload is serialized and searched
- THEN it contains no cause, date, name, CIF, email, or career value

#### Scenario: Consent version in the payload

- GIVEN a request submitted with consent version `2026-10-20`
- WHEN the `solicitud.presentada` payload is read
- THEN `consentimientoVersion` equals the version stored on the request
- AND the payload contains no consent text and no consent timestamp

#### Scenario: Blocked submit adds no consent audit

- GIVEN a submit refused with `consent_required` or `consent_outdated`
- WHEN the audit log is read
- THEN no row was added

#### Scenario: Rejection payload

- GIVEN a rejected upload named `diagnosis.pdf`
- WHEN the `documento.rechazado` payload is searched
- THEN it holds the reason code and no file name or location

#### Scenario: Leak check

- GIVEN all events from one intake flow
- WHEN every payload is searched for store URLs, tokens, or hash patterns
- THEN none is found

### Requirement: Closed set of review events (RF-07, RF-08, RNF-06 a)

The audit actions MUST gain exactly these seven: `solicitud.aprobada`,
`solicitud.rechazada`, `solicitud.devuelta`, `solicitud.corregida`,
`solicitud.consultada`, `solicitud.cola.consultada` and `documento.retirado`.
The entity types MUST gain `Facultad`. Mapping: the first five concern entity
type `Solicitud` with the request id as entity id; `solicitud.cola.consultada`
concerns entity type `Facultad` with the caller's `FacultadId` as entity id;
`documento.retirado` concerns entity type `DocumentoRespaldo` with the document
id as entity id and is written when a correction retires a document of a
previous revision. Events MUST be built only through the
central builders. Existing events and payloads MUST be unchanged, except for
the mode field on `documento.descargado`. No schema change to the audit log is
required.

#### Scenario: Action to entity type (table-driven)

| Action | Entity type | Entity id |
|---|---|---|
| `solicitud.aprobada`, `.rechazada`, `.devuelta` | `Solicitud` | request id |
| `solicitud.corregida` | `Solicitud` | request id |
| `solicitud.consultada` | `Solicitud` | request id |
| `solicitud.cola.consultada` | `Facultad` | facultad id |
| `documento.retirado` | `DocumentoRespaldo` | document id |

- GIVEN an event of the kind in the row
- WHEN its audit row is read
- THEN action, entity type and entity id are as shown

### Requirement: One audit row per decision and correction, same transaction (RF-07, RF-08, RNF-06)

A successful decision MUST write exactly one of `solicitud.aprobada`,
`solicitud.rechazada` or `solicitud.devuelta`, and a successful resubmission of
a returned request MUST write exactly one `solicitud.corregida`, each inside
the same transaction as the state change (per "Audit record is written in the
same transaction as its change"). A refused, unauthorized, out-of-scope,
lost-race, validation-failed or rolled-back operation MUST write no row. The
actor MUST be the session user, never request input.

#### Scenario: Successful operations (table-driven)

| Operation | Rows added |
|---|---|
| approve | 1 `solicitud.aprobada` |
| reject (confirmed) | 1 `solicitud.rechazada` |
| return with RN-17 code | 1 `solicitud.devuelta` |
| owner resubmits a returned request | 1 `solicitud.corregida` |

- GIVEN an authorized actor performing the operation
- WHEN it completes
- THEN exactly the rows in the row exist with the session user as actor

#### Scenario: Lost race writes no row

- GIVEN two secretaries deciding the same request at once
- WHEN both complete
- THEN exactly one decision audit row exists

#### Scenario: Nothing written on refusal (table-driven)

| Case |
|---|
| reject with empty text |
| return with a code outside RN-17 |
| decision by another role |
| decision on an out-of-scope request |
| decision on an already decided request |
| the audit insert fails |

- GIVEN the case from the row
- WHEN the action runs
- THEN no audit row exists and the request is unchanged

### Requirement: Staff reads are audited (RNF-06 a, RNF-01)

Each time a `secretaria` in scope successfully opens a request detail the
system MUST write exactly one `solicitud.consultada` row; each time a
`secretaria` successfully opens a tab of the review list (Pendientes,
En coordinacion or Aprobadas) it MUST write exactly one
`solicitud.cola.consultada` row. Each time a `coordinacion` of the request's
career successfully opens the detail of a request with an open escalation or a
notice it MUST write exactly one `solicitud.consultada` row, and each time it
successfully opens its escalation list exactly one `escalamiento.cola.consultada`
row. A denied, out-of-scope, unknown-id or failed open MUST write no row. A
single page render MUST write one row regardless of framework prefetch,
re-render or navigation caching, and a test MUST cover this exactly-once
behavior. The audit insert MUST NOT be skipped silently: if it fails, the page
MUST NOT return the data. Reads by a student of their own requests (list,
detail, correction screen) MUST NOT be audited.

#### Scenario: Detail open

- GIVEN an in-scope secretary
- WHEN they open a request detail once
- THEN exactly one `solicitud.consultada` row exists with them as actor

#### Scenario: Tab open

- GIVEN an in-scope secretary
- WHEN they open the En coordinacion tab once
- THEN exactly one `solicitud.cola.consultada` row exists

#### Scenario: Coordinator list and detail

- GIVEN a coordinator of career C
- WHEN they open the list once and one escalated detail once
- THEN one `escalamiento.cola.consultada` row (entity `Carrera`) and one `solicitud.consultada` row exist with them as actor

#### Scenario: Prefetch and re-render do not duplicate

- GIVEN a detail link rendered in a tab and a re-render of the page
- WHEN the user has not yet opened the detail
- THEN no `solicitud.consultada` row exists; after one open there is exactly one

#### Scenario: Denied open writes nothing

- GIVEN a secretary of facultad A opening a facultad B request, a coordinator opening a request of another career, or a student opening the queue
- WHEN the request is processed
- THEN no row is written

#### Scenario: Audit failure blocks the read

- GIVEN an in-scope detail open whose audit insert fails
- WHEN the page runs
- THEN no request data is returned

#### Scenario: Student reads are not audited

- GIVEN a student opening `/requests` and `/requests/[id]` for their own request
- WHEN the audit log is read
- THEN no row was added

### Requirement: Review payloads minimise personal data (RNF-06, RN-02)

Payloads of the review events MUST be structured and identify records by
stable ids. Decision payloads MAY carry the previous and new state, the
template code and, for return, the RN-17 reason code, and counts. Read payloads
MAY carry the request state (`solicitud.consultada`) or the number of
requests listed together with the tab code (`pendiente`, `en_revision_coordinacion`
or `aprobada`) for `solicitud.cola.consultada` (count and tab code only).
Payloads MUST NOT carry the decision text or any free text, student name, CIF,
email, career, cause, dates, file name, or the list of request ids of the
queue, nor any credential. `documento.descargado` payloads MUST carry the mode
(`ver` or `descarga`).

#### Scenario: Decision payload has codes, no text

- GIVEN a rejection with a confirmed text containing a diagnosis
- WHEN the `solicitud.rechazada` payload is serialized and searched
- THEN it contains no part of the text, name, CIF, email or date

#### Scenario: Return payload has the code

- GIVEN a return with `fecha_alterada`
- WHEN the `solicitud.devuelta` payload is read
- THEN it carries the code `fecha_alterada` and no free text

#### Scenario: Tab open payload is count and tab code

- GIVEN a Pendientes tab of three requests
- WHEN `solicitud.cola.consultada` is read
- THEN it carries the count 3 and the tab code `pendiente` and no request id

#### Scenario: Download mode recorded

- GIVEN a staff attachment download
- WHEN its `documento.descargado` payload is read
- THEN it carries mode `descarga`

### Requirement: Closed set of remission events

The audit actions MUST gain exactly these six: `remision.creada`,
`remision.enviada`, `remision.fallida`, `remision.bloqueada`,
`remision.reenviada`, `documento.formato_especial`. The entity types MUST gain
`Remision` (entity id is the remission id); `documento.formato_especial` is
recorded against the uploaded document (existing entity type `DocumentoRespaldo`,
the document id) once per valid upload, in the upload's transaction. A refused
staff upload MUST reuse the existing `documento.rechazado` event with its
existing payload shape. `remision.creada` MUST be written in the approval transaction,
one per remission. `remision.enviada` MUST be written when a send succeeds,
`remision.fallida` when it fails, `remision.bloqueada` when a blocker is
detected, and `remision.reenviada` when a secretary triggers a resend. Events
MUST be built only through the central builders. Existing events and payloads
MUST be unchanged.

#### Scenario: Approval events
- GIVEN an approval creating two remissions
- WHEN the audit rows are read
- THEN one `solicitud.aprobada` and two `remision.creada` exist, committed together

#### Scenario: Send outcomes (table-driven)

| Outcome | Row |
|---|---|
| send succeeds | `remision.enviada` |
| provider error | `remision.fallida` |
| missing email, missing format, size over limit | `remision.bloqueada` |
| secretary resend | `remision.reenviada` |

- GIVEN the outcome in the row
- WHEN it completes
- THEN the row shown exists with entity type `Remision`

#### Scenario: Format upload audited
- GIVEN a secretary uploading a valid special-format file
- WHEN the upload succeeds
- THEN one `documento.formato_especial` row exists for the document with the secretary as actor
- AND its payload holds only the request id, file type code, size in bytes and the count of unblocked remissions, no file name, name or email

#### Scenario: Refused format audited
- GIVEN a secretary uploading a file whose real format or size is refused
- WHEN the upload is refused
- THEN one `documento.rechazado` row exists with the request id and reason code, and no `documento.formato_especial` row

#### Scenario: No row without an attempt
- GIVEN a denied, out-of-scope or `already_attached` resend or upload, or a retry that finds only `enviada` remissions
- WHEN processed
- THEN no audit row is written

### Requirement: Remission and format-upload payloads are code-only

Remission and `documento.formato_especial` payloads MUST be structured,
identify records by ids, and MAY carry the reason code, attachment count, file
type code, size in bytes, unblocked-remission count and the request id. They MUST NOT carry email
addresses, teacher or student names, CIF, cause, message text, file names,
provider response bodies, storage locations, or any credential.

#### Scenario: Leak check
- GIVEN all remission events of one approval, including a failed send whose provider error contains an email
- WHEN every payload is serialized and searched
- THEN no email, name, cause, file name, URL or token is found

### Requirement: Actor of remission events

Events from a secretary action (approval, resend, format upload) MUST carry the session user
as actor. Events from the scheduled retry have no human session and MUST be
attributed to the approving secretary of the request; the actor MUST never come
from request input.

#### Scenario: Scheduled retry actor
- GIVEN a pending remission retried by the scheduled job
- WHEN its audit row is read
- THEN the actor is the secretary who approved the request

### Requirement: Closed set of enrollment events (RNF-06)

The audit actions MUST gain exactly these three: `inscripcion.creada`,
`inscripcion.reactivada`, `inscripcion.desactivada`. The audit entity types
MUST gain `Inscripcion`. An enrollment has a composite key, so the event MUST
use the student id as the entity id and MUST carry the group id in the payload,
so that both halves of the key are recoverable from the row and a student's
enrollment history is served by the entity index. Events MUST be
built only through the central builders. Existing events and their payloads
MUST be unchanged, and no schema change to the audit log is required.

#### Scenario: Action to meaning (table-driven)

| Change | Action | Entity type |
|---|---|---|
| inscripcion row created active | `inscripcion.creada` | `Inscripcion` |
| inactive inscripcion set active | `inscripcion.reactivada` | `Inscripcion` |
| active inscripcion set inactive (drop or replaced) | `inscripcion.desactivada` | `Inscripcion` |

- GIVEN a change of the kind in the row
- WHEN its audit row is read
- THEN the action and entity type are as shown, the entity id is the student id
  and the payload holds the group id

#### Scenario: Existing events unaffected

- GIVEN a manual catalog write or a request submit
- WHEN its audit rows are read
- THEN they are identical in shape to those written before this change

### Requirement: One audit row per enrollment change, same transaction (RNF-06)

Every successful change of an `Inscripcion` made by the enrollment writer,
whether the student or a secretaría acts, MUST write exactly one audit row per
row changed, inside the same transaction as the data change (per "Audit record
is written in the same transaction as its change"). A replace changes two rows
and MUST therefore write two rows, a `inscripcion.desactivada` for the previous
group and an `inscripcion.creada` or `inscripcion.reactivada` for the new one,
committed together. A refused, invalid, unauthorized, no-op, cancelled or failed
operation MUST write no row and leave no data change. The actor MUST be the
authenticated session user who performed the change (the student, or the
secretaría for a staff write), never request input.
(Previously: the writer was the student's and the actor was the student.)

#### Scenario: Successful operations (table-driven)

| Operation | Rows added |
|---|---|
| enroll, no prior row | 1 `inscripcion.creada` |
| enroll, inactive prior row | 1 `inscripcion.reactivada` |
| confirmed drop or staff deactivation | 1 `inscripcion.desactivada` |
| confirmed replace or staff change group, new row | 1 `inscripcion.desactivada`, 1 `inscripcion.creada` |
| confirmed replace or staff change group, inactive prior row of the new group | 1 `inscripcion.desactivada`, 1 `inscripcion.reactivada` |
| staff reactivation | 1 `inscripcion.reactivada` |
| staff create, no prior row | 1 `inscripcion.creada` |

- GIVEN a student or a secretaría performing the operation
- WHEN it succeeds
- THEN exactly the rows shown exist, with the session user as actor

#### Scenario: Operations that leave no row (table-driven)

| Case |
|---|
| enroll in an already active group |
| group not offered (older period, inactive grupo, inactive asignatura) |
| drop or deactivation of an already inactive or foreign enrollment |
| cancelled dialog |
| a role that may not perform the operation |
| out-of-scope student on a staff write |
| the data write fails |
| the audit insert fails |

- GIVEN the case from the row
- WHEN the action runs
- THEN no audit row exists for it and the data is unchanged

#### Scenario: Actor from the session

- GIVEN a payload claiming another actor or student
- WHEN an enrollment change succeeds
- THEN the audit row's actor is the session user

### Requirement: Enrollment payloads carry identifiers only (RNF-06, RNF-02)

The payload of an enrollment event MUST be structured data that identifies the
record by stable ids (`estudianteId`, `grupoId`). It MAY carry a closed code
telling whether a deactivation was a drop or a replacement. It MUST NOT carry
the asignatura, the period, the group number, any docente name, email or phone,
the student's name, CIF or email, nor any credential.

#### Scenario: Payload has ids and no names

- GIVEN an enrollment event for a group with a docente
- WHEN the payload is serialized and searched
- THEN it holds the student id and the group id
- AND it contains no `Periodo`, `NumeroGrupo`, asignatura code or name, docente
  name, email or phone, and no student name, CIF or email

#### Scenario: Payload-leak check

- GIVEN all enrollment events of a create, a replace and a drop
- WHEN every payload is searched for password, hash or bcrypt patterns
- THEN none is found

### Requirement: Closed set of escalation events (RF-10, RF-15, RNF-06 a)

The audit actions MUST gain exactly these eight: `solicitud.escalada`,
`solicitud.escalamiento_resuelto`, `solicitud.reporte_inasistencias`,
`escalamiento.notificacion_enviada`, `escalamiento.notificacion_fallida`,
`escalamiento.notificacion_bloqueada`, `escalamiento.notificacion_reenviada`
and `escalamiento.cola.consultada`. The entity types MUST gain `Escalamiento`
and `Carrera`. Events MUST be built only through the central builders.
Existing events and payloads MUST be unchanged, except as modified below.

#### Scenario: Action to entity type (table-driven)

| Action | Entity type | Entity id |
|---|---|---|
| `solicitud.escalada` | `Solicitud` | request id |
| `solicitud.escalamiento_resuelto` | `Solicitud` | request id |
| `solicitud.reporte_inasistencias` | `Solicitud` | request id |
| `escalamiento.notificacion_enviada`, `.notificacion_fallida`, `.notificacion_bloqueada`, `.notificacion_reenviada` | `Escalamiento` | escalation record id |
| `escalamiento.cola.consultada` | `Carrera` | caller's `CarreraId` |

- GIVEN an event of the kind in the row
- WHEN its audit row is read
- THEN action, entity type and entity id are as shown

#### Scenario: Existing events unchanged

- GIVEN an approval, a decision or a remission send
- WHEN its audit rows are read
- THEN they are identical in shape to those before this change

### Requirement: One audit row per escalation operation, same transaction (RNF-06)

A successful escalation MUST write exactly one `solicitud.escalada`; a
successful coordination answer exactly one `solicitud.escalamiento_resuelto`;
a successful report (with its notice) exactly one `solicitud.reporte_inasistencias`;
each inside the same transaction as its state or data change. A send MUST
write `escalamiento.notificacion_enviada` when it succeeds,
`escalamiento.notificacion_fallida` when it fails,
`escalamiento.notificacion_bloqueada` when no recipient exists, and
`escalamiento.notificacion_reenviada` when a secretary triggers a resend whose
attempt wins the claim and ends in a recorded outcome (sent, failed or no
recipient); that row MUST be written in the same transaction as the outcome
row, never when the resend is merely authorized. A refused, unauthorized,
out-of-scope, lost-race, validation-failed, rolled-back operation, a resend of
an `enviada` notification, a resend whose claim is lost or skipped because
another attempt holds the send, a resend of the notification of an answered
escalation, an attempt that finds the mail service not configured (nothing was
attempted, so it is not a failed send), or a scheduled run that finds nothing
to send MUST write no row. The actor MUST be the session user, never request
input.

#### Scenario: Successful operations (table-driven)

| Operation | Rows added |
|---|---|
| escalate | 1 `solicitud.escalada` |
| coordination answer | 1 `solicitud.escalamiento_resuelto` |
| record report | 1 `solicitud.reporte_inasistencias` |
| send succeeds | 1 `escalamiento.notificacion_enviada` |
| provider error | 1 `escalamiento.notificacion_fallida` |
| no recipient | 1 `escalamiento.notificacion_bloqueada` |
| secretary resend that sends | 1 `escalamiento.notificacion_reenviada` |

- GIVEN an authorized actor performing the operation
- WHEN it completes
- THEN exactly the rows in the row exist with the session user as actor (or the attributed user for the scheduled job)

#### Scenario: Nothing written on refusal (table-driven)

| Case |
|---|
| escalation with empty note |
| escalation of a non-pendiente request |
| escalation refused because the career has no active `coordinacion` account (E17) |
| answer by another career's coordinator |
| report on a non-aprobada request |
| lost race on escalation or answer |
| resend of an `enviada` notification |
| resend whose claim is lost or skipped (another attempt holds the send) |
| resend of the notification of an answered escalation |
| send attempt while the mail service is not configured |
| the audit insert fails |

- GIVEN the case from the row
- WHEN the action runs
- THEN no audit row exists and the data is unchanged

### Requirement: Escalation payloads are code-only (RNF-02, RNF-06)

Spec id FE-31. Escalation payloads MUST be structured and identify records by stable ids.
They MAY carry the reason code, the previous and new state, the escalation
record id, the report id, the notification reason code, the number of
recipients and the request id. They MUST NOT carry the note, the answer or any
free text, student, teacher or coordinator names, CIF, email addresses, cause,
dates, message text, provider response bodies or any credential.
`escalamiento.cola.consultada` MUST carry the count only. The reason code of an
escalation is one of `sospecha_documento`, `caso_especial` and `otro`; the note
that describes an `otro` escalation MUST NOT appear in any payload.
(Previously: the reason code was `sospecha_documento` or `caso_especial`.)

#### Scenario: Payloads hold codes only

- GIVEN an escalation with a note naming a diagnosis, an answer, a report naming a teacher, and a failed send whose provider error contains an email
- WHEN every payload of those events is serialized and searched
- THEN no part of the note or answer, no name, CIF, email or date is found

#### Scenario: Escalation payload

- GIVEN a successful escalation
- WHEN its `solicitud.escalada` payload is read
- THEN it carries the reason chosen by the secretary, `sospecha_documento`, `caso_especial` or `otro` (E18), and the previous and new state

#### Scenario: Payload of an `otro` escalation holds no description (4.9 RF-10 a, b)

- GIVEN an `otro` escalation whose note describes a family situation
- WHEN every payload of its operation is serialized and searched
- THEN the code `otro` is found and no part of the note is

### Requirement: Actor of notification events from the scheduled job

Notification events from a secretary action (escalation, report, resend) MUST
carry the session user as actor. Events from the scheduled retry have no human
session and MUST be attributed to the secretary who created the escalation
record; the actor MUST never come from request input.

#### Scenario: Scheduled retry actor

- GIVEN a `pendiente` notification retried by the scheduled job
- WHEN its audit row is read
- THEN the actor is the secretary who escalated or recorded the report

### Requirement: Closed set of report events (RF-17 e, RF-13, RNF-06 a) [S1, S2, S3]

The audit actions MUST gain exactly these three: `solicitud.ranking.consultado`
(S1), `solicitud.reporte.consultado` (S2) and `solicitud.reporte.descargado`
(S3). Each event MUST use the entity type `Carrera` (already in the set, added
by the escalation events) with the coordinator's `carreraId` as entity id.
Events MUST be built only through the central builders. Existing events and
payloads MUST be unchanged, and no schema change to the audit log is required.

#### Scenario: Action to entity type (table-driven)

| Action | Entity type | Entity id |
|---|---|---|
| `solicitud.ranking.consultado` | `Carrera` | carrera id |
| `solicitud.reporte.consultado` | `Carrera` | carrera id |
| `solicitud.reporte.descargado` | `Carrera` | carrera id |

- GIVEN an event of the kind in the row
- WHEN its audit row is read
- THEN action, entity type and entity id are as shown and the actor is the session user

#### Scenario: Existing events unchanged

- GIVEN a review decision or a document download
- WHEN its audit rows are read
- THEN they are identical in shape to those written before this change

### Requirement: One audit row per report view and download (RNF-06 a) [S1, S2, S3]

Each successful render of the dashboard and of the detail, and each successful
download, MUST write exactly one row of its action. A denied, `none`-scope,
unknown or failed operation MUST write no row. A single render MUST write one
row regardless of prefetch, re-render or navigation caching, and a test MUST
cover it. The row MUST be written after the data load and, for a download,
before any bytes are sent. If the insert fails the page or route MUST NOT return
the data. The actor MUST be the session user, never request input. Repeated
downloads each write their own row.

#### Scenario: Successful operations (table-driven)

| Operation | Rows added |
|---|---|
| open dashboard | 1 `solicitud.ranking.consultado` |
| open detail | 1 `solicitud.reporte.consultado` |
| download workbook | 1 `solicitud.reporte.descargado` |
| download twice | 2 `solicitud.reporte.descargado` |

- GIVEN an in-scope coordinator performing the operation
- WHEN it succeeds
- THEN exactly the rows shown exist with the session user as actor

#### Scenario: Operations that leave no row (table-driven)

| Case |
|---|
| unauthorized role or anonymous caller |
| coordinator without a career |
| the data read fails |
| the audit insert fails (and no data or bytes are returned) |

- GIVEN the case from the row
- WHEN the operation runs
- THEN no audit row exists for it

#### Scenario: Prefetch and re-render do not duplicate

- GIVEN a link to a report page rendered in the sidebar and a re-render of the page
- WHEN the coordinator has not opened it
- THEN no report row exists; after one open there is exactly one

### Requirement: Report payloads are codes and counts only (RNF-06, RN-02) [S1, S2, S3]

Report payloads MUST be structured and MAY carry: the period code, a teacher
id, a cause code, a flag that a student term was used, the total or row count,
the number of entries shown per ranking, and the page. They MUST NOT carry the
student search term, any student name, CIF, email, cause of a named student,
absence dates, request ids, teacher or subject names, the list of entries, nor
any credential.

#### Scenario: Dashboard payload

- GIVEN a dashboard open for `2026-S2` showing rankings of 10, 4 and 7 entries
- WHEN the payload is read
- THEN it holds the period code and the counts and no name, CIF or request id

#### Scenario: Student term never stored

- GIVEN a detail open filtered by the student term "Maria Lopez"
- WHEN the payload is serialized and searched
- THEN the term does not appear and a "student term used" flag is true

#### Scenario: Download payload

- GIVEN a download with a period and cause filter returning 12 requests
- WHEN the payload is read
- THEN it holds the period code, the cause code and the count 12, and no student data

### Requirement: Closed set of retention events (RNF-04, RN-27, RNF-06)

The audit actions MUST gain exactly one: `usuario.cancelado`. It MUST use entity
type `Usuario` with the cancelled student's id as entity id, and MUST be built
only through the central builders. Its payload MUST be structured and carry only
counts and the closed code `retencion_5_anios`; it MUST NOT carry names, emails,
`Cif`, free text, request ids or any credential. Existing events and payloads
MUST be unchanged, and no schema change to the audit log's structure is required.

#### Scenario: Action to entity type

- GIVEN a student cancelled by the retention run
- WHEN its audit row is read
- THEN the action is `usuario.cancelado`, the entity type is `Usuario` and the entity id is the student id

#### Scenario: Payload has counts and a code

- GIVEN that row
- WHEN its payload is serialized and searched
- THEN it holds counts and `retencion_5_anios` and no name, email, CIF or text

#### Scenario: Existing events unchanged

- GIVEN a manual write or a request submit
- WHEN its audit rows are read
- THEN they are identical in shape to those written before this change

### Requirement: MD-31 Closed set of manual document data events (RF-14, RNF-06 a)

The audit actions MUST gain exactly one: `documento.datos_registrados`. It MUST
use the existing entity type `DocumentoRespaldo` with the id of the document as
entity id, and MUST be built only through the central builders. The audit entity
types MUST NOT gain any value. Existing events and payloads MUST be unchanged,
and no schema change to the audit log is required.

#### Scenario: Action to entity type

- GIVEN a successful save of manual data for document 41
- WHEN its audit row is read
- THEN the action is `documento.datos_registrados`, the entity type is `DocumentoRespaldo` and the entity id is 41

#### Scenario: Existing events unchanged

- GIVEN a decision, an escalation or a document download
- WHEN its audit rows are read
- THEN they are identical in shape to those written before this change

### Requirement: MD-32 One audit row per manual data save, same transaction (RF-14, RNF-06)

Every successful save of manual data of one document that changes at least one
datum, the type or a mark MUST write exactly one `documento.datos_registrados`
row, inside the same transaction as the data change (per "Audit record is
written in the same transaction as its change"), whatever the number of fields
that changed. A refused, invalid, unauthorized, out-of-scope, no-op, lost-race,
rolled-back or failed save MUST write no audit row and leave no data change. The
actor MUST be the authenticated session user, never request input. Opening the
staff detail MUST keep writing its own `solicitud.consultada` row and no
`documento.datos_registrados` row.

#### Scenario: Successful save (table-driven)

| Save | Audit rows added |
|---|---|
| issuer changed | 1 `documento.datos_registrados` |
| issuer, rest period and firma changed in one save | 1 `documento.datos_registrados` |
| a manual value cleared | 1 `documento.datos_registrados` |
| two documents saved one after the other | 2 `documento.datos_registrados` |

- GIVEN an in-scope secretary saving the data of a document of a `pendiente` request
- WHEN the save succeeds
- THEN exactly the rows shown exist, with the session user as actor

#### Scenario: Saves that must leave no row (table-driven)

| Case |
|---|
| validation failure |
| request not `pendiente` |
| unauthorized role or anonymous caller |
| out-of-scope request, unknown document id, document that is not current |
| no field changed |
| the data write fails after the audit insert |
| the audit insert fails |

- GIVEN the case from the row
- WHEN the action runs
- THEN no audit row exists for it and the data is unchanged

#### Scenario: Actor from the session

- GIVEN a request whose body claims another actor
- WHEN a save succeeds
- THEN the audit row's actor is the session user

#### Scenario: Open and save are separate rows

- GIVEN an in-scope secretary who opens a detail and then saves a datum
- WHEN the audit log is read
- THEN one `solicitud.consultada` row and one `documento.datos_registrados` row exist for them

### Requirement: MD-33 Manual data payload carries field names only (RF-14, RNF-02, RNF-06)

The payload of `documento.datos_registrados` MUST be structured data with
exactly two keys: `solicitudId` (the request id) and `campos`, the names of the
fields that changed, taken from a closed list: `nombreEstudiante`, `emisor`,
`fechaEmision`, `reposo`, `tipoDocumento`, `tieneFirma`, `tieneSello`. The
document is identified by the entity id of the audit row. A field not on the
list can never be reported as changed. A cleared value is reported by its name
like any other change. The payload MUST NOT contain the old or the new value of
any field: no student name, issuer, date, number of days, type code, or mark
state (`Sí`, `No`). It MUST NOT contain a file name, a storage location, any
other personal data or any credential.

#### Scenario: Names, not values

- GIVEN a save of issuer "Clinica Santa Fe", rest 2026-11-05 to 2026-11-07, type `constancia_medica` and firma `No`
- WHEN the payload is read
- THEN it lists `emisor`, `reposo`, `tipoDocumento` and `tieneFirma`
- AND serialized and searched it contains none of those values, no date and no day count

#### Scenario: Cleared value

- GIVEN a manual issuer that the secretary clears
- WHEN the payload is read
- THEN it lists `emisor` and no value

#### Scenario: Closed list

- GIVEN every field of the manual data form
- WHEN the payloads of saves that change each one are read
- THEN each name is on the closed list and no other name appears

#### Scenario: Payload-leak check

- GIVEN all audit rows of a request with manual data, a decision and a detail open
- WHEN every payload is serialized and searched for any manual value, student name, CIF, email or file name
- THEN none is found

### Requirement: Staff enrollment events are distinguishable and add nothing (RNF-06, RNF-02, RF-12 a)

A staff write MUST use the same three actions and the entity type `Inscripcion`
of the closed set of enrollment events: no write action, entity type or
`motivo` code is added (the two read actions of the next requirement are the
only additions). The entity id MUST be the student's id, never the staff user's, and
the payload MUST carry the same ids and closed codes as a student write
(`estudianteId`, `grupoId`, and `motivo` where it applies). The staff user is
recorded only as the actor, which is what tells a staff event from a student
event. The payload MUST NOT carry the staff user's id, name or email, the
student's name or CIF, nor a count of requests. Reads are audited by the
separate requirement below (owner decision D10, 2026-11-19).

#### Scenario: Staff and student event shape is identical

- GIVEN a student drop and a staff deactivation of the same group
- WHEN both audit rows are read
- THEN action, entity type, entity id and payload keys match and only the actor differs

#### Scenario: Staff payload has ids and no names

- GIVEN a staff change group with a deactivated and a created row
- WHEN every payload is serialized and searched
- THEN it holds the student id and the group ids and no name, CIF, email, staff id, count of requests or credential

### Requirement: One audit row per staff read of inscriptions (RNF-06 a, RNF-02, RF-12 a) [S1, S3]

Owner decision D10 (2026-11-19): RNF-06 (a) is applied literally to this
capability. Each successful load of the inscriptions list (S1) and each
successful student search of the assign page (S3) MUST write exactly one audit
row, with the session user as actor. Following the scope-read precedent
(`solicitud.cola.consultada`, `solicitud.ranking.consultado`), the entity is the
caller's scope, not a student: entity type `Facultad` and the id of the
secretaria's facultad. The actions are `inscripcion.lista.consultada` and
`inscripcion.estudiantes.consultada`, added to the closed set of audit actions.
The payload MUST carry only closed, non-identifying values: the period, the
status filter, which filters are present (booleans), the page and the number of
rows returned. It MUST NOT carry the search text, any student id, name or CIF,
any group or asignatura id typed as a filter, nor a count of requests. A read
that fails or returns the degraded state MUST write no audit row. The student
search is not bound to a period, so its payload MUST record the period as the
empty string `""` and the status as `active`, and the only filter present is the
search term (`q: true`). A blank search term reads and audits nothing (owner
decision, 2026-11-22).

#### Scenario: List load writes one row without student data

- GIVEN a secretaria of facultad F with search text "Pérez"
- WHEN the inscriptions list loads successfully
- THEN exactly one `inscripcion.lista.consultada` row exists with entity `Facultad` F
- AND its payload holds no search text, no student id and no name or CIF

#### Scenario: Student search writes one row

- GIVEN the assign page in S3
- WHEN a student search returns results
- THEN exactly one `inscripcion.estudiantes.consultada` row exists with entity `Facultad` F
- AND its payload records `periodo` as `""`, `status` as `active` and only `q` as a present filter

#### Scenario: Blank student search writes nothing

- GIVEN the assign page with an empty search term
- WHEN the page renders
- THEN no student is read and no audit row is written

#### Scenario: Degraded read writes nothing

- GIVEN the database is unavailable
- WHEN the list loads in the degraded state
- THEN no audit row is written

### Requirement: DM-AUD-1 Closed set of docente maintenance and staff creation events (RF-12 a, RNF-06 a)

The set of audit actions MUST gain exactly these two: `usuario.desactivado` and
`usuario.reactivado`. Together with two actions that already exist, they describe
the writes of this change:

| Action | Written by | Origin |
|---|---|---|
| `usuario.actualizado` | a manual edit of a docente by a `secretaria` (also by the import, as before) | `manual` (import: `importacion`) |
| `usuario.desactivado` | a manual deactivation of a docente | `manual` |
| `usuario.reactivado` | a manual reactivation of a docente | `manual` |
| `usuario.creado` | the creation of an account at `/users/new`, for every role that form can create (also by the import, as before) | `manual` (import: `importacion`) |

An event with one of these actions MUST identify the affected account by its id as
the entity id, with entity type `Usuario` (existing). The direction of a toggle
MUST be readable from the action alone. Events MUST continue to be constructible
only through the central builders. No new entity type is introduced and no schema
change of the audit log is required. Existing import events and their payloads
MUST be unchanged.

#### Scenario: Action to entity type (table-driven)

| Write | Action | Entity type |
|---|---|---|
| edit of a docente with changed fields | `usuario.actualizado` | `Usuario` |
| deactivation of a docente | `usuario.desactivado` | `Usuario` |
| reactivation of a docente | `usuario.reactivado` | `Usuario` |
| account created at `/users/new` | `usuario.creado` | `Usuario` |

- GIVEN the write from the row
- WHEN its audit row is read
- THEN the action and entity type are as shown and the entity id is the id of the
  affected account

#### Scenario: The set of actions is exactly the old set plus two

- GIVEN the closed list of audit actions before this change
- WHEN it is compared with the list after
- THEN the difference is exactly `usuario.desactivado` and `usuario.reactivado`

#### Scenario: Import events are unaffected [PG]

- GIVEN an import apply that creates one docente and updates another
- WHEN its account audit rows are read
- THEN they are `usuario.creado` and `usuario.actualizado` with `origen`
  `importacion` and the file digest, identical in shape to those written before
  this change

### Requirement: DM-AUD-2 One audit row per docente write and per staff account creation (RF-12 a, RNF-06 a)

Every successful manual edit that changes a field, every successful deactivation
and every successful reactivation of a docente, and every successful creation of
an account at `/users/new`, MUST write exactly one audit row, inside the same
transaction as the data change (per "Audit record is written in the same
transaction as its change"). A refused, invalid, unauthorized, no-op, busy or
failed write MUST write no audit row and leave no data change. The actor MUST be
the authenticated session user, never a value from the request. The page loads of
the edit page and of the creation form write nothing (per "Scope limited to write
events").

#### Scenario: Successful writes (table-driven) [PG]

| Write | Audit rows added |
|---|---|
| edit of a docente with at least one changed field | 1 (`usuario.actualizado`) |
| deactivate a docente | 1 (`usuario.desactivado`) |
| reactivate a docente | 1 (`usuario.reactivado`) |
| create a docente at `/users/new` | 1 (`usuario.creado`) |
| create a coordinacion, as administrador, at `/users/new` | 1 (`usuario.creado`) |
| create a secretaria, as coordinacion, at `/users/new` | 1 (`usuario.creado`) |

- GIVEN a valid request by a caller allowed to do it
- WHEN the write succeeds
- THEN exactly the audit rows in the row exist for it, with the session user as
  actor

#### Scenario: Writes that must leave no row (table-driven) [PG]

| Case |
|---|
| validation failure |
| duplicate email, by lookup or by the unique constraint |
| deactivation refused because of active grupos |
| edit with no changed field |
| edit of an inactive docente |
| deactivate an already inactive docente, reactivate an already active one |
| not found (other role, malformed id, closed intent) |
| unauthorized role |
| the write cannot start because catalog writes are busy |
| the data write fails |
| the audit insert fails |
| account creation refused by a check of `/users/new` (role, career, facultad, email, login collision) |

- GIVEN the case from the row
- WHEN the action runs
- THEN no audit row exists for it and the data is unchanged (for the creation, no
  account exists)

#### Scenario: Actor from the session

- GIVEN a request whose body claims another actor
- WHEN a docente write or an account creation succeeds
- THEN the audit row's actor is the session user

#### Scenario: Audit failure rolls back the change [PG]

- GIVEN a valid docente edit, and separately a valid account creation, whose audit
  insert is made to fail
- WHEN the transaction runs
- THEN the docente is unchanged, respectively no account exists, and no audit row
  from that transaction remains

### Requirement: DM-AUD-3 Docente maintenance and staff creation payloads carry field names only (D4, D5; RNF-02, RNF-05)

The payload of every event of DM-AUD-1 written by a manual write MUST be
structured data that carries the discriminator `origen` with value `manual` and
the role of the account (`docente` for the edit and the toggles; the created role
for `usuario.creado`). A manual payload MUST NOT carry a file digest. For
`usuario.actualizado` it MUST list exactly the names of the fields that changed,
from `nombreCompleto`, `correo` and `telefono`, and MUST NOT contain the old or
the new value of any field. For `usuario.desactivado` and `usuario.reactivado` it
MUST contain no value; it MAY name the field `activo`. For `usuario.creado`
written by the staff form it MUST list field names only, from the closed list of
auditable user fields (including `facultadId` for a created `secretaria`, SR-16),
and no value. No payload MAY contain a name, an email, a phone, a `Login`, a
`Cif`, a password, a temporary password or a hash. Only the closed list of
auditable field names is allowed; a field not on the list can never be reported
as changed.

#### Scenario: Update lists names, not values

- GIVEN a docente whose phone and email are edited and nothing else
- WHEN its `usuario.actualizado` payload is read
- THEN `campos` is exactly `telefono` and `correo` (in any order), `origen` is
  `manual`, the role is `docente`, and there is no digest
- AND neither the old nor the new email or phone appears anywhere in it

#### Scenario: Clearing a phone is a change of `telefono`

- GIVEN a docente with a phone, edited with an empty phone and nothing else
- WHEN the audit payload is read
- THEN `campos` is exactly `telefono` and no value appears

#### Scenario: Toggle payloads carry no value

- GIVEN a deactivation and a reactivation of a docente
- WHEN each payload is serialized and searched
- THEN `origen` is `manual`, and no name, email, phone or login appears

#### Scenario: Created account payload is names only [PG]

- GIVEN a `secretaria` created at `/users/new` by a `coordinacion` with a chosen
  password
- WHEN its `usuario.creado` payload is serialized and searched
- THEN it names fields (including `facultadId`) and the role `secretaria`, has
  `origen` `manual` and no digest, and contains none of the name, email, phone,
  login, password or hash

#### Scenario: Payload-leak check [PG]

- GIVEN every docente event and every staff creation event written in one test run
  with sentinel names, emails, phones and passwords
- WHEN every payload is serialized and searched for the sentinels, for `HashClave`
  and for a bcrypt pattern
- THEN none is found

#### Scenario: Import payload keeps its shape

- GIVEN an import that updates a docente's name
- WHEN its `usuario.actualizado` payload is read
- THEN `origen` is `importacion` and the file digest is present, as before

### Requirement: NP-AUD-1 Closed set of normative parameter events (RNF-06 a, RNF-14; CU-13, Table D19)

The set of audit actions MUST gain exactly one: `parametro.actualizado`, appended at
the end of the set. The set of audit entity types MUST gain exactly one: `Parametro`.
An event with this action MUST use entity type `Parametro` with no entity id, and
MUST carry the parameter key in its payload (NP-AUD-3). The action MUST be used for
every key of the registry (the six scalars, the calendar, the causes and the
type-to-cause map). Events MUST continue to be constructible only through the
central builders. Existing events and payloads MUST be unchanged, and no schema
change of the audit log is required (the log has no check on action or entity type).

#### Scenario: Action and entity type

- GIVEN a successful save of `umbral_reincidencia`
- WHEN its audit row is read
- THEN the action is `parametro.actualizado`, the entity type is `Parametro` and the entity id is empty

#### Scenario: The set gains exactly one action and one entity type

- GIVEN the closed lists of audit actions and entity types before this change
- WHEN they are compared with the lists after it
- THEN the difference is exactly `parametro.actualizado` in actions and `Parametro` in entity types, and the new action is last in its list

#### Scenario: One action for every family (table-driven)

| Key written | Action |
|---|---|
| `plazo_remision_dias`, `alerta_dias`, `presentacion_tardia_dias`, `ventana_presentacion_dias`, `umbral_reincidencia`, `tamano_maximo_mib` | `parametro.actualizado` |
| `calendario` | `parametro.actualizado` |
| `causas` | `parametro.actualizado` |
| `tipo_documento_causa` | `parametro.actualizado` |

- GIVEN a save of the key in the row
- WHEN its audit row is read
- THEN the action is as shown and the key is in the payload

#### Scenario: Existing events unchanged

- GIVEN a docente edit, a request submit or a manual document data save
- WHEN their audit rows are read
- THEN they are identical in shape to those written before this change

### Requirement: NP-AUD-2 One audit row per changed key, same transaction (RNF-06 a, RNF-14; CU-13)

Every successful change of a parameter key MUST write exactly one audit row, inside
the same transaction as the parameter row (per "Audit record is written in the same
transaction as its change"). A save that changes several keys MUST write one row per
changed key. A second save of the same key on the same day replaces that day's
parameter row but MUST write its own audit row. A refused, invalid, unauthorized,
no-change, busy or failed write MUST write no audit row and leave no data
change. The actor MUST be the authenticated session user, never a value from the
request. Opening `/parameters` and every loader read MUST write no audit row.

#### Scenario: Successful writes (table-driven) [PG]

| Write | Audit rows added |
|---|---|
| one scalar changed | 1 |
| two scalars changed in one save | 2 |
| a calendar save that adds two dates and removes one | 1 (the key `calendario`) |
| a causes save that deactivates one cause and reorders another | 1 (the key `causas`) |
| a map save that changes three cells | 1 (the key `tipo_documento_causa`) |
| same key saved twice the same day | 2 (one per save) |

- GIVEN a valid save by a `secretaria`
- WHEN it commits
- THEN exactly the audit rows in the row exist, with the session user as actor

#### Scenario: Writes that must leave no row (table-driven) [PG]

| Case |
|---|
| validation failure (out of range, not an integer, invalid date, invalid causes or map) |
| value equal to the value in force |
| unauthorized role, anonymous, flagged for password change |
| the write cannot start because catalog writes are busy |
| the parameter write fails |
| the audit insert fails |

- GIVEN the case from the row
- WHEN the action runs
- THEN no audit row and no parameter row exists for it, and the data is unchanged

#### Scenario: Actor from the session

- GIVEN a request whose body claims another actor
- WHEN a parameter save succeeds
- THEN the audit row's actor is the session user

#### Scenario: Audit failure rolls back the change [PG]

- GIVEN a valid save whose audit insert is made to fail
- WHEN the transaction runs
- THEN no parameter row and no audit row from that transaction remains

#### Scenario: Reads write nothing

- GIVEN a `secretaria` opening `/parameters` and a consumer calling the loader
- WHEN the audit log is read
- THEN it gains no row

### Requirement: NP-AUD-3 Parameter payloads carry the key and its before and after, and nothing personal (RNF-06 a, RNF-02, D4; CU-13, Table D19)

The payload of `parametro.actualizado` MUST be structured data with exactly the
fields `clave` (the key), `antes` (the value in force before the save, the default
when no row was in force) and `despues` (the value saved). For a scalar, `antes`
and `despues` are the integers. For `causas`, they are the list of codes with active
flag and position. For `tipo_documento_causa`, they are the table of types to causes. For
`calendario`, they are the list of ISO dates only: the free-text descriptions MUST NOT
appear in the payload. No payload MAY contain a name, an email, a `Cif`, a phone, a
password, a hash, the actor's data or any free text. The payload MUST NOT be read by
any write path.

#### Scenario: Scalar payload

- GIVEN `alerta_dias` changed from 1 to 2
- WHEN the audit payload is read
- THEN it is `{clave: "alerta_dias", antes: 1, despues: 2}` and nothing else

#### Scenario: First change reads the default as before

- GIVEN no row in force for `umbral_reincidencia`
- WHEN it is saved as 2
- THEN `antes` is 3 (the default) and `despues` is 2

#### Scenario: Same-day second save shows the first as before [PG]

- GIVEN `umbral_reincidencia` saved as 2 and then as 4 the same day
- WHEN the two audit payloads are read
- THEN the first has `antes` 3 and `despues` 2, and the second has `antes` 2 and `despues` 4

#### Scenario: Calendar payload carries dates only

- GIVEN a calendar save that adds 2026-12-25 with the description "SENTINEL-DESC"
- WHEN the payload is serialized and searched
- THEN `despues` lists the ISO dates, `SENTINEL-DESC` is not found, and no personal field exists

#### Scenario: Structured shape for causes and map

- GIVEN a causes save and a map save
- WHEN their payloads are read
- THEN `causas` carries codes with flag and position, and the map carries types to cause codes, in the same `clave`, `antes`, `despues` shape

#### Scenario: Payload-leak check [PG]

- GIVEN every parameter event written in one test run, including sentinel descriptions and an actor with a sentinel name and email
- WHEN every payload is serialized and searched for the sentinels, for `HashClave` and for a bcrypt pattern
- THEN none is found

## Assumptions and open questions

- Assumption (user decision, binding): the append-only audit log for WRITE events
  is in scope of F2; read-access auditing (the "access" half of RNF-02) is
  deferred to a later change.
- Assumption: which application-role privileges are revoked, and whether
  immutability is enforced by triggers, privileges or both, is a design decision;
  the requirement is that the database itself rejects `UPDATE` and `DELETE`.
- Assumption: the application role is also the owner of the log, because the
  same role runs the migrations. Owner-level DDL therefore remains possible
  (for example disabling a trigger, or dropping or detaching a partition), as
  does any superuser action. Immutability is guaranteed against the application's
  data statements (`UPDATE`, `DELETE`, `TRUNCATE`), not against owner-level DDL.
- Assumption: the log's physical organisation MUST permit time-bounded removal
  of old records without row-level DML, so a lawful retention purge never
  requires weakening the immutability guarantee.
- Documented residual: dropping or detaching a time-bounded portion of the log
  (a partition) by the owning role is explicitly NOT rejected by the
  immutability guarantee. This is the intended retention path and also a way to
  erase history; closing it needs a separate, less-privileged application role,
  which is out of scope. The retention period is still unknown, and no purge is
  implemented in F2.
- Assumption: retention, archival and read UI for the audit log are out of scope.
- Assumption: "personal data minimised" allows identifiers and changed-field
  names; the exact allow-list is fixed at design.
