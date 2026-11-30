# Delta for Auth Entry Access

Change `register-audit`. Requirements covered: RNF-06 (a); RNF-05 for field names
only (no credential value ever reaches the row); RNF-01 (c) as in the rest of the
capability. `registerAction` (`/register`) creates the student account but wrote
no audit entry, while `/users/new` does (`staff-account-creation` SAC-AUD-1). This
delta makes every successful self-registration write exactly one `usuario.creado`
row atomically, and defines what the visitor sees when the write fails. [PG] marks
a scenario that MUST run on a real PostgreSQL, as in `docente-maintenance`; the
registration switch `REGISTRATION_OPEN` MUST be set to open for it.

## Notes for archive

- AEA-1 to AEA-4, FE-20 to FE-25 and FE-32 are not edited. Role `estudiante`, the
  Login derived from the normalized email, the cleaned CIF, the case-insensitive
  duplicate check (FE-22), the "no account without an identifier" rule (FE-25), the
  8-hour session and the redirect to `/` keep their current behavior. No refusal
  changes its message: every refusal that existed still shows it and now also
  provably writes no row. The one new message is the generic error of AEA-6.
- The ids AEA-5 to AEA-7 continue the numbering of this capability (AEA-1 to
  AEA-4); FE-nn ids belong to `flow-experience` and are not reused.
- The audit-log side (actor and origin of the row) is in the `audit-log` delta of
  this change, "Audit record content".
- Accepted gap (decision Q3, 2026-11-29): no backfill. Students registered before
  this change keep no `usuario.creado` row; nothing in this capability writes one
  for them.

## ADDED Requirements

### Requirement: AEA-5 A successful self-registration writes exactly one `usuario.creado`, in the same transaction (RNF-06 a)

A successful registration at `/register` MUST write exactly one `usuario.creado`
audit row, inside the same database transaction as the insert of the account, so
that both commit together or neither does. The row MUST have entity type
`Usuario`, the new account's id as entity id, the new account itself as actor
(derived on the server from the inserted row, never from the request; `audit-log`
"Audit record content") and the origin `registro`. If the audit insert fails, no
account MUST exist, no audit row MUST remain, no session MUST be issued and the
visitor MUST NOT be redirected as if registered. A registration that is refused
for any reason MUST write no row and create no account. Nothing else about the
registration changes: role `estudiante`, the Login derivation, the email
normalization and the case-insensitive duplicate check, the cleaned CIF, the
password hashing, the session issued on success and the redirect to `/`.
(Previously: `registerAction` created the account and wrote no audit row.)

#### Scenario: One signup, one row [PG]

- GIVEN an open registration and valid data of a new student
- WHEN the student submits `/register`
- THEN exactly one account exists for that email and exactly one `usuario.creado`
  row exists, with entity type `Usuario`, the account's id as entity id and as
  actor, and the origin `registro`
- AND the student is signed in and redirected to `/` as before

#### Scenario: The row is written in the registration's own transaction [PG]

- GIVEN a valid registration
- WHEN the transaction commits, and separately when it rolls back for any reason
- THEN on commit the account and its row both exist, and on rollback neither the
  account nor any audit row from that transaction exists

#### Scenario: Audit failure creates no account [PG]

- GIVEN a valid registration whose audit insert is made to fail
- WHEN the action runs
- THEN no account with that email exists and no audit row remains
- AND no session cookie is set and there is no redirect
- AND the form shows the generic registration error of AEA-6, not the duplicate
  one

#### Scenario: Refusals write no row (table-driven) [PG]

| Refusal |
|---|
| registration closed (`REGISTRATION_OPEN` off) |
| the password and its confirmation differ |
| invalid data |
| career that does not exist |
| email too long to derive a Login |
| email already held by another account, in any case (checked before anything is written) |
| derived Login already in use |

- GIVEN the refusal from the row
- WHEN the registration is submitted
- THEN the outcome (message, no session, no redirect) is the one defined before
  this change, no account is created and no audit row exists

#### Scenario: A closed registration touches nothing

- GIVEN the registration switch is closed and a valid form is posted
- WHEN `registerAction` runs
- THEN the closed message is returned before the form or the database is read, and
  no account and no audit row exist

#### Scenario: The rest of the registration is unchanged [PG]

- GIVEN a valid registration that also posts `rol=administrador` and `login=other`
- WHEN it succeeds
- THEN the account has role `estudiante` and the Login derived from the email, the
  session lasts 8 hours and the one audit row of AEA-5 exists

