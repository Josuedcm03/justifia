# Apply progress: register-audit (RNF-06 (a))

Mode: Strict TDD (vitest). Store: hybrid (this file; Engram save tool not available to this executor). Branch: "feat/register-audit" from origin/main 7a2add7. Not pushed.

Status: phases 0 to 3 done (15 of 15 tasks of those phases). STOPPED before phase 4: the measured diff of units 0 to 3 already exceeds the 800-line budget (838). Phases 4, 5, 6 not started.

## Commits (unpushed)

| Unit | SHA | Message |
|---|---|---|
| 0 | 3cf7c52 | docs(register-audit): add the SDD planning documents |
| 1 | a8a4639 | feat(audit): admit the registro origin on account creation only |
| 2 | 73a50a0 | feat(users): add the audited student registration writer |
| 3 | 0edb6c9 | feat(register): audit self-registration in its own transaction |

Commits were made with `--no-verify`: see "Deviations".

## Phase 0

- 0.1: the folder was untracked on the branch; committed as unit 0 (6 files, only `openspec/changes/register-audit/`).
- 0.2 baseline: `npm test -- src/lib src/app src/i18n` with the dummy DB: 380 files, 11116 tests, all passed.
- Next.js rule applied (node_modules/next/dist/docs/01-app/03-api-reference/04-functions/redirect.md, "Behavior"): "In Server Actions and Route Handlers, redirect should be called outside the try block when using try/catch statements", because `redirect` throws a NEXT_REDIRECT control-flow error. Applied: `redirect("/")` stays after the try/catch in `registerAction`; MC-3d proves it.

## TDD cycle evidence

| Task | Test file | Layer | Safety net | RED | GREEN | TRIANGULATE | REFACTOR |
|---|---|---|---|---|---|---|---|
| 1.1/1.2 | `src/lib/audit/events.test.ts` | Unit + type pins | 153/153 events tests at baseline | 2 failed first (origen missing, `REGISTRATION_ORIGIN` undefined); typecheck TS2305 | 174/174 `src/lib/audit/` | manual vs import vs registro payload; 3 `@ts-expect-error` pins (pass at write time, MC-1a) | prettier fix of the union member |
| 2.1/2.2 | `src/lib/data/users.test.ts` | Unit | baseline suite green | 11 failed first ("registerStudentUsuario is not a function") | 142/142 | ids 42 and 9001, forged role/actor input, audit and insert failures | none needed |
| 3.1/3.2 | `src/app/(auth)/register/actions.test.ts` | Unit | 31 existing cases green | 25 failed first (action still called `createUsuario`) | 56/56 after 3.3 and 3.4 | own and cause 23505, 3 other failures, log lines with and without code, RolDesconocidoError | none needed |
| 3.3 | same file (i18n describe) | Unit | n/a | failed first (key missing) | passes | es and en | none |
| 3.4 | same file | Unit | n/a | n/a (RED above) | 56/56 | see 3.1 | none |
| 3.5/3.6 | `src/lib/data/users.test.ts` | Unit | 774 green (users, actions, i18n) | n/a: removal of dead code; tests retargeted first so the suite stayed green | 774/774 | SR-16 `facultadId` omit case added on `createStaffUsuario` | none |

## Work Unit Evidence

