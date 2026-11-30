# Delta for Audit Log

Change `register-audit`. Requirement covered: RNF-06 (a) (every operation on
accounts is recorded with author, date and time, exactly one entry per
modification). Today `/users/new` writes `usuario.creado` (`docente-maintenance`
D5) and `/register` writes nothing, so every self-registered student account
exists without its creation entry. This delta gives the self-registration row the
actor and the origin it needs. [PG] marks a scenario that MUST run on a real
PostgreSQL, as in `docente-maintenance`.

## Notes for archive

- Only "Audit record content" is edited. The event set does not change: no action
  and no entity type is added, `usuario.creado` and `Usuario` already exist, and
  no schema change of the audit log is required (the log has no check on action,
  entity type or payload; the only trigger enforces append-only).
- DM-AUD-1, DM-AUD-2 and DM-AUD-3 are not edited. They describe the writes of
  `/users/new` and of the docente maintenance, whose origin stays `manual`
  (import: `importacion`). The row of `/register` is specified in
  `auth-entry-access` (AEA-5 to AEA-7); this requirement only admits its actor and
  its origin.
- Accepted gap (decision Q3, 2026-11-29): there is NO backfill. Students
  registered before this change keep no `usuario.creado` row, and this change
  writes none for them. The gap of RNF-06 (a) for those accounts is documented and
  accepted; the log stays append-only, so no row can be added to the past by a
  rewrite.

## MODIFIED Requirements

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
(Previously: the actor was always the authenticated user; no system actor existed.
Then the only exception was the retention system actor, and `usuario.creado` could
carry only the origins `manual` and `importacion`, so a self-registered account had
no creation record and no actor to attribute it to.)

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
