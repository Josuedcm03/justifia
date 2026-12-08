import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
  setSessionCookie: vi.fn(),
  hashPassword: vi.fn(async () => "hashed"),
  signSession: vi.fn(async () => "signed-token"),
  listCarreras: vi.fn(),
  registerStudentUsuario: vi.fn(),
  getUsuarioByCorreo: vi.fn(),
  // Forbidden spies: the action reaches the audit only through
  // `registerStudentUsuario` (AEA-5), never the staff creator or the writer.
  createStaffUsuario: vi.fn(),
  insertAuditEvents: vi.fn(),
  // Forbidden spies: registration runs no guard and never reads the session.
  getSession: vi.fn(),
  requireUser: vi.fn(),
  requireRole: vi.fn(),
  requireUserAllowingPasswordChange: vi.fn(),
  // The parsed env; each test sets the REGISTRATION_OPEN switch.
  env: { REGISTRATION_OPEN: true },
}));

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/lib/auth/cookies", () => ({
  setSessionCookie: mocks.setSessionCookie,
  getSession: mocks.getSession,
}));
vi.mock("@/lib/auth/password", () => ({ hashPassword: mocks.hashPassword }));
vi.mock("@/lib/auth/session", () => ({ signSession: mocks.signSession }));
vi.mock("@/lib/data/carreras", () => ({ listCarreras: mocks.listCarreras }));
// The real `catalog-write` (`sqlStateOf`) and `roles` (`RolDesconocidoError`)
// load: they only need these two modules stubbed.
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/lib/data/users", () => ({
  registerStudentUsuario: mocks.registerStudentUsuario,
  createStaffUsuario: mocks.createStaffUsuario,
  getUsuarioByCorreo: mocks.getUsuarioByCorreo,
}));
vi.mock("@/lib/data/audit", () => ({
  insertAuditEvents: mocks.insertAuditEvents,
}));
vi.mock("@/env", () => ({ env: mocks.env }));
vi.mock("@/lib/auth/dal", () => ({
  requireUser: mocks.requireUser,
  requireRole: mocks.requireRole,
  requireUserAllowingPasswordChange: mocks.requireUserAllowingPasswordChange,
}));

import { registerAction } from "@/app/(auth)/register/actions";
import { RolDesconocidoError } from "@/lib/data/roles";

function form(overrides: Record<string, string> = {}) {
  const f = new FormData();
  const fields = {
    password: "long-enough-pass",
    confirmPassword: "long-enough-pass",
    nombreCompleto: "Nueva Cuenta",
    correo: "nueva@example.test",
    telefono: "",
    cif: "9999-NOT-VERIFIED",
    carreraId: "2",
    ...overrides,
  };
  for (const [key, value] of Object.entries(fields)) f.set(key, value);
  return f;
}

function submit(overrides: Record<string, string> = {}) {
  return registerAction({ error: null }, form(overrides));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.env.REGISTRATION_OPEN = true;
  mocks.listCarreras.mockResolvedValue([
    { id: 1, nombre: "Ingenieria" },
    { id: 2, nombre: "Derecho" },
  ]);
  mocks.registerStudentUsuario.mockResolvedValue({ id: 41 });
  mocks.getUsuarioByCorreo.mockResolvedValue(null);
});