| Unit | Focused test command and result | Runtime harness | Rollback boundary |
|---|---|---|---|
| WU1 | `npm test -- src/lib/audit/` (DATABASE_URL dummy): 3 files, 174 passed; `npm run typecheck` clean | N/A: types and pure builders, no runtime boundary | revert the commit; nothing called the new export yet |
| WU2 | `npm test -- data/users`: 3 files, 142 passed; typecheck clean | RA-1, RA-3 pending (phase 5, owner's "sí") | revert the commit; `createUsuario` still present at that commit |
| WU3 | `npm test -- "register/actions" data/users src/i18n`: 14 files, 774 passed; typecheck clean | RA-4..RA-6 pending (phase 5) | revert the commit: `/register` returns to unaudited `createUsuario`; WU1, WU2 stay valid |
| WU4 | not started | not started | n/a |

## Mutation checks (revert-only, each reverted from a backup and compared byte for byte)

| MC | Mutation | Observed |
|---|---|---|
| 1a | add `{ origen: "registro" }` to `AuditOrigin` | `npm run typecheck` fails: 3 x TS2578 unused `@ts-expect-error` at events.test.ts lines 247, 258, 267 (the three pins) |
| 1b | drop `registro` from `AccountCreationOrigin` | typecheck fails at `events.ts` `REGISTRATION_ORIGIN` (TS2322). Vitest does not typecheck, so the registration test itself does NOT fail at runtime; the gate that fails is `npm run typecheck` (tasks.md wording "the registration test must fail" is not literally true) |
| 2a | audit before the account (hardcoded id 42) | 5 failed, among them "resolves the role before the transaction, inserts the account, then audits as the last statement"; id 9001 case failed too |
| 2b | actor from `data.actorId ?? 1` | 3 failed: both actor/entity cases (42, 9001) and "ignores an actor or user id smuggled into the input" |
| 2c | audit outside `db.transaction` | 7 failed (step order, actor cases, audit rollback, no-value case) |
| 3a | every error shows duplicate | 3 failed: the three "shows the generic error for ..." cases |
| 3b | drop the `RolDesconocidoError` rethrow | 1 failed: "rethrows RolDesconocidoError: neither message, no session, no redirect" |
| 3c | add `err.message` to the log line | 2 failed: "logs one sanitised line..." and "holds no form value, password, hash or error message in the log line" |
| 3d | move session and redirect inside the try | 15 failed, including "calls the writer once, sets the session cookie and redirects to / outside the try" |

## Gates

- Per-unit eslint: `npx eslint -f json` filtered; every touched file has 0 real problems (only the known CRLF "Delete ␍" prettier errors). `npx prettier --check ... --end-of-line auto`: all touched files and both i18n files pass.
- `npm run typecheck`: clean after each unit.
- `npx eslint src`: 1 real problem, pre-existing and untouched by this change: `src/components/app-sidebar.tsx:23` unused `SidebarGroupLabel`.
- `npm test -- src/lib src/app src/i18n`: 380 files, 11153 passed (baseline 11116, +37 net).
- Full `npm test`: 433 files, 11979 passed, 1 failed: `sharp-unpdf-preparer.test.ts` "renders every page of a mixed PDF as an image" timed out at 16 s under full-suite load; rerun alone `npm test -- sharp-unpdf-preparer`: 2 files, 35 passed. Unrelated to this change.
- `npm run build` not run (phase 6).

## Size

`git diff --numstat origin/main HEAD -- . ':(exclude)openspec' ':(exclude)docs'` after units 0 to 3: 712 added, 126 deleted, 838 total. Over the 800 budget before unit 4 (about +170). The defined cut (unit 4 as a follow-up PR) would not bring the PR under 800 by itself. Stopped as instructed; no split done.

## Deviations from tasks.md

1. Hook: the repository `.githooks/pre-commit` runs `engram sync` and `git add .engram/`, which stages `.engram/` into every commit, against the tasks.md rule "never stage .engram". All four commits used `--no-verify`. One untracked `.engram/chunks/d7845d43.jsonl.gz` created by the first hook run remains in the working tree, unstaged (the `.engram/manifest.json` change was restored).
2. 3.5 and 3.6 order: 3.6 (test retarget and deletion) was done before 3.5 (removal of `createUsuario`) so the suite stayed green; end state is identical.
3. MC-1b: see table (typecheck, not vitest, is the failing gate).
4. 3.1: the posted-field case asserts the exact writer argument object (no `rol`); the writer takes no role, as D1 says.
5. Mutation checks restore from a backup copy, not `git restore`, because the files carried uncommitted work at that moment; each was compared byte for byte.
6. Sizes of the test files exceed the design estimate (units 1 to 3 measured 838 vs about 560 raw): the 11-case writer describe duplicates the 55-line `stubStaff` double (design asked for the `stubStaff` style) and the action tests gained 261 lines.

## Handoff

Next: owner decision on the size overflow (838 before unit 4). Phases 4 to 6 pending.

## Phase 4 (continuation): file written, NOT committed, STOPPED on size

Raised budget: 1050 changed lines. Units 0 to 3 measure 838. The unit 4 file `src/lib/data/integration/register-audit.integration.test.ts` is 429 lines (prettier formatted), so the total would be about 1267, 217 over the raised budget. Per the instruction, stopped: 4.3 (commit) is NOT done and the file is untracked in the working tree.

- 4.1: reused from `docente-maintenance.integration.test.ts`: the `INTEGRATION_GATE_MODE` read and the `refuse` throw, `describe.skipIf(gate.mode !== "run")`, `createFixtures()` (`run` tag in emails, `addCoordinator` for the career id, `addStudent` for the pre-change account and its CIF, `addSecretaria` as the staff creator, `addAccount` for another holder of the email, `adopt` and `cleanup`), `createStaffUsuario` for RA-8, the `eventoAuditoria` select by entity. `guard.ts` is read only (its decision is made by `vitest.integration.setup.ts`).
- 4.2: RA-1..RA-9 written: 17 vitest cases (RA-4 is a 3-row table, RA-5 a 7-row table). Mocks: `@/env` (importOriginal plus a mutable `REGISTRATION_OPEN`), `next-intl/server`, `next/navigation` (redirect throws `REDIRECT:/`), `@/lib/auth/cookies`, and `@/lib/data/audit` passthrough with a one-shot: "after" runs the real insert then throws, "foreignKey" makes the real insert fail with an unknown actor (a real 23503 as the "other database error" row).
- Verify: `npm run typecheck` clean; eslint on the file: no problem other than the CRLF filter; prettier check passes. `npm test -- register-audit.integration` finds no file because `vitest.config.mts` excludes `*.integration.test.ts` (by design, like every integration suite). The skip proof is `npm run test:integration -- register-audit` with `INTEGRATION_DATABASE_URL` unset: 1 file skipped, 17 tests skipped, 0 failed, no database touched (the setup replaces `DATABASE_URL` with an unroutable placeholder).
- Not run against Postgres (phase 5 needs the owner's "si"). The 17 cases are unproven at runtime.

## Delivery split (owner decision, 2026-11-29)

The owner chose to split the change into two chained PRs:

- PR 1 `feat/register-audit` -> `main`: units 0 to 3 (838 changed lines excluding openspec and docs, within the raised 1050 budget).
- PR 2 `feat/register-audit-integration` -> `feat/register-audit`: unit 4 only, the integration test file (429 lines). Phase 5 (the Postgres run on a disposable Neon branch, per-command owner "sí") is evidence for PR 2.

## Phase 5: Postgres run (2026-11-29, owner "sí")

- 4.3: unit 4 committed on `feat/register-audit-integration` as `de91927` (only the test file).
- 5.1: disposable Neon branch `it-register-audit` (`br-winter-hall-ayxnugpo`), forked from the default branch of project `damp-recipe-21839554`. `INTEGRATION_DATABASE_URL` and `INTEGRATION_ALLOW_WRITES=1` were set in the command environment only, never in `.env`.
- 5.2, first run: 16 of 17 passed. RA-4 "a duplicate CIF" failed because the signup succeeded. Cause: a TEST defect, not a product defect. The fixture CIF is `IT<hex>-<n>` (with a hyphen) and the form normalizes a CIF by stripping hyphens (`normalizeCif`), so the posted value never matched the stored one and `Usuario_Cif_unique` correctly did not fire. Fix: the case now registers a holder through the action first and reuses its stored, already normalized CIF.
- 5.2, second run on `de91927`: `npm run test:integration -- register-audit` gave 1 file passed and 17 of 17 tests passed (RA-1 to RA-9), in 31.9 s. Typecheck, eslint (CRLF filtered) and prettier were clean on the file.
- 5.3: the PG-only mutation checks are NOT run; each needs its own owner "sí".
- 5.4: residue. The self-registered test students, the fixture carreras and their audit rows stay on `it-register-audit` (append-only; each student is its own actor). The extra account from the failed first run is there too. The owner decides if and when the branch is deleted.
- 5.3, partial (owner "sí", 2026-11-29): only MC-PG-a was run, by owner decision. MC-PG-b and MC-PG-c are covered by the unit mutation checks MC-2b and MC-3a. MC-PG-a commits the account insert in its own transaction and writes the audit row in a second one. On `it-register-audit` it gave 3 failed and 14 passed: RA-3 and the two failure rows of RA-4 ("a failed audit insert", "another database error"). This proves the integration test detects a non-atomic signup. `src/lib/data/users.ts` was restored from a backup, and `git diff` was empty afterwards. The residue is one more orphan account on the disposable branch.

## Phase 6: change gates (2026-11-29, on the head of `feat/register-audit-integration`)

- `npm test`: 433 files, 11980 of 11980 tests passed.
- `npm run typecheck`: clean.
- `npx eslint src` (CRLF "Delete ␍" filtered): 1 warning, already on main (`src/components/app-sidebar.tsx:23`, unused `SidebarGroupLabel`). Nothing comes from this change.
- `npm run build` with a dummy `DATABASE_URL`: passed.
- Size, excluding openspec and docs: PR 1 is 846 changed lines (838 of code and tests plus 8 of `.engram/manifest.json`). PR 2 is 445 (the integration test plus `.engram`). The raised budget is 1050.
- Protected files: none in `git diff --name-only origin/main HEAD`.
- Roadmap (6.2): row 21 `register-audit` | RNF-06 (a) | Josué | No | en curso, in `fc230d6` on PR 1. The prettier difference count of `docs/roadmap.md` went from 42 to 44 lines: the table is already misaligned on main, the file already failed, and only the new row adds a pair. If PR #197 merges first, its `report-recurrence` row (also numbered 20) forces a renumber: `report-recurrence` 21, `register-audit` 22.
- Rebase: PR 2 was rebased onto PR 1 after the roadmap commit. The integration test commit `de91927` became `df55921` with an identical file, so the Postgres evidence of phase 5 applies to it.

## Handoff for Armando

- **Requirement:** RNF-06 (a). Self-registration (`/register`) now writes exactly one `usuario.creado` row in the same transaction as the account. The student is the actor, `origen` is `registro`, and the payload holds field names only. Specs: audit-log "Audit record content", auth-entry-access AEA-5 to AEA-7, staff-account-creation SAC-AUD-1.
- **PRs:**
  - PR 1 `feat/register-audit` to `main`: `3cf7c52`, `a8a4639`, `73a50a0`, `0edb6c9`, `3e08b5b`, `fc230d6`.
  - PR 2 `feat/register-audit-integration` to `feat/register-audit`: `df55921` plus the evidence commits.
  - No migration, no new dependency, no environment variable.
- **Gates:** see Phase 6 above.
- **Integration evidence:**
  - Postgres run on the disposable Neon branch `it-register-audit`: 17 of 17 tests passed (RA-1 to RA-9).
  - The mutation check MC-PG-a (audit outside the transaction) made RA-3 and RA-4 fail as expected.
- **Findings:**
  1. `/users/new` still shows "duplicate" when its own audit insert fails. Out of scope (decision Q1); a candidate follow-up.
  2. Students registered before this change have no `usuario.creado` row. Accepted gap (Q3); no backfill.
  3. A CIF typed with hyphens or spaces is stored without them (`normalizeCif`). A CIF stored with a hyphen through another path, such as a test fixture, does not collide with the same digits typed in the form. This is pre-existing behaviour, found while fixing RA-4. It is not a product change.
- **Production:** registration stays closed (`REGISTRATION_OPEN` is not "true"). The change only takes effect where the switch is on.

## Roadmap renumbering (2026-11-29)

PR #197 merged first, with `report-recurrence` as row 21. When main was merged into `feat/register-audit`, the `register-audit` row became row 22, still "en curso". `sdd-archive` must set row 22 to "archivado".
