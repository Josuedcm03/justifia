"use server";

import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";

import { env } from "@/env";
import { setSessionCookie } from "@/lib/auth/cookies";
import { hashPassword } from "@/lib/auth/password";
import { signSession } from "@/lib/auth/session";
import { listCarreras } from "@/lib/data/carreras";
import { sqlStateOf } from "@/lib/data/catalog-write";
import { RolDesconocidoError } from "@/lib/data/roles";
import { getUsuarioByCorreo, registerStudentUsuario } from "@/lib/data/users";
import { deriveLogin } from "@/lib/import/normalize";
import { registroEstudianteSchema } from "@/lib/validations/users";

export type RegisterState = { error: string | null };

/** SQLSTATE `unique_violation`: the email, the Login or the CIF is taken. */
const UNIQUE_VIOLATION = "23505";

/**
 * One sanitised line for a failure of the registration that is not a unique
 * violation, which includes a failed audit insert: error name and SQLSTATE
 * only. No form value, message, query or parameter ever reaches the line, and
 * there is no actor to name (AEA-6).
 */
function logRegisterFailure(error: unknown): void {
  const errorCode = sqlStateOf(error);
  console.error(
    JSON.stringify({
      event: "usuario.register.failed",
      errorName: error instanceof Error ? error.name : typeof error,
      ...(errorCode === undefined ? {} : { errorCode }),
    }),
  );
}

export async function registerAction(
  _prev: RegisterState,
  formData: FormData,
): Promise<RegisterState> {
  const t = await getTranslations("auth.register");

  // The real control behind REGISTRATION_OPEN: refuse before reading the form
  // or the database, so a closed switch can never create an account.
  if (!env.REGISTRATION_OPEN) {
    return { error: t("errors.closed") };
  }

  if (formData.get("password") !== formData.get("confirmPassword")) {
    return { error: t("errors.passwordMismatch") };
  }

  const parsed = registroEstudianteSchema.safeParse({
    password: formData.get("password"),
    nombreCompleto: formData.get("nombreCompleto"),
    correo: formData.get("correo"),
    telefono: formData.get("telefono"),
    cif: formData.get("cif"),
    carreraId: formData.get("carreraId"),
  });
  if (!parsed.success) {
    return { error: t("errors.invalid") };
  }

  const carreras = await listCarreras();
  const carreraExiste = carreras.some((c) => c.id === parsed.data.carreraId);
  if (!carreraExiste) {
    return { error: t("errors.invalidCarrera") };
  }

  // The Login is derived from the normalized email, never taken from the
  // request (FE-26); a Login over its column limit is shown as an email error
  // and never truncated or suffixed.
  const derived = deriveLogin(parsed.data.correo);
  if ("error" in derived) {
    return { error: t("errors.emailTooLong") };
  }

  // Correo is UNIQUE only case-sensitively and legacy rows may be mixed-case,
  // so an email equal to an existing one ignoring case is refused here (FE-22)
  // before anything is hashed or written.
  if (await getUsuarioByCorreo(parsed.data.correo)) {
    return { error: t("errors.duplicate") };
  }

  const hashClave = await hashPassword(parsed.data.password);

  let userId: number;
  try {
    // The writer fixes the role and takes the audit actor from the inserted
    // row: nothing of the request decides either (AEA-5).
    const nuevo = await registerStudentUsuario({
      login: derived.login,
      hashClave,
      nombreCompleto: parsed.data.nombreCompleto,
      correo: parsed.data.correo,
      telefono: parsed.data.telefono ?? null,
      cif: parsed.data.cif,
      carreraId: parsed.data.carreraId,
    });
    userId = nuevo.id;
  } catch (err) {
    // A missing role is a configuration fault, not a user error: it surfaces
    // as an unexpected server error. Only a unique violation is a duplicate;
    // anything else (a failed audit insert included) is logged and shown as
    // the generic error. The redirect below stays outside the try, so its
    // NEXT_REDIRECT is never caught here.
    if (err instanceof RolDesconocidoError) throw err;
    if (sqlStateOf(err) === UNIQUE_VIOLATION) {
      return { error: t("errors.duplicate") };
    }
    logRegisterFailure(err);
    return { error: t("errors.generic") };
  }

  const token = await signSession({
    sub: String(userId),
    login: derived.login,
    rol: "estudiante",
    nombre: parsed.data.nombreCompleto,
  });
  await setSessionCookie(token);

  redirect("/");
}