#### Scenario: Students registered before this change are not backfilled

- GIVEN a student account created at `/register` before this change
- WHEN the change is applied and the audit log is read
- THEN no `usuario.creado` row exists for that account and none is written for it
  (accepted gap of RNF-06 (a), decision Q3)

### Requirement: AEA-6 Registration failures: only a unique violation says "duplicate" (RNF-06 a, RNF-01)

When the account insert fails because of a unique violation (the email, the Login
or the CIF already exists, including a concurrent registration that wins the race),
the form MUST show the existing duplicate message, create no account and write no
row. Any other failure of the registration transaction, including a failed audit
insert, MUST NOT be presented as a duplicate: it MUST create no account, write no
row, issue no session and show a new generic registration error, which MUST NOT
say that the account or the email already exists, nor name the cause, and which
MUST exist in `es` and `en`. A failure that is not a unique violation MUST be
logged on the server without any value of the form and without any credential. A
failure to resolve the role `estudiante` is a configuration fault, not a user
error: it MUST NOT be shown as a duplicate or as the generic message, and it MUST
surface as an unexpected server error. The page and the other outcomes of the form
keep their messages.
(Previously: every failure of the account insert was shown as the duplicate
message.)

#### Scenario: Which failure shows which message (table-driven) [PG]

| Failure | Message | Account | Audit row |
|---|---|---|---|
| unique violation of the email, the Login or the CIF | duplicate | none | none |
| the audit insert fails | generic | none | none |
| any other database error inside the transaction | generic | none | none |

- GIVEN a valid registration that ends with the failure from the row
- WHEN the action runs
- THEN the message is the one shown, no session cookie is set and no redirect
  happens, and the account and audit rows are as shown

#### Scenario: Concurrent registrations of one email [PG]

- GIVEN two registrations of the same new email at the same time
- WHEN both run
- THEN exactly one account and one `usuario.creado` row exist, and the other
  request gets the duplicate message

#### Scenario: The generic message does not say duplicate

- GIVEN the generic registration error in `es` and in `en`
- WHEN it is read
- THEN it does not say that the account, the email or the CIF already exists and
  does not name a cause
- AND `es.json` and `en.json` contain the same key for it

#### Scenario: Non-unique failures are logged without values

- GIVEN a registration that fails with a failure that is not a unique violation
- WHEN the action handles it
- THEN the failure is logged on the server and the log holds no form value, no
  password and no hash

#### Scenario: An unknown role is not shown as a duplicate

- GIVEN the role `estudiante` cannot be resolved when the registration runs
- WHEN the action runs
- THEN no account and no audit row exist
- AND the visitor does not see the duplicate message or the generic message: the
  failure surfaces as an unexpected server error

#### Scenario: The staff form keeps its own mapping

- GIVEN a failure of the creation at `/users/new`
- WHEN it is handled
- THEN its form error is the one defined by `staff-account-creation`, unchanged by
  this requirement

### Requirement: AEA-7 The registration row carries field names only (RNF-06 a, RNF-05, RNF-02)

The payload of the `usuario.creado` row of a self-registration MUST be structured
data that lists field names only, from the closed list of auditable user fields
(`audit-log` DM-AUD-3), and carries the role of the account (`estudiante`) and the
origin `registro`. It MUST NOT carry a file digest. It MUST NOT contain the value
of any field: no name, email, phone, `Login`, `Cif`, career value, password,
temporary password or password hash, in any field or nested value. The row MUST be
distinguishable from the one of the staff form by its origin alone.

#### Scenario: Payload shape [PG]

- GIVEN a successful registration
- WHEN the `usuario.creado` payload is read
- THEN it lists field names from the closed list, has the role `estudiante` and
  `origen` `registro`, and has no digest

#### Scenario: The row holds no value [PG]

- GIVEN a registration with sentinel name, email, phone, CIF and password
- WHEN the payload is serialized and searched
- THEN none of the sentinels, the derived `Login`, the password hash or a bcrypt
  pattern is found

#### Scenario: Origin tells the paths apart [PG]

- GIVEN one account created at `/register` and one created at `/users/new`
- WHEN their `usuario.creado` rows are read
- THEN the first has `origen` `registro` and the student as actor, and the second
  has `origen` `manual` and the creating staff user as actor
