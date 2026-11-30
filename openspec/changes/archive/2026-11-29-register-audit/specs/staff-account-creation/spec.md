# Delta for Staff Account Creation

Change `register-audit`. Requirement covered: RNF-06 (a). The staff form's audit
row (SAC-AUD-1) is unchanged. What goes is the pin of the opposite: today the
capability states that student self-registration "is unchanged and writes no row"
(a scenario, a sentence of SAC-AUD-1, an assumption and a decision), a gap that
`docente-maintenance` D5 recorded on purpose and that `register-audit` closes. The
self-registration row is specified in `auth-entry-access` (AEA-5 to AEA-7) and
`audit-log` ("Audit record content"), not here: `/register` is not this form.

## Notes for archive

- Purpose, check (a), check (b), the career rule, the visibility and selector
  requirements, the single source of truth, SR-16, FE-27 and FE-28 are not edited.
  Every behavior of the form in SAC-AUD-1 below is unchanged.
- In "Assumptions and open questions", replace the line "Assumption:
  self-registration (creates `estudiante`) is unchanged and out of this
  capability." with "Assumption: self-registration (creates `estudiante`) is out of
  this capability; its audit row is specified in `auth-entry-access` (AEA-5 to
  AEA-7) (`register-audit`)."
- In the same section, in the line "Decision (`docente-maintenance` D5): ...",
  delete the last sentence "The student self-registration (`/register`) is not
  audited by this change; that gap of RNF-06 (a) is recorded and out of scope." and
  append "(Superseded for `/register` by `register-audit`: the self-registration is
  now audited; students registered before that change are not backfilled, an
  accepted gap, decision Q3.)"

## MODIFIED Requirements

### Requirement: SAC-AUD-1 Account creation from the form is audited (D5; RF-12 a, RNF-06 a)

A successful creation at `/users/new`, for every role the form can create
(`coordinacion`, `secretaria` and `docente`), MUST write exactly one
`usuario.creado` audit row, inside the same database transaction as the insert of
the account, with the creating user as actor, entity type `Usuario`, the new
account's id as entity id, and a payload of field names only with `origen`
`manual` (`audit-log` DM-AUD-1 to DM-AUD-3). If the audit insert fails, no account
MUST exist and the form MUST answer with an ordinary form error and no redirect.
A refused creation MUST write no row. Nothing else about the form changes: check
(a) before parsing, check (b), the input schema and its messages, the Login
derivation, the email uniqueness check, the career check, the facultad rule, the
password hashing, `DebeCambiarClave`, the redirect to `/users` on success, and every
outcome listed in the Purpose table. Student self-registration is not created by
this form; its own audit row is specified in `auth-entry-access` (AEA-5).
(Previously: "Student self-registration is not changed and writes no row." That
sentence and the scenario "Student self-registration is unchanged" are removed
because `register-audit` makes `/register` write one `usuario.creado` row, with the
origin `registro`; the form's own behavior and rows are unchanged.)

#### Scenario: One row per created role (table-driven) [PG]

| Creator | Role created | Audit rows added |
|---|---|---|
| `administrador` | `coordinacion` | 1 (`usuario.creado`) |
| `coordinacion` | `secretaria` | 1 (`usuario.creado`, lists `facultadId`) |
| `secretaria` | `docente` | 1 (`usuario.creado`) |

- GIVEN a creator and valid data for the role from the row
- WHEN the form is submitted
- THEN the account exists, the user is redirected to `/users`, and exactly the
  audit rows in the row exist, with the creator as actor and the new account's id
  as entity id

#### Scenario: Audit insert failure creates no account [PG]

- GIVEN a valid creation whose audit insert is made to fail
- WHEN the action runs
- THEN no account with that email exists, no audit row exists, and the form shows
  an ordinary error without redirecting

#### Scenario: Refusals write no row (table-driven) [PG]

| Refusal |
|---|
| check (a): a caller who may not create |
| check (b): a role outside the caller's assignable set |
| invalid data (including role `estudiante`) |
| email already held by another account, in any case |
| derived Login already in use |
| `coordinacion` account without a valid career |
| `coordinacion` caller without a career creating a `secretaria` |

- GIVEN the refusal from the row
- WHEN the form is submitted
- THEN the outcome (redirect to the denied screen or ordinary form error) is the
  one defined before this change, no account is created and no audit row exists

#### Scenario: Concurrent creations of one email [PG]

- GIVEN two creations of the same new email at the same time
- WHEN both run
- THEN exactly one account and one `usuario.creado` row exist, and the other
  request gets the ordinary duplicate form error

#### Scenario: The row holds no value

- GIVEN a created account with a name, email, phone and password
- WHEN its audit payload is serialized
- THEN it holds none of them, nor the derived `Login` nor a hash

## REMOVED Requirements

None. The scenario "Student self-registration is unchanged" of SAC-AUD-1 is removed
by the modification above, and the assumption and decision lines are replaced as
instructed in the notes for archive. (Reason: `/register` is now audited by
`register-audit`, so "no `usuario.creado` row is written and the registration
behaves as before" is no longer true. Migration: none; no data or schema is
affected, and rows already written stay valid.)
