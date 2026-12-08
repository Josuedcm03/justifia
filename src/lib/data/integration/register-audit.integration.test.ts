import { and, count, eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";

import { registerAction } from "@/app/(auth)/register/actions";
import { db } from "@/db";
import { eventoAuditoria } from "@/db/audit-schema";
import { rol, usuario } from "@/db/schema";
import { AUDITABLE_USER_FIELDS } from "@/lib/audit/types";
import { createFixtures } from "@/lib/data/integration/fixtures";
import { createStaffUsuario } from "@/lib/data/users";

// Real-Postgres suite for register-audit (RNF-06 a; AEA-5 to AEA-7). It drives
// the REAL `registerAction`, writer, transaction and audit insert; only the
// request edges are doubled. RA-1 one signup, one row; RA-2 posted actor, role
// and login ignored; RA-3 audit failure leaves no account; RA-4 which failure
// shows which message; RA-5 refusals write nothing; RA-6 concurrent same email;
// RA-7 field names only; RA-8 origin tells /register from /users/new; RA-9 no
// backfill.
//
// HOW TO RUN (never part of `npm test`; a disposable Neon branch only):
//   INTEGRATION_DATABASE_URL=<branch url> INTEGRATION_ALLOW_WRITES=1 \
//     npm run test:integration -- register-audit
// Residue: a self-registered student is its own audit actor, so it and the
// fixture career stay on the branch (audit rows are append-only).

const mocks = vi.hoisted(() => ({
  env: {} as Record<string, unknown>,
  setSessionCookie: vi.fn(),
  // One-shot failure of the audit insert: "after" runs the real insert and then
  // throws; "foreignKey" makes the real insert fail with an unknown actor.
  audit: { mode: null as "after" | "foreignKey" | null },
  noSuchActor: 9_000_000_000_000,
}));

vi.mock("@/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/env")>();
  Object.assign(mocks.env, actual.env, { REGISTRATION_OPEN: true });
  return { env: mocks.env };
});
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
}));
vi.mock("@/lib/auth/cookies", () => ({
  setSessionCookie: mocks.setSessionCookie,
}));
vi.mock("@/lib/data/audit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/data/audit")>();
  return {
    ...actual,
    insertAuditEvents: async (
      ...[tx, actorId, events]: Parameters<typeof actual.insertAuditEvents>
    ) => {
      const mode = mocks.audit.mode;
      mocks.audit.mode = null;
      const actor = mode === "foreignKey" ? mocks.noSuchActor : actorId;
      await actual.insertAuditEvents(tx, actor, events);
      if (mode === "after") throw new Error("forced audit failure");
    },
  };
});

// Decided by vitest.integration.setup.ts before it replaced DATABASE_URL.
const gate = { mode: process.env.INTEGRATION_GATE_MODE ?? "skip" };
if (gate.mode === "refuse") {
  throw new Error(
    `Refusing to run the integration suite: ${process.env.INTEGRATION_GATE_REASON}`,
  );
}

type Form = Record<string, string>;

