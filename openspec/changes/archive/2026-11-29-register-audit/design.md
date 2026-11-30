# Design: Self-registration audit (register-audit)

## Technical Approach

`registerAction` calls a new data-layer writer `registerStudentUsuario`, a copy of the `createStaffUsuario` shape (role id resolved before the tx; insert, then `insertAuditEvents` last) whose actor is the inserted row's id. A narrower origin type admits `registro` only on `usuario.creado`. The action catch maps by SQLSTATE via the existing `sqlStateOf`. Covers AEA-5..7 and the `audit-log` delta. No schema change.

## Architecture Decisions

| # | Option chosen | Rejected | Rationale |
|---|---|---|---|
| D1 | `registerStudentUsuario(data: Omit<NuevoUsuarioConRol, "rol">)`, role fixed to `estudiante` inside | Reuse `createStaffUsuario(actorId, …)` with a placeholder actor | Actor must be the new row (unknown before insert); fixing the role makes `registro` impossible on a staff account |
| D2 | Remove `createUsuario` and its A8 doc | Keep it unused | Only caller is `/register`; an unaudited creator left exported invites regression |
| D3 | `AccountCreationOrigin = AuditOrigin \| { origen: "registro" }`; `usuario.creado` becomes its own `AuditEvent` member with `UserCreatedPayload` | Add `registro` to `AuditOrigin` | `AuditOrigin` feeds every catalog and `usuario.actualizado/desactivado/reactivado` builder; widening it lets them claim `registro` |
| D4 | Reuse `sqlStateOf` (`src/lib/data/catalog-write.ts`) + local `UNIQUE_VIOLATION = "23505"`, as `/users/new` does | Copy a private `isUniqueViolation` (grupos/asignaturas) | Single exported helper already handles `code` and `cause.code` |
| D5 | Log with a local `logRegisterFailure`: `{event:"usuario.register.failed", errorName, errorCode?}` | Reuse `logCreateFailure` (not exported, needs actor) | No actor exists on failure; no form value, message or query may reach the line |
| D6 | New key `auth.register.errors.generic` in `i18n/es.json` and `i18n/en.json` | Reuse `errors.invalid` | Q1; `invalid` blames the input |

## Data Flow

```
registerAction ── refusals (closed, mismatch, invalid, carrera, emailTooLong,
   │               getUsuarioByCorreo) → return, nothing written
   ├─ hashPassword
   ├─ try registerStudentUsuario(data)
   │     getRolIdByCodigo("estudiante")   (outside tx; RolDesconocidoError)
   │     db.transaction(tx):
   │        created = insertUsuario(tx, {...data, rol:"estudiante"}, rolId)
   │        insertAuditEvents(tx, created.id,
   │          [accountCreatedEvent({usuarioId, rol, origin: REGISTRATION_ORIGIN})])
   │  catch err:
   │     RolDesconocidoError → throw
   │     sqlStateOf(err) === "23505" → errors.duplicate
   │     else logRegisterFailure(err) → errors.generic
   ├─ signSession / setSessionCookie
   └─ redirect("/")   (outside the try: NEXT_REDIRECT is never caught)
```

## Interfaces / Contracts

```ts
// src/lib/audit/types.ts
export type AccountCreationOrigin = AuditOrigin | { origen: "registro" };
type UserCreatedPayload = { campos: readonly AuditableUserField[]; rol: RolUsuario }
  & AccountCreationOrigin;
// UserChangedPayload unchanged; AuditEvent: "usuario.creado" → UserCreatedPayload,
// the other three usuario.* actions keep UserChangedPayload.

// src/lib/audit/events.ts
export const REGISTRATION_ORIGIN: AccountCreationOrigin = { origen: "registro" };
accountCreatedEvent(args: { usuarioId; rol; origin: AccountCreationOrigin })
```