describe("registerAction with registration closed (REGISTRATION_OPEN)", () => {
  beforeEach(() => {
    mocks.env.REGISTRATION_OPEN = false;
  });

  it("refuses a complete, valid form and creates nothing", async () => {
    await expect(submit()).resolves.toEqual({ error: "errors.closed" });

    expect(mocks.registerStudentUsuario).not.toHaveBeenCalled();
    expect(mocks.hashPassword).not.toHaveBeenCalled();
    expect(mocks.signSession).not.toHaveBeenCalled();
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("refuses before reading the form or the database", async () => {
    const posted = form();
    const read = vi.spyOn(posted, "get");

    await expect(registerAction({ error: null }, posted)).resolves.toEqual({
      error: "errors.closed",
    });

    expect(read).not.toHaveBeenCalled();
    expect(mocks.listCarreras).not.toHaveBeenCalled();
    expect(mocks.registerStudentUsuario).not.toHaveBeenCalled();
  });
});

// Characterization pins (AEA-4): what `registerAction` does while the switch
// is open, unchanged by REGISTRATION_OPEN (the default setup opens it).
describe("registerAction pins with registration open (AEA-4)", () => {
  it("creates an estudiante even when the form posts rol=administrador", async () => {
    await expect(submit({ rol: "administrador" })).rejects.toThrow(
      "REDIRECT:/",
    );

    // The writer fixes the role itself: no role is passed, and the posted one
    // never reaches it (AEA-5).
    expect(mocks.registerStudentUsuario).toHaveBeenCalledTimes(1);
    expect(mocks.registerStudentUsuario).toHaveBeenCalledWith(
      expect.objectContaining({ login: "nueva@example.test" }),
    );
    expect(mocks.registerStudentUsuario.mock.calls[0][0]).not.toHaveProperty(
      "rol",
    );
    expect(mocks.signSession).toHaveBeenCalledWith(
      expect.objectContaining({
        sub: "41",
        login: "nueva@example.test",
        rol: "estudiante",
      }),
    );
    expect(mocks.setSessionCookie).toHaveBeenCalledWith("signed-token");
  });

  it("creates through registerStudentUsuario only: no staff creator and no audit writer of its own", async () => {
    await expect(submit()).rejects.toThrow("REDIRECT:/");

    expect(mocks.registerStudentUsuario).toHaveBeenCalledTimes(1);
    expect(mocks.createStaffUsuario).not.toHaveBeenCalled();
    expect(mocks.insertAuditEvents).not.toHaveBeenCalled();
  });

  it("its source names registerStudentUsuario and never the staff creator, the audit writer or the removed createUsuario", () => {
    const source = readFileSync(
      join(process.cwd(), "src/app/(auth)/register/actions.ts"),
      "utf8",
    );

    expect(source).toContain("registerStudentUsuario(");
    expect(source).not.toMatch(
      /\bcreateUsuario\b|createStaffUsuario|insertAuditEvents|withCatalogWrite|accountCreatedEvent/,
    );
  });

  it("runs no guard and never reads the session", async () => {
    await expect(submit()).rejects.toThrow("REDIRECT:/");

    expect(mocks.getSession).not.toHaveBeenCalled();
    expect(mocks.requireUser).not.toHaveBeenCalled();
    expect(mocks.requireRole).not.toHaveBeenCalled();
    expect(mocks.requireUserAllowingPasswordChange).not.toHaveBeenCalled();
  });

  it("stores the CIF cleaned like the sign-in cleans it, with no lookup of it", async () => {
    await expect(submit({ cif: "1234-ZZZ" })).rejects.toThrow("REDIRECT:/");

    expect(mocks.registerStudentUsuario).toHaveBeenCalledWith(
      expect.objectContaining({ cif: "1234ZZZ" }),
    );
    // The only data read is the careers list and the email lookup;
    // `@/lib/data/users` exposes no CIF lookup here, so one would have thrown.
    expect(mocks.listCarreras).toHaveBeenCalledTimes(1);
  });

  it("answers a password mismatch without creating anything", async () => {
    await expect(
      submit({ confirmPassword: "different-pass" }),
    ).resolves.toEqual({ error: "errors.passwordMismatch" });

    expect(mocks.registerStudentUsuario).not.toHaveBeenCalled();
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
  });

  it("answers invalid input without creating anything", async () => {
    await expect(submit({ correo: "not-an-email" })).resolves.toEqual({
      error: "errors.invalid",
    });

    expect(mocks.registerStudentUsuario).not.toHaveBeenCalled();
  });

  it("answers an unknown career without creating anything", async () => {
    await expect(submit({ carreraId: "99" })).resolves.toEqual({
      error: "errors.invalidCarrera",
    });

    expect(mocks.listCarreras).toHaveBeenCalledTimes(1);
    expect(mocks.registerStudentUsuario).not.toHaveBeenCalled();
  });

  it("answers a duplicate login without opening a session", async () => {
    mocks.registerStudentUsuario.mockRejectedValue(
      Object.assign(new Error("unique violation"), { code: "23505" }),
    );

    await expect(submit()).resolves.toEqual({ error: "errors.duplicate" });

    expect(mocks.signSession).not.toHaveBeenCalled();
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
  });
});

// FE-26, FE-28, FE-22 (UX-21): the registration asks no "Usuario"; the Login is
// derived from the normalized email, and the email and the CIF are required.
describe("registerAction by email and CIF (FE-26, FE-28, FE-22)", () => {
  function nothingCreated() {
    expect(mocks.registerStudentUsuario).not.toHaveBeenCalled();
    expect(mocks.hashPassword).not.toHaveBeenCalled();
    expect(mocks.signSession).not.toHaveBeenCalled();
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  }

  it("derives the Login from the normalized email and stores the email normalized", async () => {
    await expect(submit({ correo: "  Ana.Perez@UNI.edu " })).rejects.toThrow(
      "REDIRECT:/",
    );

    expect(mocks.registerStudentUsuario).toHaveBeenCalledTimes(1);
    expect(mocks.registerStudentUsuario).toHaveBeenCalledWith(
      expect.objectContaining({
        login: "ana.perez@uni.edu",
        correo: "ana.perez@uni.edu",
      }),
    );
  });

  it("ignores a login posted by a hand-crafted request", async () => {
    await expect(submit({ login: "other" })).rejects.toThrow("REDIRECT:/");

    expect(mocks.registerStudentUsuario).toHaveBeenCalledWith(
      expect.objectContaining({ login: "nueva@example.test" }),
    );
    expect(mocks.signSession).toHaveBeenCalledWith(
      expect.objectContaining({ login: "nueva@example.test" }),
    );
  });

  it("issues the session as before: the derived Login, the role, no extra claim", async () => {
    await expect(submit()).rejects.toThrow("REDIRECT:/");

    expect(mocks.signSession).toHaveBeenCalledWith({
      sub: "41",
      login: "nueva@example.test",
      rol: "estudiante",
      nombre: "Nueva Cuenta",
    });
    expect(mocks.setSessionCookie).toHaveBeenCalledWith("signed-token");
  });

  it.each([
    ["the email is empty", { correo: "" }],
    ["the email is only spaces", { correo: "   " }],
    ["the CIF is empty", { cif: "" }],
    ["the CIF is only spaces", { cif: "   " }],
    ["both are empty", { correo: "", cif: "" }],
  ])("refuses the registration when %s and creates nothing", async (_l, o) => {
    await expect(submit(o)).resolves.toEqual({ error: "errors.invalid" });

    nothingCreated();
  });

  it.each([
    ["2201-0116", "22010116"],
    ["  2201 0116 ", "22010116"],
    ["22010116", "22010116"],
  ])("stores the posted CIF %j as %j (FE-26, FE-21)", async (typed, stored) => {
    await expect(submit({ cif: typed })).rejects.toThrow("REDIRECT:/");

    expect(mocks.registerStudentUsuario).toHaveBeenCalledTimes(1);
    expect(mocks.registerStudentUsuario).toHaveBeenCalledWith(
      expect.objectContaining({ cif: stored }),
    );
  });

  it.each([
    ["only hyphens", "---"],
    ["only spaces and hyphens", " - - "],
    ["21 characters once cleaned", "1111-1111-1111-1111-1111 1"],
    ["taken as an email by the sign-in", "2201@0116"],
  ])("refuses a CIF that is %s and creates nothing", async (_l, cif) => {
    await expect(submit({ cif })).resolves.toEqual({
      error: "errors.invalid",
    });

    nothingCreated();
  });

  it("refuses a form without the email or the CIF fields", async () => {
    const f = form();
    f.delete("correo");
    f.delete("cif");

    await expect(registerAction({ error: null }, f)).resolves.toEqual({
      error: "errors.invalid",
    });

    nothingCreated();
  });

  it("refuses an email equal ignoring case to an existing one and creates nothing", async () => {
    mocks.getUsuarioByCorreo.mockResolvedValue({
      id: 3,
      correo: "ana@uni.edu",
    });

    await expect(submit({ correo: "Ana@Uni.edu" })).resolves.toEqual({
      error: "errors.duplicate",
    });

    expect(mocks.getUsuarioByCorreo).toHaveBeenCalledWith("ana@uni.edu");
    nothingCreated();
  });

  it("answers a derived Login that is already taken with the duplicate error", async () => {
    mocks.registerStudentUsuario.mockRejectedValue(
      Object.assign(new Error("unique violation"), { code: "23505" }),
    );

    await expect(submit()).resolves.toEqual({ error: "errors.duplicate" });

    expect(mocks.registerStudentUsuario).toHaveBeenCalledTimes(1);
    expect(mocks.signSession).not.toHaveBeenCalled();
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("shows an email whose Login would exceed 60 characters as an email error", async () => {
    const correo = `${"a".repeat(53)}@uni.edu`;
    expect(correo).toHaveLength(61);

    await expect(submit({ correo })).resolves.toEqual({
      error: "errors.emailTooLong",
    });

    nothingCreated();
  });

  it("accepts an email that gives a Login of exactly 60 characters", async () => {
    const correo = `${"a".repeat(52)}@uni.edu`;
    expect(correo).toHaveLength(60);

    await expect(submit({ correo })).rejects.toThrow("REDIRECT:/");

    expect(mocks.registerStudentUsuario).toHaveBeenCalledWith(
      expect.objectContaining({ login: correo, correo }),
    );
  });

  it("looks the email up only after the form and the career are valid", async () => {
    await expect(submit({ carreraId: "99" })).resolves.toEqual({
      error: "errors.invalidCarrera",
    });
    await expect(
      submit({ confirmPassword: "different-pass" }),
    ).resolves.toEqual({ error: "errors.passwordMismatch" });

    expect(mocks.getUsuarioByCorreo).not.toHaveBeenCalled();
  });
});

// AEA-5, AEA-6, AEA-7: what the action does around the audited writer.
describe("registerAction hands the writer only what the server derives (AEA-5)", () => {
  it("never passes a posted rol, login, actorId or usuarioId to the writer", async () => {
    await expect(
      submit({
        rol: "administrador",
        login: "other",
        actorId: "1",
        usuarioId: "1",
      }),
    ).rejects.toThrow("REDIRECT:/");

    expect(mocks.registerStudentUsuario).toHaveBeenCalledTimes(1);
    expect(mocks.registerStudentUsuario).toHaveBeenCalledWith({
      login: "nueva@example.test",
      hashClave: "hashed",
      nombreCompleto: "Nueva Cuenta",
      correo: "nueva@example.test",
      telefono: null,
      cif: "9999NOTVERIFIED",
      carreraId: 2,
    });
  });

  it("calls the writer once, sets the session cookie and redirects to / outside the try", async () => {
    await expect(submit()).rejects.toThrow("REDIRECT:/");

    expect(mocks.registerStudentUsuario).toHaveBeenCalledTimes(1);
    expect(mocks.setSessionCookie).toHaveBeenCalledWith("signed-token");
    expect(mocks.redirect).toHaveBeenCalledTimes(1);
    expect(mocks.redirect).toHaveBeenCalledWith("/");
  });

  it.each([
    ["registration closed", { closed: true }, {}],
    ["a password mismatch", {}, { confirmPassword: "different-pass" }],
    ["invalid data", {}, { correo: "not-an-email" }],
    ["a career that does not exist", {}, { carreraId: "99" }],
    [
      "an email too long for a Login",
      {},
      { correo: `${"a".repeat(53)}@uni.edu` },
    ],
  ])("%s never calls the writer", async (_label, setup, overrides) => {
    if ("closed" in setup) mocks.env.REGISTRATION_OPEN = false;

    await submit(overrides);

    expect(mocks.registerStudentUsuario).not.toHaveBeenCalled();
    expect(mocks.insertAuditEvents).not.toHaveBeenCalled();
  });

  it.each(["ana@uni.edu", "Ana@Uni.edu", "ANA@UNI.EDU"])(
    "an existing email in any case (%s) never calls the writer",
    async (typed) => {
      mocks.getUsuarioByCorreo.mockResolvedValue({ id: 3 });

      await expect(submit({ correo: typed })).resolves.toEqual({
        error: "errors.duplicate",
      });

      expect(mocks.registerStudentUsuario).not.toHaveBeenCalled();
    },
  );
});

describe("registerAction failures: only a unique violation says duplicate (AEA-6)", () => {
  let logged: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logged = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    logged.mockRestore();
  });

  function nothingOpened() {
    expect(mocks.signSession).not.toHaveBeenCalled();
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  }

  it("shows duplicate for an own 23505 and logs nothing", async () => {
    mocks.registerStudentUsuario.mockRejectedValue(
      Object.assign(new Error("unique"), { code: "23505" }),
    );

    await expect(submit()).resolves.toEqual({ error: "errors.duplicate" });

    nothingOpened();
    expect(logged).not.toHaveBeenCalled();
  });

  it("shows duplicate for a 23505 on the cause (a wrapped driver error)", async () => {
    mocks.registerStudentUsuario.mockRejectedValue(
      new Error("Failed query", { cause: { code: "23505" } }),
    );

    await expect(submit()).resolves.toEqual({ error: "errors.duplicate" });

    nothingOpened();
    expect(logged).not.toHaveBeenCalled();
  });

  it.each([
    ["a plain error (such as a failed audit insert)", new Error("audit down")],
    [
      "another SQLSTATE",
      Object.assign(new Error("deadlock"), { code: "40P01" }),
    ],
    ["a thrown string", "boom"],
  ])(
    "shows the generic error for %s, with no session and no redirect",
    async (_l, failure) => {
      mocks.registerStudentUsuario.mockRejectedValue(failure);

      await expect(submit()).resolves.toEqual({ error: "errors.generic" });

      nothingOpened();
    },
  );

  it("logs one sanitised line: event, error name and SQLSTATE only", async () => {
    mocks.registerStudentUsuario.mockRejectedValue(
      Object.assign(new Error("secret nueva@example.test long-enough-pass"), {
        code: "40P01",
      }),
    );

    await submit();

    expect(logged).toHaveBeenCalledTimes(1);
    const [line] = logged.mock.calls[0] as [string];
    expect(JSON.parse(line)).toEqual({
      event: "usuario.register.failed",
      errorName: "Error",
      errorCode: "40P01",
    });
  });

  it("logs no error code when the failure has none, and the type name of a non-error", async () => {
    mocks.registerStudentUsuario.mockRejectedValue("boom");

    await submit();

    expect(logged).toHaveBeenCalledTimes(1);
    const [line] = logged.mock.calls[0] as [string];
    expect(JSON.parse(line)).toEqual({
      event: "usuario.register.failed",
      errorName: "string",
    });
  });

  it("holds no form value, password, hash or error message in the log line", async () => {
    mocks.registerStudentUsuario.mockRejectedValue(
      new Error(
        'insert failed for "nueva@example.test" Nueva Cuenta 9999NOTVERIFIED hashed',
      ),
    );

    await submit({ telefono: "8888-7777" });

    const text = JSON.stringify(logged.mock.calls);
    for (const secret of [
      "nueva@example.test",
      "Nueva Cuenta",
      "9999NOTVERIFIED",
      "8888-7777",
      "long-enough-pass",
      "hashed",
      "insert failed",
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it("rethrows RolDesconocidoError: neither message, no session, no redirect", async () => {
    mocks.registerStudentUsuario.mockRejectedValue(
      new RolDesconocidoError("estudiante"),
    );

    await expect(submit()).rejects.toBeInstanceOf(RolDesconocidoError);

    nothingOpened();
    expect(logged).not.toHaveBeenCalled();
  });
});

describe("auth.register.errors.generic exists in both locales (AEA-6)", () => {
  type Messages = { auth: { register: { errors: Record<string, string> } } };
  const read = (locale: string) =>
    JSON.parse(
      readFileSync(join(process.cwd(), "i18n", `${locale}.json`), "utf8"),
    ) as Messages;
  const es = read("es").auth.register.errors;
  const en = read("en").auth.register.errors;

  it("defines a non-empty generic message in es and en", () => {
    expect(es.generic).toEqual(expect.any(String));
    expect(es.generic.trim()).not.toBe("");
    expect(en.generic).toEqual(expect.any(String));
    expect(en.generic.trim()).not.toBe("");
  });

  it("does not say that the account, the email or the CIF exists, nor name a cause", () => {
    expect(es.generic).not.toBe(es.duplicate);
    expect(en.generic).not.toBe(en.duplicate);
    expect(es.generic).not.toMatch(/existe|registrad|duplic|cif|correo/i);
    expect(en.generic).not.toMatch(/exist|registered|duplicate|cif|email/i);
  });

  it("has the same error keys in es and en", () => {
    expect(Object.keys(es).toSorted()).toEqual(Object.keys(en).toSorted());
  });
});

// FE-32 (UX-22), pass at write: a session created by self-registration keeps the
// 8-hour duration. The page has no checkbox, and nothing posted can ask for more.
describe("registerAction session duration (FE-32)", () => {
  it("issues the 8-hour session: no claim and no keep flag", async () => {
    await expect(submit()).rejects.toThrow("REDIRECT:/");

    expect(signedPayload()).not.toHaveProperty("mantenerSesion");
    expect(mocks.setSessionCookie).toHaveBeenCalledTimes(1);
    expect(mocks.setSessionCookie.mock.calls[0]).toEqual(["signed-token"]);
  });

  it("ignores a mantener field posted by a hand-crafted request", async () => {
    await expect(submit({ mantener: "on" })).rejects.toThrow("REDIRECT:/");

    expect(signedPayload()).not.toHaveProperty("mantenerSesion");
    expect(mocks.setSessionCookie.mock.calls[0]).toEqual(["signed-token"]);
  });
});

/** The claims of the first signed session (the mock has no typed parameters). */
function signedPayload() {
  return (mocks.signSession.mock.calls as unknown[][])[0][0] as Record<
    string,
    unknown
  >;
}
