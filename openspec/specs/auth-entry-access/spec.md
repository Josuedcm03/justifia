# Auth Entry Access Specification (new capability)

## Purpose

Pins the access behavior of the three auth-adjacent pages (`/login`, `/register`,
`/profile`), the safe `next` redirect rule and the current `registerAction`
behavior, so that a later change cannot regress them silently. Since
`flow-experience` it also covers sign-in with the CIF or the institutional email
(FE-21 to FE-23), the profile (FE-20, FE-24), the guarantee that no account is
left without a way to sign in (FE-25) and the 30-day session (FE-32).

Traceability: RNF-01 (c) in every requirement (100% of protected routes and
actions deny an unauthorized role, by URL and by direct request).

Vocabulary: the five roles are `rolesUsuario`. *Flagged* means
`debeCambiarClave` is true. Tests run the REAL `src/lib/auth/dal.ts` with only
the session source mocked.

## Requirements

### Requirement: AEA-1 Signed-in users are redirected away from `/login` and `/register` (RNF-01 c)

`/login` and `/register` MUST redirect any signed-in user to `/`, for each of
the five roles and for a flagged user. An anonymous visitor MUST get the page.
`/register` MUST NOT call `listCarreras` for a signed-in user.

#### Scenario: Signed-in identity (table-driven over five roles + flagged)

- GIVEN a session for the identity
- WHEN `/login` or `/register` is requested
- THEN the response is a redirect to `/`
- AND on `/register` `listCarreras` was not called

#### Scenario: Anonymous visitor

- GIVEN no session
- WHEN `/login` or `/register` is requested
- THEN the form renders and no redirect happens (`/register` reads the careers)

### Requirement: AEA-2 `/profile` requires a normal session (RNF-01 c)

`/profile` MUST redirect anonymous to `/login` and flagged users to
`/change-password`. Each of the five roles MUST see only the data of
`session.login`. `/profile` has no `/denied` case (not role-restricted).

#### Scenario: Anonymous and flagged

- GIVEN no session, or a flagged session
- WHEN `/profile` is requested
- THEN the redirect is `/login`, or `/change-password` respectively, with no profile data read

#### Scenario: Own data per role (table-driven)

- GIVEN a session of each role with its own `login`
- WHEN `/profile` is requested
- THEN the profile is read by that `login` only

### Requirement: AEA-3 Safe `next` redirect (RNF-01 c)