Compile consumers (grep verified): `events.ts` (`accountCreatedEvent`, `buildAuditEvents` import origin, `MANUAL_ORIGIN` users), `users.ts:24,613`, `events.test.ts`, `audit-leak.test.ts:620` (runtime check only). No production reader switches on `origen` for users; audit read UI is out of scope.

Comment updates: `roles.ts:22` ("Used by the account writers"), `users.ts:66,547,596` (name `registerStudentUsuario`/`createStaffUsuario`).

## File Changes

| File | Action | Est. lines |
|---|---|---|
| `src/lib/audit/types.ts` | Modify: D3 types, union split | +15/-3 |
| `src/lib/audit/events.ts` | Modify: origin param, `REGISTRATION_ORIGIN` | +6/-2 |
| `src/lib/data/users.ts` | Modify: add writer, drop `createUsuario`, comments | +28/-14 |
| `src/lib/data/roles.ts` | Modify: comment | +2/-2 |
| `src/app/(auth)/register/actions.ts` | Modify: call, catch mapping, logger | +25/-6 |
| `i18n/es.json`, `i18n/en.json` | Modify: `errors.generic` | +2 |
| `src/lib/audit/events.test.ts` | Modify | +30 |
| `src/lib/data/users.test.ts` | Modify: retarget `createUsuario` tests (180-230, 1011, 1022, 1115) | +70/-50 |
| `src/app/(auth)/register/actions.test.ts` | Modify | +90/-45 |
| `src/lib/data/integration/register-audit.integration.test.ts` | Create | +170 |
| `docs/roadmap.md` | Modify at close | +1 |

Total about 500 changed lines (below the 800 budget).

## Testing Strategy

| Layer | What | How |
|---|---|---|
| Unit | `accountCreatedEvent` with `REGISTRATION_ORIGIN` → `{campos, rol:"estudiante", origen:"registro"}`, no digest; `@ts-expect-error` that `accountUpdatedEvent`/catalog builders reject `{origen:"registro"}` | `events.test.ts` |
| Unit | `registerStudentUsuario`: step order `role lookup, begin, insert usuario, insert audit, commit`; actor === inserted id; rolId for `estudiante`; audit failure → rollback; insert failure → no audit; `RolDesconocidoError` before tx; no value in payload | `users.test.ts` `stubStaff`-style db stub |
| Unit | Action: every refusal never calls the writer; `23505` own/`cause.code` → duplicate; other error → generic + one sanitised log; `RolDesconocidoError` rethrown; no session/redirect on failure; source scan: names `registerStudentUsuario(`, never `createUsuario`/`insertAuditEvents`/`createStaffUsuario` | Existing mocks; add `vi.mock("server-only")`, `vi.mock("@/db", () => ({db:{}}))` so real `catalog-write`/`roles` load; `env.REGISTRATION_OPEN` toggled via the existing `mocks.env`. Existing "duplicate" tests gain `code: "23505"` |
| Integration [PG] | One row (actor = entity = new id, `origen` `registro`); forced audit failure leaves no account/row and shows generic; duplicate CIF and concurrent same email → one account, one row, other gets duplicate; refusal table writes nothing; sentinels/bcrypt absent; `/register` vs `createStaffUsuario` origins differ | Gate pattern of `docente-maintenance` (`INTEGRATION_GATE_MODE`); drive the real `registerAction` with `vi.mock("@/env", importOriginal + REGISTRATION_OPEN:true)`, mocked `next-intl/server`, `next/navigation`, `@/lib/auth/cookies`; `vi.mock("@/lib/data/audit")` passthrough with a one-shot that runs the real insert then throws |

Residue: a self-registered student is its own audit actor, so it and its fixture carrera stay on the disposable branch (fixtures.ts convention); emails tagged with `fixtures.run`.

## Threat Matrix

N/A — no routing, shell, subprocess, VCS/PR automation, executable-file classification, or process-integration boundary.

## Migration / Rollout

No migration required. Protected files untouched.

## Open Questions

None blocking. Finding: `/users/new` still maps audit failure to "duplicate" (out of scope, Q1).