describe.skipIf(gate.mode !== "run")("register audit (real Postgres)", () => {
  const fixtures = createFixtures();
  const lines: string[] = [];
  let serial = 0;
  let carreraId: number;
  let preChange: { id: number; cif: string };
  let errorLog: MockInstance;

  const fresh = () => {
    const tag = `${fixtures.run}${++serial}`;
    return {
      correo: `it-ra-${tag}@integration.invalid`,
      cif: `RA${tag}`,
      nombre: `IT Registro ${tag}`,
      telefono: "555-0199",
      password: `Sentinel-Passw0rd-${tag}`,
    };
  };

  /** Runs the real action: the redirect mock throws, so it is told apart. */
  async function submit(person: ReturnType<typeof fresh>, over: Form = {}) {
    const posted: Form = {
      password: person.password,
      confirmPassword: person.password,
      nombreCompleto: person.nombre,
      correo: person.correo,
      telefono: person.telefono,
      cif: person.cif,
      carreraId: String(carreraId),
      ...over,
    };
    const body = new FormData();
    for (const [key, value] of Object.entries(posted)) body.set(key, value);
    try {
      const state = await registerAction({ error: null }, body);
      return { error: state.error, redirected: null as string | null };
    } catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith("REDIRECT:"))
        throw error;
      return { error: null, redirected: error.message.slice(9) };
    }
  }

  async function accountsOf(correo: string) {
    const rows = await db
      .select({
        id: usuario.id,
        login: usuario.login,
        hashClave: usuario.hashClave,
        rol: rol.codigo,
      })
      .from(usuario)
      .innerJoin(rol, eq(rol.id, usuario.rolId))
      .where(eq(usuario.correo, correo));
    fixtures.adopt({ accounts: rows.map((r) => r.id) });
    return rows;
  }

  const createdRows = (id: number) =>
    db
      .select()
      .from(eventoAuditoria)
      .where(
        and(
          eq(eventoAuditoria.entidadTipo, "Usuario"),
          eq(eventoAuditoria.entidadId, id),
          eq(eventoAuditoria.accion, "usuario.creado"),
        ),
      );

  async function counts() {
    const [u] = await db.select({ n: count() }).from(usuario);
    const [a] = await db.select({ n: count() }).from(eventoAuditoria);
    return { usuarios: u.n, audit: a.n };
  }

  beforeAll(async () => {
    carreraId = (await fixtures.addCoordinator()).carreraId;
    // Created before this change: an account and no audit row (RA-9).
    preChange = await fixtures.addStudent();
  });

  beforeEach(() => {
    mocks.setSessionCookie.mockClear();
    mocks.env.REGISTRATION_OPEN = true;
    mocks.audit.mode = null;
    lines.length = 0;
    errorLog = vi.spyOn(console, "error").mockImplementation((...args) => {
      lines.push(args.map(String).join(" "));
    });
  });
  afterEach(() => errorLog.mockRestore());
  afterAll(() => fixtures.cleanup());

  it("RA-1: one signup writes one row: actor and entity are the new account, origin registro, server clock, session and redirect", async () => {
    const person = fresh();

    const outcome = await submit(person);

    expect(outcome).toEqual({ error: null, redirected: "/" });
    expect(mocks.setSessionCookie).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
    );
    const [account] = await accountsOf(person.correo);
    const rows = await createdRows(account.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      accion: "usuario.creado",
      actorId: account.id,
      entidadTipo: "Usuario",
      entidadId: account.id,
      datos: {
        campos: [...AUDITABLE_USER_FIELDS],
        rol: "estudiante",
        origen: "registro",
      },
    });
    expect(Math.abs(rows[0].ocurridoEn.getTime() - Date.now())).toBeLessThan(
      300_000,
    );
  });

  it("RA-2: a posted actorId, rol, login and usuarioId are ignored", async () => {
    const person = fresh();

    await submit(person, {
      actorId: "1",
      usuarioId: "1",
      rol: "administrador",
      login: "other",
    });

    const [account] = await accountsOf(person.correo);
    expect(account).toMatchObject({ rol: "estudiante", login: person.correo });
    const rows = await createdRows(account.id);
    expect(rows.map((r) => r.actorId)).toEqual([account.id]);
  });

  it("RA-3: a failed audit insert leaves no account, no row, no cookie, no redirect and shows the generic error", async () => {
    const person = fresh();
    const before = await counts();
    mocks.audit.mode = "after";

    const outcome = await submit(person);

    expect(outcome).toEqual({ error: "errors.generic", redirected: null });
    expect(await accountsOf(person.correo)).toEqual([]);
    expect(await counts()).toEqual(before);
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({
      event: "usuario.register.failed",
      errorName: "Error",
    });
  });

  it.each([
    ["a duplicate CIF", null, "errors.duplicate"],
    ["a failed audit insert", "after", "errors.generic"],
    ["another database error (foreign key)", "foreignKey", "errors.generic"],
  ] as const)(
    "RA-4: %s leaves no account and no row",
    async (_label, mode, message) => {
      const person = fresh();
      if (mode === null) {
        // The form strips hyphens from a CIF and the fixture CIFs carry one,
        // so the holder registers through the action to store a CIF that the
        // posted value matches exactly.
        const holder = fresh();
        expect(await submit(holder)).toEqual({ error: null, redirected: "/" });
        person.cif = holder.cif;
        mocks.setSessionCookie.mockClear();
      }
      const before = await counts();
      mocks.audit.mode = mode;

      const outcome = await submit(person);

      expect(outcome).toEqual({ error: message, redirected: null });
      expect(await accountsOf(person.correo)).toEqual([]);
      expect(await counts()).toEqual(before);
      expect(mocks.setSessionCookie).not.toHaveBeenCalled();
    },
  );

  const refusals: [
    string,
    (f: ReturnType<typeof fresh>) => Promise<Form>,
    string,
  ][] = [
    [
      "registration closed",
      async () => {
        mocks.env.REGISTRATION_OPEN = false;
        return {};
      },
      "errors.closed",
    ],
    [
      "password mismatch",
      async () => ({ confirmPassword: "something-else" }),
      "errors.passwordMismatch",
    ],
    [
      "invalid data",
      async () => ({ password: "short", confirmPassword: "short" }),
      "errors.invalid",
    ],
    [
      "career that does not exist",
      async () => ({ carreraId: "2147483647" }),
      "errors.invalidCarrera",
    ],
    [
      "email too long to derive a Login",
      async (f) => ({
        correo: `${"a".repeat(50)}${f.correo}`,
      }),
      "errors.emailTooLong",
    ],
    [
      "email held in another case",
      async (f) => {
        await fixtures.addAccount({
          rol: "estudiante",
          correo: f.correo.toUpperCase(),
        });
        return {};
      },
      "errors.duplicate",
    ],
    [
      "derived Login already in use",
      async (f) => {
        const [estudiante] = await db
          .select({ id: rol.id })
          .from(rol)
          .where(eq(rol.codigo, "estudiante"));
        const [planted] = await db
          .insert(usuario)
          .values({
            login: f.correo,
            hashClave: "integration-not-a-real-hash",
            rolId: estudiante.id,
            nombreCompleto: f.nombre,
          })
          .returning({ id: usuario.id });
        fixtures.adopt({ accounts: [planted.id] });
        return {};
      },
      "errors.duplicate",
    ],
  ];

  it.each(refusals)(
    "RA-5: %s is refused and writes no account and no row",
    async (_label, prepare, message) => {
      const person = fresh();
      const over = await prepare(person);
      const before = await counts();

      const outcome = await submit(person, over);

      expect(outcome).toEqual({ error: message, redirected: null });
      expect(await counts()).toEqual(before);
      expect(mocks.setSessionCookie).not.toHaveBeenCalled();
    },
  );

  it("RA-6: two concurrent registrations of one email leave one account, one row and one duplicate", async () => {
    const person = fresh();
    const other = { ...fresh(), correo: person.correo };

    const outcomes = await Promise.all([submit(person), submit(other)]);

    expect(outcomes.map((o) => o.redirected ?? o.error).sort()).toEqual([
      "/",
      "errors.duplicate",
    ]);
    const accounts = await accountsOf(person.correo);
    expect(accounts).toHaveLength(1);
    expect(await createdRows(accounts[0].id)).toHaveLength(1);
    expect(mocks.setSessionCookie).toHaveBeenCalledTimes(1);
  });

  it("RA-7: the payload lists field names, the role and the origin, and holds no value, hash or digest", async () => {
    const person = fresh();

    await submit(person);

    const [account] = await accountsOf(person.correo);
    const [row] = await createdRows(account.id);
    expect(Object.keys(row.datos as object).sort()).toEqual([
      "campos",
      "origen",
      "rol",
    ]);
    const payload = JSON.stringify(row);
    for (const value of [
      person.nombre,
      person.correo,
      person.telefono,
      person.cif,
      person.password,
      account.login,
      account.hashClave,
      "HashClave",
    ]) {
      expect(payload).not.toContain(value);
    }
    expect(payload).not.toMatch(/\$2[aby]\$\d{2}\$/);
  });

  it("RA-8: the registration row and the staff row differ by origin and actor", async () => {
    const person = fresh();
    const staffPerson = fresh();
    const secretaria = await fixtures.addSecretaria();
    await submit(person);
    const staff = await createStaffUsuario(secretaria.id, {
      login: staffPerson.correo,
      hashClave: "integration-not-a-real-hash",
      rol: "docente",
      nombreCompleto: staffPerson.nombre,
      correo: staffPerson.correo,
      telefono: null,
      cif: null,
      carreraId: null,
      facultadId: null,
    });
    fixtures.adopt({ accounts: [staff.id] });

    const [student] = await accountsOf(person.correo);
    const [registered] = await createdRows(student.id);
    const [manual] = await createdRows(staff.id);

    expect(registered).toMatchObject({
      actorId: student.id,
      datos: { rol: "estudiante", origen: "registro" },
    });
    expect(manual).toMatchObject({
      actorId: secretaria.id,
      datos: { rol: "docente", origen: "manual" },
    });
  });

  it("RA-9: an account created before the change keeps no usuario.creado row after another registration", async () => {
    await submit(fresh());

    expect(await createdRows(preChange.id)).toEqual([]);
  });
});