One shared helper MUST decide the post-login target, used by both `login/page.tsx`
and `login/actions.ts`. It MUST accept a string starting with a single `/`
(not `//`, not `/\`) and return `/` for anything else, including empty and
non-string values. No path may resolve to another origin.

#### Scenario: Accepted values

- GIVEN `next` is `/` or `/requests?x=1`
- WHEN the helper runs
- THEN the value is returned unchanged

#### Scenario: Rejected values

- GIVEN `next` is `//evil.com`, `/\evil.com`, `https://evil.com`, `""`, or a non-string
- WHEN the helper runs
- THEN the result is `/`

#### Scenario: Same rule in page and action

- GIVEN `next=/\evil.com` or `next=//evil.com`
- WHEN the login page renders and when the login action succeeds
- THEN the form target and the action redirect are both `/`

### Requirement: AEA-4 `registerAction` characterization (RNF-01 c)

Spec id FE-26. CHARACTERIZATION of current behavior, not desired behavior: the later
`/register` closing change (roadmap point 0.6) MUST edit these pins on purpose.
Today `registerAction` MUST always create the user with role `estudiante`,
MUST NOT apply any guard, and MUST NOT verify the CIF. The registration form MUST
NOT ask for a "Usuario": the account's `Login` MUST be derived by the server from
the normalized email (see `staff-account-creation` FE-27), and a value posted as
`login` MUST be ignored. A derived `Login` that already exists MUST make the
registration fail with the existing duplicate error. The CIF MUST be stored
cleaned by the same rule the sign-in applies to a CIF identifier (FE-21, FE-22):
trimmed, with its spaces and hyphens removed and its case kept, so that the
stored value is the one the sign-in looks up for the same typed text. The
1-to-20 length limit MUST apply to the cleaned value, a CIF that is empty once
cleaned (only spaces or hyphens) MUST be refused, and no digit count or other
format MUST be required. A CIF that contains "@" MUST be refused, because the sign-in
takes any identifier with "@" as an email (FE-21) and could never match it.
(Previously: the form asked for a "Usuario" and stored it as `Login`, and the CIF
was stored as typed after the trim.)

#### Scenario: Role is always `estudiante`

- GIVEN a valid form that also posts `rol=administrador`
- WHEN `registerAction` runs
- THEN the created user has role `estudiante`

#### Scenario: No guard, no CIF verification

- GIVEN a valid form with an unverified CIF, with or without a signed-in caller
- WHEN `registerAction` runs
- THEN the account is created without a guard check or CIF lookup

#### Scenario: No Usuario asked, Login derived

- GIVEN a valid registration with the email "Ana.Perez@uni.edu" that also posts `login=other`
- WHEN `registerAction` runs
- THEN the registration form has no "Usuario" field, the account's `Login` is derived from "ana.perez@uni.edu", and the posted `login` is ignored

#### Scenario: Derived Login already taken

- GIVEN an existing account whose `Login` equals the one derived for the new email
- WHEN `registerAction` runs
- THEN no account is created and the duplicate error is returned

#### Scenario: The CIF is stored cleaned like the sign-in cleans it (table-driven)

| Typed CIF | Stored `Cif` | Result |
|---|---|---|
| `2201-0116` | `22010116` | registered; the sign-in with `2201-0116`, `2201 0116` or `22010116` finds it |
| `  2201 0116  ` | `22010116` | registered |
| ` Ab-12 ` | `Ab12` | registered, case kept |
| `1111-1111-1111-1111-1111` (24 typed, 20 cleaned) | `11111111111111111111` | registered, the limit applies to the cleaned value |
| `---` or ` - - ` | none | refused, nothing created |
| `1111-1111-1111-1111-1111 1` (21 cleaned) | none | refused, nothing created |
| `2201@0116` | none | refused, nothing created; the sign-in would take it as an email |

- GIVEN a valid registration with the typed CIF in the row
- WHEN `registerAction` runs
- THEN the outcome is as shown and no CIF lookup is made

### Requirement: FE-20 `/profile` links to Change password (UX-20; RNF-01 b)

`/profile` MUST offer a "Cambiar contraseña" (`en`: "Change password") link to
`/change-password` to every signed-in user of the five roles who can see the
profile. The user menu of the sidebar SHOULD offer the same entry. Following the
link MUST open the voluntary password change, not the denied screen. A flagged
user, who is redirected from `/profile` (AEA-2), is unaffected: the forced change
still applies. An anonymous visitor MUST see no link and MUST NOT reach
`/change-password`. The link texts MUST exist in `es` and `en`.

#### Scenario: Link per role (table-driven)

| Session | Link on `/profile` |
|---|---|
| `estudiante`, `docente`, `coordinacion`, `secretaria`, `administrador` | present, target `/change-password` |

- GIVEN a normal session of the role in the row
- WHEN `/profile` is requested
- THEN the "Cambiar contraseña" link is present and points to `/change-password`

#### Scenario: The link opens the voluntary change

- GIVEN a signed-in user who follows the link
- WHEN `/change-password` is requested
- THEN the change-password form is shown and the user is not sent to the denied screen

#### Scenario: Flagged and anonymous callers

- GIVEN a flagged session, and separately no session
- WHEN `/profile` is requested
- THEN the redirect is `/change-password`, respectively `/login`, with no profile data read and no link rendered

#### Scenario: User menu entry

- GIVEN a signed-in user of any role
- WHEN the user menu opens
- THEN it offers "Cambiar contraseña" pointing to `/change-password`

#### Scenario: Translation keys present

- GIVEN the link keys
- WHEN `es.json` and `en.json` are compared
- THEN both contain the same keys

### Requirement: FE-21 Sign in with the CIF or the institutional email (UX-21; RN-02, RNF-01)

The sign-in form MUST have one identifier field, labelled "CIF o correo
institucional" (`en`: "CIF or institutional email"), and the password. The label says both
identifiers, so the field MUST NOT carry a hint of its own. The form MUST NOT
show, name or ask for a "Usuario". The identifier MUST be classified by its
content: an identifier that contains `@` is an email, and MUST be trimmed and
matched, ignoring case, against `Usuario.Correo` of any role; any other
identifier is a CIF, and MUST be trimmed, MUST have its spaces and hyphens
removed, and MUST then be matched exactly against the stored `Usuario.Cif`,
which keeps its 20-character limit. No CIF format or digit count is assumed: a
student's CIF is digits only, but the staff CIF has another, unknown format and
is not stored today. The CIF is matched against accounts that have a CIF, which
today means students only. Students MAY use either identifier; every other role
MUST use its email. A value that is neither the email nor the CIF of an active
account MUST fail: the stored `Login` is not an identifier and no fallback
exists (FE-25), so an account with neither an email nor a CIF cannot sign in.
The identifier MUST be at most 160 characters. After a
successful match the session, the role code, the forced password change and the
safe `next` redirect (AEA-3) MUST behave exactly as before. All texts MUST exist
in `es` and `en`.

#### Scenario: Who can sign in with what (table-driven)

| Identifier typed | Account | Result |
|---|---|---|
| the student's CIF | active `estudiante` | signed in |
| the student's email | active `estudiante` | signed in |
| the email | active `docente`, `coordinacion`, `secretaria` or `administrador` | signed in |
| a CIF-shaped value | any staff account | fails |
| a former "Usuario" that is neither the account's email nor a student's CIF | any account | fails |
| any value | an active account with no email and no CIF (FE-25) | fails |
| the CIF or the email | inactive account | fails |

- GIVEN the account in the row and the correct password
- WHEN the identifier in the row is submitted
- THEN the outcome is as shown

#### Scenario: CIF matching is exact after cleaning, with no assumed format (table-driven)

| Stored `Cif` of an active student | Typed identifier | Result |
|---|---|---|
| `26001234` | `26001234` | signed in |
| `26001234` | `  26-00 1234 ` | signed in |
| `26001234` | `2600123` | fails |
| `2600123456` (10 digits) | `2600123456` | signed in |

- GIVEN the student in the row and the correct password
- WHEN the identifier in the row is submitted
- THEN the outcome is as shown, because the CIF is cleaned of spaces and hyphens and compared exactly, with no digit count assumed

#### Scenario: Student without an email signs in by CIF

- GIVEN an active student with a CIF and no email
- WHEN they submit the CIF and the correct password
- THEN they are signed in

#### Scenario: The form asks no Usuario

- GIVEN the sign-in page in `es` and in `en`
- WHEN it renders, including after a failed attempt
- THEN there is one identifier field labelled with the CIF and the email and it has no hint of its own, and the word "Usuario" does not appear in the form or its error

#### Scenario: Flag and redirect unchanged

- GIVEN a flagged account that signs in by email, and a normal account with `next=/requests`
- WHEN each signs in
- THEN the flagged one is sent to the forced password change and the other to `/requests`

#### Scenario: Oversized identifier

- GIVEN an identifier of 161 characters
- WHEN it is submitted
- THEN it fails with the generic message of FE-23 and no account is read

#### Scenario: Translation keys present

- GIVEN the sign-in label and message keys
- WHEN `es.json` and `en.json` are compared
- THEN both contain the same keys

### Requirement: FE-22 Email matching ignores case, and an ambiguous identifier fails closed (UX-21; RN-02, RNF-01)

An email identifier MUST be compared with `Usuario.Correo` ignoring case and
surrounding whitespace, so that " Ana.Perez@UNI.edu " matches a stored
"ana.perez@uni.edu" and the reverse. When the identifier matches more than one
account (for instance two legacy emails that differ only by case), the sign-in
MUST fail and MUST NOT pick one. A CIF identifier MUST be compared exactly after
trimming and removing spaces and hyphens, as in FE-21. Every account written
after this change MUST store its email
normalized, so that the stored value never differs from another only by case.
No creation path MUST create a second account whose normalized email equals
that of an existing account: the staff form and self-registration refuse it, and
the catalog import matches the existing account, as in
`imported-account-provisioning`.

#### Scenario: Case and whitespace (table-driven)

| Stored `Correo` | Typed identifier | Result |
|---|---|---|
| `ana.perez@uni.edu` | `Ana.Perez@UNI.edu` | signed in |
| `ana.perez@uni.edu` | `  ana.perez@uni.edu  ` | signed in |
| `Ana.Perez@Uni.edu` (legacy, mixed case) | `ana.perez@uni.edu` | signed in |
| `ana.perez@uni.edu` | `ana.perez@uni.edu.ni` | fails |

- GIVEN an active account with the stored email in the row and the correct password
- WHEN the identifier in the row is submitted
- THEN the outcome is as shown

#### Scenario: Two accounts collide ignoring case

- GIVEN two legacy accounts whose emails are "ana@uni.edu" and "Ana@uni.edu"
- WHEN either email is submitted with the correct password of one of them
- THEN the sign-in fails and no session is issued

#### Scenario: New accounts store the normalized email

- GIVEN a new account created with the email " Ana.Perez@UNI.edu "
- WHEN its stored email is read
- THEN it is "ana.perez@uni.edu"

#### Scenario: Creation refused on a case-only duplicate (table-driven)

| Creation path | Email | Existing email | Result |
|---|---|---|---|
| staff form | `ANA@uni.edu` | `ana@uni.edu` | refused, nothing created |
| self-registration | `Ana@Uni.edu` | `ana@uni.edu` | refused, nothing created |
| catalog import (docente) | ` ana@UNI.edu ` | `ana@uni.edu` | matches the existing account, no second account |

- GIVEN the existing account and the creation in the row
- WHEN it is processed
- THEN the outcome is as shown

### Requirement: FE-23 Sign-in failures are generic (UX-21; RNF-01 a, c)

Every failed sign-in MUST return the same message and the same response shape,
whatever the cause: an unknown identifier, a wrong password, an inactive account,
an ambiguous identifier (FE-22), a CIF used by a non-student, an empty, malformed
or oversized identifier, and a password that fails the length rule. The message
MUST NOT say which part was wrong, whether an account exists or is inactive, or
whether the identifier was taken as a CIF or an email, and MUST NOT use the word
"Usuario". An unknown or ambiguous identifier and an inactive account MUST pay one
password check against a constant hash, so that the time of the answer does not
tell them from a wrong password, and the hash of an inactive account MUST NOT be
checked. A failure MUST issue no session and set no cookie. The message MUST
exist in `es` and `en`.

#### Scenario: Same response for every cause (table-driven)

| Case | Response |
|---|---|
| email of no account | the generic message |
| email of an active account, wrong password | the generic message |
| CIF of an inactive student | the generic message |
| email shared by two legacy accounts | the generic message |
| staff account typed with a CIF-shaped value | the generic message |
| empty identifier, 161-character identifier, 3-character password | the generic message |

- GIVEN the case in the row
- WHEN it is submitted
- THEN the response is the same message, with no session cookie, and nothing in it tells the cases apart

#### Scenario: An unknown identifier and an inactive account cost one password check

- GIVEN an identifier of no account, or of an inactive account, and a typed password
- WHEN it is submitted
- THEN the typed password is checked exactly once, against the constant hash and never against the hash of the inactive account
- AND the answer is the generic message, with no session, whatever the check says

#### Scenario: Message wording

- GIVEN the generic message in `es` and in `en`
- WHEN it is read
- THEN it does not contain "Usuario", "user", "no existe" or "inactive", and does not name the identifier or the password as the faulty part

### Requirement: FE-24 `/profile` shows no "Usuario" (UX-21; RN-02, RNF-01)

`/profile` MUST NOT show a "Usuario" row. It MUST keep showing the data of the
signed-in account that identifies it: the institutional email when the account
has one and, for a student, the CIF, besides the role, the other fields it showed
and the member-since date. The profile is still read for the signed-in account
only (AEA-2). Texts MUST exist in `es` and `en`.

#### Scenario: No Usuario row (table-driven over roles)

| Session | Rows |
|---|---|
| `estudiante` | email, CIF, role, phone when present, career, member since; no "Usuario" |
| `docente`, `coordinacion`, `secretaria`, `administrador` | email, role, phone when present, member since; no "Usuario" |

- GIVEN a normal session of the role in the row
- WHEN `/profile` is requested
- THEN the rows are as shown

#### Scenario: Still the own data only

- GIVEN a session of each role
- WHEN `/profile` is requested
- THEN only that account's data is read and shown

### Requirement: FE-25 No account is left without a way to sign in, and no fallback ships (UX-21; RN-02, RNF-01)

Because the identifier is the CIF or the email, an account that has neither
cannot sign in after this change, and no fallback ships: the stored `Login` is
never an identifier (owner decision 2026-11-20, task 9.1, which supersedes the
transitional `Login` fallback of the earlier resolution). Before the slice that
introduces the identifier reaches `main`: (1) read-only counts MUST be taken of
the active accounts, other than the system account and accounts cancelled by
retention, that have no `Correo` and no way to sign in by CIF (every role but
`estudiante`, and a student without a `Cif`), of the groups of accounts whose
emails collide ignoring case, and of the stored CIFs that contain a character
other than a digit; (2) the counts, and the ids of any affected account with no
names or emails, MUST be recorded in the merge gate of the change; (3) while a
count is not zero the slice MUST NOT be released unless the owner has decided
each listed account (it gains an identifier, or the owner accepts that it cannot
sign in). The counts taken on 2026-11-20 were zero in all three, so nothing is
left to decide and no fallback is needed. The counts MUST write nothing. The
system account and the accounts cancelled by retention are excluded because they
cannot sign in before or after the change. No account creation path MUST produce
an account with neither identifier.

#### Scenario: A locked-out account is counted before release

- GIVEN an active staff account with no `Correo` and no `Cif`, and an active student with a CIF and no email
- WHEN the read-only count runs
- THEN only the staff account is counted and listed by id
- AND the slice is not released while it is listed, until it gains an email or the owner decides it

#### Scenario: Count of zero

- GIVEN no active account without both identifiers, no email collision and no CIF with a non-digit character
- WHEN the counts run
- THEN the result is zero in all three and the slice may be released

#### Scenario: Excluded accounts

- GIVEN the system account and a student cancelled by retention (inactive, with no email and no CIF)
- WHEN the count runs
- THEN neither is counted, and neither can sign in before or after the change

#### Scenario: An account with neither identifier cannot sign in

- GIVEN an active account with neither identifier, left as it is, and the change released
- WHEN its stored `Login`, or any other value, is submitted with its former password
- THEN the sign-in fails with the generic message of FE-23 and no session is issued
- AND no other path signs it in, because no `Login` fallback exists

#### Scenario: The stored Login is never an identifier (table-driven)

| Typed identifier | Account | Result |
|---|---|---|
| a stored `Login` that is not the account's email | active account with no email and no CIF | fails |
| a stored `Login` that is not the account's email | active staff account that has an email | fails |
| a stored `Login` that is not the account's email | active student that has a CIF and no email | fails |
| any value | inactive account with no email | fails |

- GIVEN the account in the row and the correct password
- WHEN the identifier in the row is submitted
- THEN the outcome is as shown, with the generic message of FE-23

#### Scenario: Case collisions are counted

- GIVEN two accounts whose emails differ only by case
- WHEN the count runs
- THEN one collision group is reported, with the account ids

#### Scenario: CIFs with a non-digit character are counted

- GIVEN an active student whose stored `Cif` contains a space, a hyphen or a letter
- WHEN the count runs
- THEN the account is reported by id, because the cleaned identifier typed at sign-in could never match it

#### Scenario: The count writes nothing

- GIVEN the count run
- WHEN accounts and the audit log are compared before and after
- THEN nothing changed

#### Scenario: No creation path yields an account without an identifier (table-driven)

| Creation path | Without email | Without CIF |
|---|---|---|
| staff form | refused, email required | not applicable (staff have no CIF) |
| self-registration | refused, email required | refused, CIF required |
| catalog import (docente) | row error, the email is the key | not applicable |

- GIVEN a creation with the data in the row
- WHEN it is processed
- THEN the outcome is as shown and no account is created

### Requirement: FE-32 The session can be kept signed in for 30 days (UX-22; RNF-01)

The sign-in form MUST offer a checkbox labelled "Mantener la sesión iniciada"
(`en`: "Keep me signed in"), unchecked by default. When it is checked at a
successful sign-in, the session token and the session cookie MUST last 30 days;
when it is not, they MUST last 8 hours, as today. The choice MUST travel with the
session itself, so that every re-issue of the session (the forced and the
voluntary password change) keeps the duration the user chose. Signing out MUST
clear the session cookie whether or not the box was checked. A failed sign-in
MUST issue no session and set no cookie, whatever the box says. A session
created by self-registration keeps the 8-hour duration. The checkbox MUST NOT
change what any role can reach, the forced password change, the safe `next`
redirect or the generic failure of FE-23: the access matrix is unchanged. A
token issued before this change, which carries no such choice, MUST stay valid
and read as unchecked. Its texts MUST exist in `es` and `en`.

#### Scenario: Checked lasts 30 days

- GIVEN valid credentials and the box checked
- WHEN the sign-in succeeds
- THEN the token expires 30 days after it was issued and the cookie `maxAge` is 30 days

#### Scenario: Unchecked lasts 8 hours

- GIVEN valid credentials and the box unchecked or absent
- WHEN the sign-in succeeds
- THEN the token expires 8 hours after it was issued and the cookie `maxAge` is 8 hours

#### Scenario: Sign-out clears it

- GIVEN a session started with the box checked
- WHEN the user signs out
- THEN the session cookie is cleared and `/login` is shown on the next request, as for an 8-hour session

#### Scenario: The forced password change still applies

- GIVEN an account flagged for a password change that signs in with the box checked
- WHEN the sign-in succeeds
- THEN the user is sent to the forced password change and reaches nothing else until it is done
- AND after the change the re-issued session keeps the 30-day duration and no longer carries the flag

#### Scenario: Access matrix unchanged

- GIVEN the access matrix of the five roles
- WHEN the entry points are exercised with a session issued with the box checked and one issued without it
- THEN every outcome is identical and no row is added to or changed in the matrix

#### Scenario: Old tokens and failed attempts

- GIVEN a token issued before this change, and a failed sign-in with the box checked
- WHEN each is used or inspected
- THEN the old token is valid and reads as an 8-hour session, and the failure sets no cookie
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
