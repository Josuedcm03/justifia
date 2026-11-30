# Proposal: Self-registration audit (register-audit)

Covers: RNF-06 (a) (docs/requirements.md). Assignment #3; closing adds a row to docs/roadmap.md (assignment #8).

## Intent

`/users/new` writes `usuario.creado` (docente-maintenance D5); `/register` writes nothing, so every student account appears without its creation entry. RNF-06 (a) demands exactly one entry per modification.

## Scope

### In Scope
- `/register` writes one `usuario.creado` in the same transaction as the insert; actor = the new student; `origen` `registro`; field names only.
- Audit failure creates no account; refusals (closed, invalid, duplicate email/CIF, career) write nothing.
- Supersede the A8 note on `createUsuario` and the staff-account-creation scenario "Student self-registration is unchanged".
- Roadmap row for this change at close.

### Out of Scope
- Backfilling rows for existing students.
- Audit read UI, staff form, import, retention.
- Any schema/migration, or the protected files from the assignment.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `audit-log`: "Audit record content" gains a second actor exception: the self-registered account is its own actor (server-derived, never client input); `usuario.creado` admits `origen` `registro`.
- `auth-entry-access`: self-registration writes one audit row atomically; failure/refusal semantics.
- `staff-account-creation`: remove "Student self-registration is unchanged" and the related assumption/decision text.

## Approach

- `users.ts`: new `registerStudentUsuario(data)` mirroring `createStaffUsuario` (role resolved before tx; insert, then audit last; `insertAuditEvents(tx, created.id, …)`). `createUsuario` becomes unused and is removed.
- Types: a narrower account-only origin (`AuditOrigin | { origen: "registro" }`) used only by the `usuario.creado` payload, so catalog and `usuario.actualizado` events cannot claim `registro`. `UserChangedPayload` splits accordingly.
- Action error mapping: rethrow `RolDesconocidoError`; a unique violation shows "duplicate"; any other failure is logged and shows the new generic error (Q1).

DB touch: none. No CHECK on `Datos`; the only trigger enforces append-only; `ActorId` FK is satisfied by the new row inside the tx.

## Affected Areas

| Area | Impact | Description |
|------|--------|-------------|
| `src/app/(auth)/register/actions.ts` | Modified | Call new function; narrow catch |
| `src/lib/data/users.ts` | Modified | `registerStudentUsuario`; drop `createUsuario` |
| `src/lib/audit/{types,events}.ts` | Modified | Account-creation origin type |
| `src/i18n/{es,en}.json` | Modified | Generic signup error message (Q1) |
| `docs/roadmap.md` | Modified | Row at close |

## Risks

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| Audit failure shown as "duplicate" | Med | Q1 decision; log non-unique errors |
| Type split breaks exhaustive consumers | Low | Typecheck + events tests |
| Testing needs REGISTRATION_OPEN=true | Med | PG integration test sets env; preview only |

## Rollback Plan

Revert the commit; no data or schema to undo. Rows already written stay (append-only) and remain valid.

## Success Criteria

- [ ] One signup leaves exactly one `usuario.creado` row, student as actor, `origen` `registro`.
- [ ] Forced audit failure leaves no account.
- [ ] Every refusal writes no row.
- [ ] Payload holds field names, never values.

## Proposal question round

Resolved by the user on 2026-11-29:
1. Q1: a failure that is not a unique violation (including an audit failure) shows a NEW generic error message (`auth.register.errors.generic` or similar, in `es.json` and `en.json`); only a unique violation shows "duplicate". `/users/new` keeps its current mapping (out of scope; reported as a finding).
2. Q2: the student is their own actor (fixed by the assignment).
3. Q3: no backfill; students registered before this change keep no creation row. Accepted, documented gap.
4. Q4: the value is `registro`.
