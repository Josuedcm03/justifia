import { describe, expect, it } from "vitest";

import type {
  AsignaturaActiveResult,
  AsignaturaWriteResult,
  DocenteActiveResult,
  DocenteWriteResult,
  GrupoActiveResult,
  GrupoWriteResult,
} from "../catalog/types";
import { encodeDias } from "../catalog/dias";
import type { EntityCounts, ImportSummary } from "../import/types";
import { DOCUMENT_DATA_FIELDS } from "../document-data/types";
import type { DocumentDataField } from "../document-data/types";
import type { DropResult, EnrollResult } from "../enrollment/types";
import { changedFields } from "./diff";
import {
  accountActiveChangedEvent,
  accountCancelledEvent,
  accountCreatedEvent,
  accountUpdatedEvent,
  asignaturaActiveChangedEvent,
  asignaturaCreatedEvent,
  asignaturaUpdatedEvent,
  asignaturaWriteEvents,
  buildAuditEvents,
  docenteWriteEvents,
  documentAttachedEvent,
  documentDataRecordedEvent,
  documentDownloadedEvent,
  documentRejectedEvent,
  documentRemovedEvent,
  documentoFormatoEspecialEvent,
  documentoRetiradoEvent,
  enrollmentWriteEvents,
  escalamientoColaConsultadaEvent,
  escalamientoNotificacionBloqueadaEvent,
  escalamientoNotificacionEnviadaEvent,
  escalamientoNotificacionFallidaEvent,
  escalamientoNotificacionReenviadaEvent,
  grupoActiveChangedEvent,
  grupoCreatedEvent,
  grupoUpdatedEvent,
  grupoWriteEvents,
  importAppliedEvent,
  inscripcionEstudiantesConsultadaEvent,
  inscripcionEvent,
  inscripcionListaConsultadaEvent,
  MANUAL_ORIGIN,
  parameterChangedEvent,
  parameterWriteEvents,
  REGISTRATION_ORIGIN,
  remisionBloqueadaEvent,
  remisionCreadaEvent,
  remisionEnviadaEvent,
  remisionFallidaEvent,
  remisionReenviadaEvent,
  solicitudColaConsultadaEvent,
  solicitudConsultadaEvent,
  solicitudCorregidaEvent,
  solicitudDecididaEvent,
  solicitudEscaladaEvent,
  solicitudEscalamientoResueltoEvent,
  solicitudPresentadaEvent,
  solicitudRankingConsultadoEvent,
  solicitudReporteConsultadoEvent,
  solicitudReporteDescargadoEvent,
  solicitudReporteInasistenciasEvent,
  type TouchedAccount,
} from "./events";
import {
  AUDIT_ACTIONS,
  AUDITABLE_ASIGNATURA_FIELDS,
  AUDITABLE_USER_FIELDS,
} from "./types";
import type { AuditEvent } from "./types";

function zeroCounts(): EntityCounts {
  return { create: 0, update: 0, unchanged: 0, deactivate: 0, error: 0 };
}

function makeSummary(overrides: Partial<ImportSummary> = {}): ImportSummary {
  return {
    actor: "secretaria@uam.edu",
    at: "2026-06-01T00:00:00.000Z",
    fileSha256: "a".repeat(64),
    counts: {
      Asignatura: zeroCounts(),
      Usuario: zeroCounts(),
      Grupo: zeroCounts(),
    },
    accountsCreated: 0,
    accountsUpdated: 0,
    asignaturasReactivated: 0,
    manualGruposDeactivated: 0,
    ...overrides,
  };
}

describe("importAppliedEvent", () => {
  it("builds the import-level event with no actor/at on the payload", () => {
    const summary = makeSummary({
      accountsCreated: 2,
      accountsUpdated: 1,
      asignaturasReactivated: 2,
      manualGruposDeactivated: 3,
    });
    const event = importAppliedEvent(summary);

    expect(event.accion).toBe("catalogo.importacion.aplicada");
    expect(event.entidadTipo).toBe("Importacion");
    expect(event.entidadId).toBeNull();
    expect(event.datos).toEqual({
      archivoSha256: summary.fileSha256,
      conteos: summary.counts,
      cuentasCreadas: 2,
      cuentasActualizadas: 1,
      asignaturasReactivadas: 2,
      gruposManualesDesactivados: 3,
    });
    expect("actor" in event.datos).toBe(false);
    expect("at" in event.datos).toBe(false);
  });

  it("carries the two losing-side counts as zero when nothing applies", () => {
    const event = importAppliedEvent(makeSummary());
    expect(event.datos).toMatchObject({
      asignaturasReactivadas: 0,
      gruposManualesDesactivados: 0,
    });
  });

  it("holds counts only: no Codigo, cell content or credential key (CEI-AUD, AL-PAY)", () => {
    const event = importAppliedEvent(
      makeSummary({ asignaturasReactivated: 1, manualGruposDeactivated: 1 }),
    );
    expect(Object.keys(event.datos).toSorted()).toEqual(
      [
        "archivoSha256",
        "asignaturasReactivadas",
        "conteos",
        "cuentasActualizadas",
        "cuentasCreadas",
        "gruposManualesDesactivados",
      ].toSorted(),
    );
    expect(JSON.stringify(event.datos)).not.toMatch(
      /clave|password|hash|codigo|nombre|correo/i,
    );
  });
});

describe("accountCreatedEvent", () => {
  it("carries the real id, rol, origen and the import hash", () => {
    const event = accountCreatedEvent({
      usuarioId: 42,
      rol: "docente",
      origin: { origen: "importacion", importacionSha256: "b".repeat(64) },
    });
    expect(event.accion).toBe("usuario.creado");
    expect(event.entidadTipo).toBe("Usuario");
    expect(event.entidadId).toBe(42);
    expect(event.datos).toEqual({
      campos: [...AUDITABLE_USER_FIELDS],
      rol: "docente",
      origen: "importacion",
      importacionSha256: "b".repeat(64),
    });
  });

  it("a manual creation carries the role and the manual origin, and no digest (DM-AUD-3)", () => {
    const event = accountCreatedEvent({
      usuarioId: 43,
      rol: "coordinacion",
      origin: MANUAL_ORIGIN,
    });
    expect(event.accion).toBe("usuario.creado");
    expect(event.entidadTipo).toBe("Usuario");
    expect(event.entidadId).toBe(43);
    expect(event.datos).toEqual({
      campos: [...AUDITABLE_USER_FIELDS],
      rol: "coordinacion",
      origen: "manual",
    });
    expect("importacionSha256" in event.datos).toBe(false);
  });

  it("a self-registration carries the student role and the registro origin, field names only (AEA-7)", () => {
    const event = accountCreatedEvent({
      usuarioId: 44,
      rol: "estudiante",
      origin: REGISTRATION_ORIGIN,
    });
    expect(event.accion).toBe("usuario.creado");
    expect(event.entidadTipo).toBe("Usuario");
    expect(event.entidadId).toBe(44);
    expect(event.datos).toEqual({
      campos: [...AUDITABLE_USER_FIELDS],
      rol: "estudiante",
      origen: "registro",
    });
    expect(Object.keys(event.datos).toSorted()).toEqual([
      "campos",
      "origen",
      "rol",
    ]);
    expect("importacionSha256" in event.datos).toBe(false);
  });

  it("REGISTRATION_ORIGIN is the bare registro discriminator", () => {
    expect(REGISTRATION_ORIGIN).toEqual({ origen: "registro" });
  });

  it("the manual and import payloads are unchanged key for key", () => {
    const manual = accountCreatedEvent({
      usuarioId: 45,
      rol: "docente",
      origin: MANUAL_ORIGIN,
    });
    const imported = accountCreatedEvent({
      usuarioId: 46,
      rol: "docente",
      origin: { origen: "importacion", importacionSha256: "f".repeat(64) },
    });
    expect(Object.keys(manual.datos).toSorted()).toEqual([
      "campos",
      "origen",
      "rol",
    ]);
    expect(manual.datos).toMatchObject({ origen: "manual" });
    expect(Object.keys(imported.datos).toSorted()).toEqual([
      "campos",
      "importacionSha256",
      "origen",
      "rol",
    ]);
    expect(imported.datos).toMatchObject({ origen: "importacion" });
  });
});

describe("`registro` is closed to every other action (audit-log)", () => {
  it("accountUpdatedEvent cannot be asked to carry registro", () => {
    const event = accountUpdatedEvent({
      usuarioId: 1,
      rol: "docente",
      campos: ["correo"],
      // @ts-expect-error - registro is admitted by usuario.creado only.
      origin: { origen: "registro" },
    });
    expect(event.accion).toBe("usuario.actualizado");
  });

  it("accountActiveChangedEvent cannot be asked to carry registro", () => {
    const event = accountActiveChangedEvent({
      usuarioId: 1,
      rol: "docente",
      activo: false,
      // @ts-expect-error - registro is admitted by usuario.creado only.
      origin: { origen: "registro" },
    });
    expect(event.accion).toBe("usuario.desactivado");
  });

  it("a catalog builder cannot be asked to carry registro", () => {
    const event = asignaturaCreatedEvent({
      asignaturaId: 1,
      // @ts-expect-error - registro is admitted by usuario.creado only.
      origin: { origen: "registro" },
    });
    expect(event.accion).toBe("asignatura.creada");
  });
});

describe("accountUpdatedEvent", () => {
  it("lists only the changed fields, and only AUDITABLE_USER_FIELDS", () => {
    const event = accountUpdatedEvent({
      usuarioId: 7,
      rol: "docente",
      campos: ["nombreCompleto", "telefono"],
      origin: { origen: "importacion", importacionSha256: "c".repeat(64) },
    });
    expect(event.accion).toBe("usuario.actualizado");
    if (event.accion !== "usuario.actualizado")
      throw new Error("expected usuario.actualizado");
    expect(event.datos.campos).toEqual(["nombreCompleto", "telefono"]);
    for (const field of event.datos.campos) {
      expect(AUDITABLE_USER_FIELDS).toContain(field);
    }
  });

  it("the import payload keeps its four keys, equal key by key", () => {
    const event = accountUpdatedEvent({
      usuarioId: 7,
      rol: "docente",
      campos: ["nombreCompleto"],
      origin: { origen: "importacion", importacionSha256: "c".repeat(64) },
    });
    expect(event.datos).toEqual({
      campos: ["nombreCompleto"],
      rol: "docente",
      origen: "importacion",
      importacionSha256: "c".repeat(64),
    });
    expect(Object.keys(event.datos).toSorted()).toEqual([
      "campos",
      "importacionSha256",
      "origen",
      "rol",
    ]);
  });

  it("a manual edit names the fields and the role, with the manual origin and no digest (DM-AUD-3)", () => {
    const event = accountUpdatedEvent({
      usuarioId: 8,
      rol: "docente",
      campos: ["correo", "telefono"],
      origin: MANUAL_ORIGIN,
    });
    expect(event.datos).toEqual({
      campos: ["correo", "telefono"],
      rol: "docente",
      origen: "manual",
    });
    expect("importacionSha256" in event.datos).toBe(false);
  });

  it("a cleared phone is reported as the field telefono, with no value (DM-AUD-3)", () => {
    const campos = changedFields(
      ["nombreCompleto", "correo", "telefono"],
      { nombreCompleto: "Ana", correo: "ana@uni.edu", telefono: "555-0100" },
      { nombreCompleto: "Ana", correo: "ana@uni.edu", telefono: null },
    );
    expect(campos).toEqual(["telefono"]);
    const event = accountUpdatedEvent({
      usuarioId: 8,
      rol: "docente",
      campos,
      origin: MANUAL_ORIGIN,
    });
    expect(event.datos).toEqual({
      campos: ["telefono"],
      rol: "docente",
      origen: "manual",
    });
    expect(JSON.stringify(event.datos)).not.toContain("555");
  });
});

describe("accountActiveChangedEvent (DM-AUD-1, DM-AUD-3)", () => {
  it.each([
    [false, "usuario.desactivado"],
    [true, "usuario.reactivado"],
  ] as const)(
    "activo %s is %s on the Usuario, field activo, role docente",
    (activo, accion) => {
      const event = accountActiveChangedEvent({
        usuarioId: 9,
        rol: "docente",
        activo,
        origin: MANUAL_ORIGIN,
      });
      expect(event.accion).toBe(accion);
      expect(event.entidadTipo).toBe("Usuario");
      expect(event.entidadId).toBe(9);
      expect(event.datos).toEqual({
        campos: ["activo"],
        rol: "docente",
        origen: "manual",
      });
    },
  );
});

describe("buildAuditEvents", () => {
  it("emits exactly 1 import event + 1 per created/updated account, and 0 for unchanged", () => {
    const summary = makeSummary({ accountsCreated: 1, accountsUpdated: 1 });
    const touched: TouchedAccount[] = [
      { usuarioId: 1, rol: "docente", kind: "creado", campos: [] },
      {
        usuarioId: 2,
        rol: "docente",
        kind: "actualizado",
        campos: ["telefono"],
      },
    ];
    const events = buildAuditEvents(summary, touched);
    expect(events).toHaveLength(3);
    expect(events[0].accion).toBe("catalogo.importacion.aplicada");
    expect(events[1].accion).toBe("usuario.creado");
    expect(events[2].accion).toBe("usuario.actualizado");
  });

  it("a re-import with everything unchanged yields exactly one event", () => {
    const events = buildAuditEvents(makeSummary(), []);
    expect(events).toHaveLength(1);
    expect(events[0].accion).toBe("catalogo.importacion.aplicada");
  });

  it("entidadId is null only for the Importacion event", () => {
    const events = buildAuditEvents(makeSummary(), [
      { usuarioId: 5, rol: "docente", kind: "creado", campos: [] },
    ]);
    for (const event of events) {
      if (event.entidadTipo === "Importacion") {
        expect(event.entidadId).toBeNull();
      } else {
        expect(event.entidadId).not.toBeNull();
      }
    }
  });

  it("no event carries actorId or ocurridoEn", () => {
    const events = buildAuditEvents(makeSummary(), [
      {
        usuarioId: 5,
        rol: "docente",
        kind: "actualizado",
        campos: ["telefono"],
      },
    ]);
    for (const event of events) {
      expect("actorId" in event).toBe(false);
      expect("ocurridoEn" in event).toBe(false);
    }
  });

  it("every action code is one of AUDIT_ACTIONS", () => {
    const events = buildAuditEvents(makeSummary(), [
      { usuarioId: 5, rol: "docente", kind: "creado", campos: [] },
      { usuarioId: 6, rol: "docente", kind: "actualizado", campos: ["cif"] },
    ]);
    for (const event of events) {
      expect(AUDIT_ACTIONS).toContain(event.accion);
    }
  });

  it("importacionSha256 propagates from summary.fileSha256, not re-derived", () => {
    const summary = makeSummary({ fileSha256: "d".repeat(64) });
    const events = buildAuditEvents(summary, [
      { usuarioId: 5, rol: "docente", kind: "creado", campos: [] },
    ]);
    const accountEvent = events[1];
    if (accountEvent.accion !== "usuario.creado")
      throw new Error("expected usuario.creado");
    expect(accountEvent.datos).toMatchObject({
      origen: "importacion",
      importacionSha256: "d".repeat(64),
    });
  });
});

describe("AUDITABLE_USER_FIELDS includes facultadId (SR-16)", () => {
  it("lists facultadId, so an account creation reports it as a field", () => {
    expect(AUDITABLE_USER_FIELDS).toContain("facultadId");
  });

  it("reports facultadId in the created-account payload, as a name only", () => {
    const event = accountCreatedEvent({
      usuarioId: 9,
      rol: "secretaria",
      origin: { origen: "importacion", importacionSha256: "e".repeat(64) },
    });
    if (event.accion !== "usuario.creado")
      throw new Error("expected usuario.creado");
    expect(event.datos.campos).toContain("facultadId");
    expect(JSON.stringify(event.datos)).not.toMatch(/facultadId"\s*:/);
  });
});

describe("AUDITABLE_USER_FIELDS excludes credentials", () => {
  it("never contains login or hashClave", () => {
    expect(AUDITABLE_USER_FIELDS).not.toContain("login");
    expect(AUDITABLE_USER_FIELDS).not.toContain("hashClave");
  });
});

describe("credential-leak pins (decision 22)", () => {
  it("rejects a `clave` key on an updated-account payload literal at compile time", () => {
    const event = accountUpdatedEvent({
      usuarioId: 1,
      rol: "docente",
      campos: ["nombreCompleto"],
      origin: { origen: "importacion", importacionSha256: "e".repeat(64) },
      // @ts-expect-error — `clave` is not a member of UserChangedPayload; a
      // credential can never be smuggled onto an update event's `datos`.
      clave: "should-not-typecheck",
    });
    expect(event).toBeDefined();
  });

  it("rejects a TemporaryCredential passed where a builder expects ids/enums", () => {
    const credential = { login: "a@b.c", nombreCompleto: "A", clave: "secret" };
    // @ts-expect-error — a TemporaryCredential is not assignable to
    // accountCreatedEvent's argument type: no builder accepts a credential.
    const event = accountCreatedEvent(credential);
    expect(event).toBeDefined();
  });

  it("no built payload's key set (recursively) intersects a forbidden-key list, across the fixture matrix", () => {
    const forbidden = ["clave", "password", "hash", "hashClave"];
    const summary = makeSummary({ accountsCreated: 1, accountsUpdated: 1 });
    const matrices: TouchedAccount[][] = [
      [],
      [{ usuarioId: 1, rol: "docente", kind: "creado", campos: [] }],
      [
        {
          usuarioId: 2,
          rol: "docente",
          kind: "actualizado",
          campos: ["telefono"],
        },
      ],
      [
        { usuarioId: 1, rol: "docente", kind: "creado", campos: [] },
        {
          usuarioId: 2,
          rol: "docente",
          kind: "actualizado",
          campos: ["cif", "carreraId"],
        },
      ],
    ];

    function sweep(value: unknown): void {
      if (value === null || typeof value !== "object") return;
      for (const [key, nested] of Object.entries(value)) {
        expect(forbidden).not.toContain(key);
        sweep(nested);
      }
    }

    for (const touched of matrices) {
      for (const event of buildAuditEvents(summary, touched)) {
        sweep(event);
      }
    }
  });
});

describe("document events (justification-intake D13, D14)", () => {
  it("documentAttachedEvent targets DocumentoRespaldo and carries only ids, type and size", () => {
    expect(
      documentAttachedEvent({
        documentoId: 11,
        solicitudId: 4,
        tipo: "pdf",
        tamanoBytes: 2048,
      }),
    ).toEqual({
      accion: "documento.adjuntado",
      entidadTipo: "DocumentoRespaldo",
      entidadId: 11,
      datos: { solicitudId: 4, tipo: "pdf", tamanoBytes: 2048 },
    });
  });

  it("documentRejectedEvent targets the draft (Solicitud) and carries the reason code", () => {
    expect(
      documentRejectedEvent({
        solicitudId: 4,
        reason: "unsupported_format",
      }),
    ).toEqual({
      accion: "documento.rechazado",
      entidadTipo: "Solicitud",
      entidadId: 4,
      datos: { reason: "unsupported_format" },
    });
  });

  it("documentRemovedEvent targets DocumentoRespaldo", () => {
    expect(documentRemovedEvent({ documentoId: 11, solicitudId: 4 })).toEqual({
      accion: "documento.eliminado",
      entidadTipo: "DocumentoRespaldo",
      entidadId: 11,
      datos: { solicitudId: 4 },
    });
  });

  it("documentDownloadedEvent targets DocumentoRespaldo with request id, type and mode", () => {
    expect(
      documentDownloadedEvent({
        documentoId: 11,
        solicitudId: 4,
        tipo: "png",
        modo: "descarga",
      }),
    ).toEqual({
      accion: "documento.descargado",
      entidadTipo: "DocumentoRespaldo",
      entidadId: 11,
      datos: { solicitudId: 4, tipo: "png", modo: "descarga" },
    });
    expect(
      documentDownloadedEvent({
        documentoId: 12,
        solicitudId: 5,
        tipo: "pdf",
        modo: "ver",
      }).datos,
    ).toEqual({ solicitudId: 5, tipo: "pdf", modo: "ver" });
  });

  it("every document action code is registered in AUDIT_ACTIONS", () => {
    for (const accion of [
      "documento.adjuntado",
      "documento.rechazado",
      "documento.eliminado",
      "documento.descargado",
    ]) {
      expect(AUDIT_ACTIONS).toContain(accion);
    }
  });

  it("no payload contains a file name, location or URL key", () => {
    const payloads = [
      documentAttachedEvent({
        documentoId: 1,
        solicitudId: 2,
        tipo: "jpeg",
        tamanoBytes: 5,
      }),
      documentRejectedEvent({ solicitudId: 2, reason: "too_large" }),
      documentRemovedEvent({ documentoId: 1, solicitudId: 2 }),
      documentDownloadedEvent({
        documentoId: 1,
        solicitudId: 2,
        tipo: "pdf",
        modo: "ver",
      }),
    ].map((e) => JSON.stringify(e.datos));
    for (const json of payloads) {
      expect(json).not.toMatch(/nombre|pathname|url|http|token/i);
    }
  });
});

describe("manual catalog event builders (AL-SET, AL-PAY)", () => {
  const SHA = "f".repeat(64);

  it("exposes the manual origin as a digest-free constant", () => {
    expect(MANUAL_ORIGIN).toEqual({ origen: "manual" });
  });

  describe("Asignatura", () => {
    it("created: asignatura.creada, numeric id, full closed field list", () => {
      const event = asignaturaCreatedEvent({
        asignaturaId: 11,
        origin: MANUAL_ORIGIN,
      });
      expect(event.accion).toBe("asignatura.creada");
      expect(event.entidadTipo).toBe("Asignatura");
      expect(event.entidadId).toBe(11);
      expect(event.datos).toEqual({
        origen: "manual",
        campos: [...AUDITABLE_ASIGNATURA_FIELDS],
      });
    });

    it("updated: asignatura.actualizada lists exactly the given names", () => {
      const event = asignaturaUpdatedEvent({
        asignaturaId: 12,
        campos: ["nombre", "horasTotales"],
        origin: MANUAL_ORIGIN,
      });
      expect(event.accion).toBe("asignatura.actualizada");
      expect(event.entidadTipo).toBe("Asignatura");
      expect(event.entidadId).toBe(12);
      expect(event.datos).toEqual({
        origen: "manual",
        campos: ["nombre", "horasTotales"],
      });
    });

    it.each([
      [true, "asignatura.reactivada"],
      [false, "asignatura.desactivada"],
    ] as const)(
      "activeChanged(%s) -> %s with campos [activo]",
      (activo, accion) => {
        const event = asignaturaActiveChangedEvent({
          asignaturaId: 13,
          activo,
          origin: MANUAL_ORIGIN,
        });
        expect(event.accion).toBe(accion);
        expect(event.entidadTipo).toBe("Asignatura");
        expect(event.entidadId).toBe(13);
        expect(event.datos).toEqual({ origen: "manual", campos: ["activo"] });
      },
    );

    it("carries the import digest only for the importacion origin", () => {
      const event = asignaturaActiveChangedEvent({
        asignaturaId: 14,
        activo: true,
        origin: { origen: "importacion", importacionSha256: SHA },
      });
      expect(event.datos).toEqual({
        origen: "importacion",
        importacionSha256: SHA,
        campos: ["activo"],
      });
    });
  });

  describe("Grupo", () => {
    it("created: grupo.creado, numeric id, full closed field list", () => {
      const event = grupoCreatedEvent({ grupoId: 21, origin: MANUAL_ORIGIN });
      expect(event.accion).toBe("grupo.creado");
      expect(event.entidadTipo).toBe("Grupo");
      expect(event.entidadId).toBe(21);
      expect(event.datos).toEqual({
        origen: "manual",
        campos: [
          "asignaturaId",
          "periodo",
          "numeroGrupo",
          "docenteId",
          "activo",
          "origen",
          "dias",
        ],
      });
    });

    describe("days-only and docente edits (AL-PAY, CM-GRP-6)", () => {
      const FIELDS = ["docenteId", "dias"] as const;
      const monday = encodeDias(["lunes"]);
      const mondayWednesday = encodeDias(["lunes", "miercoles"]);

      function updateFor(
        before: { docenteId: number; dias: number },
        after: { docenteId: number; dias: number },
      ) {
        return changedFields([...FIELDS], before, after);
      }

      it("a days-only change names dias and no day", () => {
        const campos = updateFor(
          { docenteId: 4, dias: monday },
          { docenteId: 4, dias: mondayWednesday },
        );
        const event = grupoUpdatedEvent({
          grupoId: 24,
          campos,
          origin: MANUAL_ORIGIN,
        });
        expect(event.datos).toEqual({ campos: ["dias"], origen: "manual" });
      });

      it("a change of both names docenteId then dias", () => {
        const campos = updateFor(
          { docenteId: 4, dias: monday },
          { docenteId: 5, dias: mondayWednesday },
        );
        expect(campos).toEqual(["docenteId", "dias"]);
        const event = grupoUpdatedEvent({
          grupoId: 24,
          campos,
          origin: MANUAL_ORIGIN,
        });
        expect(event.datos).toEqual({
          campos: ["docenteId", "dias"],
          origen: "manual",
        });
      });

      it("a docente-only change names docenteId and not dias", () => {
        const campos = updateFor(
          { docenteId: 4, dias: monday },
          { docenteId: 5, dias: monday },
        );
        expect(campos).toEqual(["docenteId"]);
      });

      it("selecting the same set again, in another order, reports no field", () => {
        const campos = updateFor(
          { docenteId: 4, dias: encodeDias(["lunes", "miercoles"]) },
          { docenteId: 4, dias: encodeDias(["miercoles", "lunes", "lunes"]) },
        );
        expect(campos).toEqual([]);
        expect(grupoWriteEvents({ kind: "unchanged", id: 24 })).toEqual([]);
      });
    });

    it("updated: grupo.actualizado lists exactly the given names", () => {
      const event = grupoUpdatedEvent({
        grupoId: 22,
        campos: ["docenteId"],
        origin: MANUAL_ORIGIN,
      });
      expect(event.accion).toBe("grupo.actualizado");
      expect(event.entidadTipo).toBe("Grupo");
      expect(event.entidadId).toBe(22);
      expect(event.datos).toEqual({ origen: "manual", campos: ["docenteId"] });
    });

    it.each([
      [true, "grupo.reactivado"],
      [false, "grupo.desactivado"],
    ] as const)(
      "activeChanged(%s) -> %s with campos [activo]",
      (activo, accion) => {
        const event = grupoActiveChangedEvent({
          grupoId: 23,
          activo,
          origin: MANUAL_ORIGIN,
        });
        expect(event.accion).toBe(accion);
        expect(event.entidadTipo).toBe("Grupo");
        expect(event.entidadId).toBe(23);
        expect(event.datos).toEqual({ origen: "manual", campos: ["activo"] });
      },
    );
  });

  it("every new action code is one of AUDIT_ACTIONS", () => {
    const events = [
      asignaturaCreatedEvent({ asignaturaId: 1, origin: MANUAL_ORIGIN }),
      asignaturaUpdatedEvent({
        asignaturaId: 1,
        campos: ["nombre"],
        origin: MANUAL_ORIGIN,
      }),
      asignaturaActiveChangedEvent({
        asignaturaId: 1,
        activo: false,
        origin: MANUAL_ORIGIN,
      }),
      asignaturaActiveChangedEvent({
        asignaturaId: 1,
        activo: true,
        origin: MANUAL_ORIGIN,
      }),
      grupoCreatedEvent({ grupoId: 1, origin: MANUAL_ORIGIN }),
      grupoUpdatedEvent({
        grupoId: 1,
        campos: ["docenteId"],
        origin: MANUAL_ORIGIN,
      }),
      grupoActiveChangedEvent({
        grupoId: 1,
        activo: false,
        origin: MANUAL_ORIGIN,
      }),
      grupoActiveChangedEvent({
        grupoId: 1,
        activo: true,
        origin: MANUAL_ORIGIN,
      }),
    ];
    for (const event of events) {
      expect(AUDIT_ACTIONS).toContain(event.accion);
      expect("actorId" in event).toBe(false);
      expect("ocurridoEn" in event).toBe(false);
    }
  });

  it("a manual origin cannot carry importacionSha256 (compile-time pin)", () => {
    const event = asignaturaCreatedEvent({
      asignaturaId: 1,
      // @ts-expect-error - the manual variant has no digest field at all.
      origin: { origen: "manual", importacionSha256: SHA },
    });
    expect(event).toBeDefined();
  });

  it("payloads hold field names only: forbidden-key and value sweep over every builder", () => {
    const forbiddenKeys = [
      "clave",
      "password",
      "hash",
      "hashClave",
      "nombre",
      "correo",
      "codigo",
      "periodo",
      "numeroGrupo",
      "importacionSha256",
      "dias",
    ];
    // Sentinel values a builder must never be able to echo: none of these can
    // even be passed in (ids, booleans and closed names are the only inputs).
    // The day sentinels are two masks (Mon+Wed+Fri+Sun, Tue+Thu+Sat), a day
    // code, its display form and a count of days (AL-PAY).
    const sentinels = [
      "SENTINEL-NOMBRE",
      "SENTINEL-CORREO",
      "2026-I",
      "G-77",
      String(encodeDias(["lunes", "miercoles", "viernes", "domingo"])),
      String(encodeDias(["martes", "jueves", "sabado"])),
      "lunes",
      "Lunes",
      "4 days",
    ];

    const events = [
      asignaturaCreatedEvent({ asignaturaId: 7, origin: MANUAL_ORIGIN }),
      asignaturaUpdatedEvent({
        asignaturaId: 7,
        campos: ["nombre", "horasTotales"],
        origin: MANUAL_ORIGIN,
      }),
      asignaturaActiveChangedEvent({
        asignaturaId: 7,
        activo: false,
        origin: MANUAL_ORIGIN,
      }),
      grupoCreatedEvent({ grupoId: 8, origin: MANUAL_ORIGIN }),
      grupoUpdatedEvent({
        grupoId: 8,
        campos: ["docenteId"],
        origin: MANUAL_ORIGIN,
      }),
      grupoUpdatedEvent({
        grupoId: 8,
        campos: ["docenteId", "dias"],
        origin: MANUAL_ORIGIN,
      }),
      grupoActiveChangedEvent({
        grupoId: 8,
        activo: true,
        origin: MANUAL_ORIGIN,
      }),
    ];

    function sweep(value: unknown): void {
      if (value === null || typeof value !== "object") return;
      for (const [key, nested] of Object.entries(value)) {
        expect(forbiddenKeys).not.toContain(key);
        sweep(nested);
      }
    }

    for (const event of events) {
      // `campos` entries are field NAMES (strings in an array), never keys.
      sweep(event.datos);
      const serialised = JSON.stringify(event.datos);
      for (const sentinel of sentinels) {
        expect(serialised).not.toContain(sentinel);
      }
      expect(Object.keys(event.datos).sort()).toEqual(["campos", "origen"]);
    }
  });
});

describe("solicitudPresentadaEvent (justification-intake RNF-06, RNF-02)", () => {
  it("targets the Solicitud and carries counts and the consent version (RC-7)", () => {
    expect(
      solicitudPresentadaEvent({
        solicitudId: 4,
        asignaturas: 2,
        documentos: 3,
        consentimientoVersion: "2026-10-20",
      }),
    ).toEqual({
      accion: "solicitud.presentada",
      entidadTipo: "Solicitud",
      entidadId: 4,
      datos: {
        asignaturas: 2,
        documentos: 3,
        consentimientoVersion: "2026-10-20",
      },
    });
  });

  it("carries the version it is given, never a constant of its own", () => {
    expect(
      solicitudPresentadaEvent({
        solicitudId: 5,
        asignaturas: 1,
        documentos: 1,
        consentimientoVersion: "2027-01-15",
      }).datos,
    ).toMatchObject({ consentimientoVersion: "2027-01-15" });
  });

  it("holds neither the consent text nor an instant: only the version code", () => {
    const { datos } = solicitudPresentadaEvent({
      solicitudId: 6,
      asignaturas: 1,
      documentos: 2,
      consentimientoVersion: "2026-10-20",
    });
    expect(Object.keys(datos).sort()).toEqual([
      "asignaturas",
      "consentimientoVersion",
      "documentos",
    ]);
    expect(JSON.stringify(datos)).not.toMatch(/acepto|agree|T\d{2}:\d{2}/i);
  });

  it("is registered in AUDIT_ACTIONS and the payload holds no personal data", () => {
    expect(AUDIT_ACTIONS).toContain("solicitud.presentada");
    const json = JSON.stringify(
      solicitudPresentadaEvent({
        solicitudId: 9,
        asignaturas: 1,
        documentos: 1,
        consentimientoVersion: "2026-10-20",
      }).datos,
    );
    expect(json).not.toMatch(
      /causa|fecha|nombre|cif|correo|carrera|pathname|url|http|token/i,
    );
  });
});

describe("write results to events (AL-ONE, CM-AUD-1)", () => {
  type AsignaturaResult = AsignaturaWriteResult | AsignaturaActiveResult;
  type GrupoResult = GrupoWriteResult | GrupoActiveResult;

  // `Record` over the kind union: a kind added to a result union without a row
  // here fails the typecheck (exhaustiveness over each union).
  const ASIGNATURA_EVENT_COUNT: Record<AsignaturaResult["kind"], 0 | 1> = {
    created: 1,
    updated: 1,
    changed: 1,
    unchanged: 0,
    not_found: 0,
    codigo_taken: 0,
    carrera_invalid: 0,
    has_active_groups: 0,
    inactive: 0,
  };
  const GRUPO_EVENT_COUNT: Record<GrupoResult["kind"], 0 | 1> = {
    created: 1,
    updated: 1,
    changed: 1,
    unchanged: 0,
    not_found: 0,
    grupo_taken: 0,
    asignatura_unavailable: 0,
    docente_unavailable: 0,
    inactive: 0,
  };

  const asignaturaResults: AsignaturaResult[] = [
    { kind: "created", id: 1 },
    { kind: "updated", id: 1, campos: ["nombre"] },
    { kind: "changed", id: 1, activo: false },
    { kind: "unchanged", id: 1 },
    { kind: "not_found" },
    { kind: "codigo_taken", inScope: true, activo: false },
    { kind: "carrera_invalid" },
    { kind: "has_active_groups", count: 2 },
    { kind: "inactive" },
  ];
  const grupoResults: GrupoResult[] = [
    { kind: "created", id: 2 },
    { kind: "updated", id: 2, campos: ["docenteId"] },
    { kind: "changed", id: 2, activo: true },
    { kind: "unchanged", id: 2 },
    { kind: "not_found" },
    { kind: "grupo_taken", activo: true },
    { kind: "asignatura_unavailable" },
    { kind: "docente_unavailable" },
    { kind: "inactive" },
  ];

  it("asignaturaWriteEvents: one event per success, [] per refusal and no-op", () => {
    expect(new Set(asignaturaResults.map((r) => r.kind))).toEqual(
      new Set(Object.keys(ASIGNATURA_EVENT_COUNT)),
    );
    for (const result of asignaturaResults) {
      expect(asignaturaWriteEvents(result)).toHaveLength(
        ASIGNATURA_EVENT_COUNT[result.kind],
      );
    }
  });

  it("grupoWriteEvents: one event per success, [] per refusal and no-op", () => {
    expect(new Set(grupoResults.map((r) => r.kind))).toEqual(
      new Set(Object.keys(GRUPO_EVENT_COUNT)),
    );
    for (const result of grupoResults) {
      expect(grupoWriteEvents(result)).toHaveLength(
        GRUPO_EVENT_COUNT[result.kind],
      );
    }
  });

  it("maps each success to its manual-origin builder", () => {
    expect(asignaturaWriteEvents({ kind: "created", id: 5 })).toEqual([
      asignaturaCreatedEvent({ asignaturaId: 5, origin: MANUAL_ORIGIN }),
    ]);
    expect(
      asignaturaWriteEvents({ kind: "updated", id: 5, campos: ["nombre"] }),
    ).toEqual([
      asignaturaUpdatedEvent({
        asignaturaId: 5,
        campos: ["nombre"],
        origin: MANUAL_ORIGIN,
      }),
    ]);
    expect(
      asignaturaWriteEvents({ kind: "changed", id: 5, activo: true }),
    ).toEqual([
      asignaturaActiveChangedEvent({
        asignaturaId: 5,
        activo: true,
        origin: MANUAL_ORIGIN,
      }),
    ]);
    expect(grupoWriteEvents({ kind: "created", id: 6 })).toEqual([
      grupoCreatedEvent({ grupoId: 6, origin: MANUAL_ORIGIN }),
    ]);
    expect(
      grupoWriteEvents({ kind: "updated", id: 6, campos: ["docenteId"] }),
    ).toEqual([
      grupoUpdatedEvent({
        grupoId: 6,
        campos: ["docenteId"],
        origin: MANUAL_ORIGIN,
      }),
    ]);
    expect(grupoWriteEvents({ kind: "changed", id: 6, activo: false })).toEqual(
      [
        grupoActiveChangedEvent({
          grupoId: 6,
          activo: false,
          origin: MANUAL_ORIGIN,
        }),
      ],
    );
  });

  it("an inactive edit is refused and writes nothing (A-1)", () => {
    expect(asignaturaWriteEvents({ kind: "inactive" })).toEqual([]);
    expect(grupoWriteEvents({ kind: "inactive" })).toEqual([]);
  });

  describe("docenteWriteEvents (DM-14, DM-AUD-2)", () => {
    type DocenteResult = DocenteWriteResult | DocenteActiveResult;
    const DOCENTE_EVENT_COUNT: Record<DocenteResult["kind"], 0 | 1> = {
      updated: 1,
      changed: 1,
      unchanged: 0,
      not_found: 0,
      inactive: 0,
      correo_taken: 0,
      has_active_groups: 0,
    };
    const docenteResults: DocenteResult[] = [
      { kind: "updated", id: 3, campos: ["correo"] },
      { kind: "changed", id: 3, activo: false },
      { kind: "unchanged", id: 3 },
      { kind: "not_found" },
      { kind: "inactive" },
      { kind: "correo_taken" },
      { kind: "has_active_groups", count: 2 },
    ];

    it("gives one event per success and [] per refusal and no-op", () => {
      expect(new Set(docenteResults.map((r) => r.kind))).toEqual(
        new Set(Object.keys(DOCENTE_EVENT_COUNT)),
      );
      for (const result of docenteResults) {
        expect(docenteWriteEvents(result)).toHaveLength(
          DOCENTE_EVENT_COUNT[result.kind],
        );
      }
    });

    it("maps each success to its manual-origin builder", () => {
      expect(
        docenteWriteEvents({
          kind: "updated",
          id: 3,
          campos: ["nombreCompleto", "telefono"],
        }),
      ).toEqual([
        accountUpdatedEvent({
          usuarioId: 3,
          rol: "docente",
          campos: ["nombreCompleto", "telefono"],
          origin: MANUAL_ORIGIN,
        }),
      ]);
      for (const activo of [false, true]) {
        expect(docenteWriteEvents({ kind: "changed", id: 3, activo })).toEqual([
          accountActiveChangedEvent({
            usuarioId: 3,
            rol: "docente",
            activo,
            origin: MANUAL_ORIGIN,
          }),
        ]);
      }
    });

    it("every payload is the three keys campos, rol and origen: no digest, no value (DM-AUD-3)", () => {
      const events = docenteResults.flatMap((r) => docenteWriteEvents(r));
      expect(events).toHaveLength(2);
      for (const event of events) {
        expect(AUDIT_ACTIONS).toContain(event.accion);
        expect(event.entidadTipo).toBe("Usuario");
        expect(Object.keys(event.datos).toSorted()).toEqual([
          "campos",
          "origen",
          "rol",
        ]);
      }
    });
  });
});

describe("review event builders (RF-07, RF-08, RNF-06, RN-02)", () => {
  type Case = {
    name: string;
    event: AuditEvent;
    accion: string;
    entidadTipo: string;
    entidadId: number;
  };

  const cases: Case[] = [
    {
      name: "approval",
      event: solicitudDecididaEvent({
        solicitudId: 41,
        tipo: "aprobada",
        decisionId: 7,
        plantilla: "aprobacion.general",
        textoEditado: false,
      }),
      accion: "solicitud.aprobada",
      entidadTipo: "Solicitud",
      entidadId: 41,
    },
    {
      name: "rejection",
      event: solicitudDecididaEvent({
        solicitudId: 42,
        tipo: "rechazada",
        decisionId: 8,
        plantilla: "rechazo.general",
        textoEditado: true,
      }),
      accion: "solicitud.rechazada",
      entidadTipo: "Solicitud",
      entidadId: 42,
    },
    {
      name: "return",
      event: solicitudDecididaEvent({
        solicitudId: 43,
        tipo: "devuelta",
        decisionId: 9,
        plantilla: "devolucion.fecha_alterada",
        motivo: "fecha_alterada",
        textoEditado: false,
      }),
      accion: "solicitud.devuelta",
      entidadTipo: "Solicitud",
      entidadId: 43,
    },
    {
      name: "correction",
      event: solicitudCorregidaEvent({
        solicitudId: 44,
        revision: 2,
        asignaturas: 3,
        documentos: 2,
        documentosRetirados: 1,
      }),
      accion: "solicitud.corregida",
      entidadTipo: "Solicitud",
      entidadId: 44,
    },
    {
      name: "detail read",
      event: solicitudConsultadaEvent({ solicitudId: 45, estado: "pendiente" }),
      accion: "solicitud.consultada",
      entidadTipo: "Solicitud",
      entidadId: 45,
    },
    {
      name: "queue read",
      event: solicitudColaConsultadaEvent({
        facultadId: 3,
        total: 12,
        estado: "pendiente",
      }),
      accion: "solicitud.cola.consultada",
      entidadTipo: "Facultad",
      entidadId: 3,
    },
    {
      name: "document retirement",
      event: documentoRetiradoEvent({ documentoId: 77, solicitudId: 46 }),
      accion: "documento.retirado",
      entidadTipo: "DocumentoRespaldo",
      entidadId: 77,
    },
  ];

  it.each(cases)(
    "$name maps to $accion on $entidadTipo $entidadId",
    ({ event, accion, entidadTipo, entidadId }) => {
      expect(event.accion).toBe(accion);
      expect(event.entidadTipo).toBe(entidadTipo);
      expect(event.entidadId).toBe(entidadId);
      expect(AUDIT_ACTIONS).toContain(accion);
    },
  );

  it("decision payloads carry ids and codes only", () => {
    expect(cases[0].event.datos).toEqual({
      decisionId: 7,
      plantilla: "aprobacion.general",
      textoEditado: false,
    });
    expect(cases[2].event.datos).toEqual({
      decisionId: 9,
      plantilla: "devolucion.fecha_alterada",
      motivo: "fecha_alterada",
      textoEditado: false,
    });
  });

  it("omits the return reason key for approval and rejection", () => {
    expect(Object.keys(cases[0].event.datos)).not.toContain("motivo");
    expect(Object.keys(cases[1].event.datos)).not.toContain("motivo");
  });

  it("correction, read and retirement payloads are counts, state and ids", () => {
    expect(cases[3].event.datos).toEqual({
      revision: 2,
      asignaturas: 3,
      documentos: 2,
      documentosRetirados: 1,
    });
    expect(cases[4].event.datos).toEqual({ estado: "pendiente" });
    expect(cases[5].event.datos).toEqual({ total: 12, estado: "pendiente" });
    expect(cases[6].event.datos).toEqual({ solicitudId: 46 });
  });

  it("the queue payload carries the count, the tab code and no request id list", () => {
    const { datos } = solicitudColaConsultadaEvent({
      facultadId: 3,
      total: 3,
      estado: "en_revision_coordinacion",
    });
    expect(Object.keys(datos)).toEqual(["total", "estado"]);
    expect(datos).toEqual({ total: 3, estado: "en_revision_coordinacion" });
  });

  it("no payload leaks text, names, CIF, email, dates, file names or id lists", () => {
    // Builders accept only ids, codes and counts, so the serialized payloads
    // can hold nothing else: pin the key sets and value types.
    for (const { event } of cases) {
      const datos = event.datos as Record<string, unknown>;
      expect(Object.keys(datos).length).toBeGreaterThan(0);
      for (const [key, value] of Object.entries(datos)) {
        expect(key).not.toMatch(
          /texto$|nombre|cif|correo|email|fecha|causa|carrera|pathname|ids$/i,
        );
        expect(["number", "string", "boolean"]).toContain(typeof value);
        if (typeof value === "string") {
          expect(value).toMatch(/^[a-z_.]+$/);
        }
      }
      expect(JSON.stringify(datos)).not.toMatch(/\d{4}-\d{2}-\d{2}|@|\.pdf/);
    }
  });

  it("extends the solicitud.presentada payload with the version and nothing else", () => {
    expect(
      solicitudPresentadaEvent({
        solicitudId: 4,
        asignaturas: 2,
        documentos: 1,
        consentimientoVersion: "2026-10-20",
      }).datos,
    ).toEqual({
      asignaturas: 2,
      documentos: 1,
      consentimientoVersion: "2026-10-20",
    });
  });

  it("leaves the solicitud.corregida payload untouched by consent (RC-7)", () => {
    const { datos } = solicitudCorregidaEvent({
      solicitudId: 4,
      revision: 2,
      asignaturas: 1,
      documentos: 2,
      documentosRetirados: 0,
    });
    expect(Object.keys(datos).sort()).toEqual([
      "asignaturas",
      "documentos",
      "documentosRetirados",
      "revision",
    ]);
  });
});

describe("remission event builders (RF-09 c, RNF-06, RNF-07)", () => {
  type Case = {
    name: string;
    event: AuditEvent;
    accion: string;
    entidadTipo: string;
    entidadId: number;
    datos: Record<string, unknown>;
  };

  const cases: Case[] = [
    {
      name: "creation of a pending remission",
      event: remisionCreadaEvent({
        remisionId: 11,
        solicitudId: 41,
        estado: "pendiente",
      }),
      accion: "remision.creada",
      entidadTipo: "Remision",
      entidadId: 11,
      datos: { solicitudId: 41, estado: "pendiente" },
    },
    {
      name: "creation of a blocked remission",
      event: remisionCreadaEvent({
        remisionId: 12,
        solicitudId: 41,
        estado: "bloqueada",
        motivo: "sin_correo",
      }),
      accion: "remision.creada",
      entidadTipo: "Remision",
      entidadId: 12,
      datos: { solicitudId: 41, estado: "bloqueada", motivo: "sin_correo" },
    },
    {
      name: "successful send",
      event: remisionEnviadaEvent({
        remisionId: 13,
        solicitudId: 41,
        origen: "aprobacion",
        intentos: 1,
        adjuntos: 2,
      }),
      accion: "remision.enviada",
      entidadTipo: "Remision",
      entidadId: 13,
      datos: {
        solicitudId: 41,
        origen: "aprobacion",
        intentos: 1,
        adjuntos: 2,
      },
    },
    {
      name: "failed send",
      event: remisionFallidaEvent({
        remisionId: 14,
        solicitudId: 41,
        origen: "reintento_automatico",
        intentos: 3,
        codigo: "unavailable",
      }),
      accion: "remision.fallida",
      entidadTipo: "Remision",
      entidadId: 14,
      datos: {
        solicitudId: 41,
        origen: "reintento_automatico",
        intentos: 3,
        codigo: "unavailable",
      },
    },
    {
      name: "blocked remission",
      event: remisionBloqueadaEvent({
        remisionId: 15,
        solicitudId: 41,
        origen: "reenvio_manual",
        motivo: "adjuntos_exceden_limite",
      }),
      accion: "remision.bloqueada",
      entidadTipo: "Remision",
      entidadId: 15,
      datos: {
        solicitudId: 41,
        origen: "reenvio_manual",
        motivo: "adjuntos_exceden_limite",
      },
    },
    {
      name: "manual resend",
      event: remisionReenviadaEvent({
        remisionId: 16,
        solicitudId: 41,
        estadoPrevio: "bloqueada",
      }),
      accion: "remision.reenviada",
      entidadTipo: "Remision",
      entidadId: 16,
      datos: { solicitudId: 41, estadoPrevio: "bloqueada" },
    },
    {
      name: "special-format upload",
      event: documentoFormatoEspecialEvent({
        documentoId: 77,
        solicitudId: 41,
        tipo: "pdf",
        tamanoBytes: 20480,
        remisionesDesbloqueadas: 2,
      }),
      accion: "documento.formato_especial",
      entidadTipo: "DocumentoRespaldo",
      entidadId: 77,
      datos: {
        solicitudId: 41,
        tipo: "pdf",
        tamanoBytes: 20480,
        remisionesDesbloqueadas: 2,
      },
    },
  ];

  it.each(cases)(
    "$name maps to $accion on $entidadTipo $entidadId",
    ({ event, accion, entidadTipo, entidadId, datos }) => {
      expect(event.accion).toBe(accion);
      expect(event.entidadTipo).toBe(entidadTipo);
      expect(event.entidadId).toBe(entidadId);
      expect(event.datos).toEqual(datos);
      expect(AUDIT_ACTIONS).toContain(accion);
    },
  );

  it("omits the reason key when a remission is created pending", () => {
    expect(Object.keys(cases[0].event.datos)).not.toContain("motivo");
    expect(Object.keys(cases[1].event.datos)).toContain("motivo");
  });

  it("no payload leaks an email, name, CIF, cause, file name, path, provider id or message text", () => {
    for (const { event } of cases) {
      const datos = event.datos as Record<string, unknown>;
      expect(Object.keys(datos).length).toBeGreaterThan(0);
      for (const [key, value] of Object.entries(datos)) {
        expect(key).not.toMatch(
          /texto$|nombre|cif|correo|email|fecha|causa|carrera|pathname|proveedor|mensaje|ids$/i,
        );
        expect(["number", "string"]).toContain(typeof value);
        if (typeof value === "string") {
          expect(value).toMatch(/^[a-z_]+$/);
        }
      }
      expect(JSON.stringify(datos)).not.toMatch(
        /\d{4}-\d{2}-\d{2}|@|\.pdf|intake\//,
      );
    }
  });

  it("a failure payload stays a closed code even when the provider error carried an email", () => {
    // The builder accepts a closed code only; whatever the provider said is
    // reduced to it by the dispatcher before this point.
    const event = remisionFallidaEvent({
      remisionId: 14,
      solicitudId: 41,
      origen: "aprobacion",
      intentos: 1,
      codigo: "rejected",
    });
    expect(JSON.stringify(event.datos)).toBe(
      '{"solicitudId":41,"origen":"aprobacion","intentos":1,"codigo":"rejected"}',
    );
  });

  it("leaves the existing document and request payloads unchanged", () => {
    expect(
      documentRejectedEvent({ solicitudId: 5, reason: "too_large" }).datos,
    ).toEqual({ reason: "too_large" });
    expect(
      solicitudConsultadaEvent({ solicitudId: 5, estado: "aprobada" }).datos,
    ).toEqual({ estado: "aprobada" });
  });
});

describe("enrollment event builders (student-enrollment SE-8, RNF-06)", () => {
  it.each([
    ["creada", undefined, { grupoId: 9 }],
    ["reactivada", undefined, { grupoId: 9 }],
    ["desactivada", "baja", { grupoId: 9, motivo: "baja" }],
    ["desactivada", "reemplazo", { grupoId: 9, motivo: "reemplazo" }],
  ] as const)(
    "inscripcionEvent %s %s: entity is the student, payload is ids only",
    (kind, motivo, datos) => {
      const event =
        kind === "desactivada"
          ? inscripcionEvent({ kind, estudianteId: 7, grupoId: 9, motivo })
          : inscripcionEvent({ kind, estudianteId: 7, grupoId: 9 });
      expect(event).toEqual({
        accion: `inscripcion.${kind}`,
        entidadTipo: "Inscripcion",
        entidadId: 7,
        datos,
      });
    },
  );

  it("maps a success to its events and every refusal or no-op to none (AL-ONE)", () => {
    const created: EnrollResult = {
      ok: true,
      kind: "created",
      grupoId: 9,
      replaced: [],
    };
    const reactivated: EnrollResult = { ...created, kind: "reactivated" };
    const replaced: EnrollResult = { ...created, replaced: [3, 4] };
    const dropped: DropResult = { ok: true, grupoId: 9 };

    expect(enrollmentWriteEvents(7, created).map((e) => e.accion)).toEqual([
      "inscripcion.creada",
    ]);
    expect(enrollmentWriteEvents(7, reactivated).map((e) => e.accion)).toEqual([
      "inscripcion.reactivada",
    ]);
    expect(enrollmentWriteEvents(7, replaced)).toEqual([
      inscripcionEvent({
        kind: "desactivada",
        estudianteId: 7,
        grupoId: 3,
        motivo: "reemplazo",
      }),
      inscripcionEvent({
        kind: "desactivada",
        estudianteId: 7,
        grupoId: 4,
        motivo: "reemplazo",
      }),
      inscripcionEvent({ kind: "creada", estudianteId: 7, grupoId: 9 }),
    ]);
    expect(enrollmentWriteEvents(7, dropped)).toEqual([
      inscripcionEvent({
        kind: "desactivada",
        estudianteId: 7,
        grupoId: 9,
        motivo: "baja",
      }),
    ]);

    const refusals: (EnrollResult | DropResult)[] = [
      { ok: false, reason: "not_student" },
      { ok: false, reason: "not_eligible" },
      { ok: false, reason: "already_enrolled" },
      { ok: false, reason: "not_enrolled" },
    ];
    for (const refusal of refusals) {
      expect(enrollmentWriteEvents(7, refusal)).toEqual([]);
    }
  });

  it("no payload carries a period, group number, name, contact or credential", () => {
    const events = enrollmentWriteEvents(7, {
      ok: true,
      kind: "reactivated",
      grupoId: 9,
      replaced: [3],
    });
    expect(events).toHaveLength(2);
    for (const event of events) {
      expect(Object.keys(event.datos).sort()).toEqual(
        event.accion === "inscripcion.desactivada"
          ? ["grupoId", "motivo"]
          : ["grupoId"],
      );
      const json = JSON.stringify(event);
      expect(json).not.toMatch(
        /periodo|numeroGrupo|asignatura|docente|nombre|cif|correo|email|telefono|@|password|hash|bcrypt|clave/i,
      );
    }
  });
});

describe("inscription read event builders (catalog-schedule D10, RNF-06, audit-log delta)", () => {
  const args = {
    facultadId: 3,
    periodo: "2026-S2",
    status: "active",
    filters: { q: true, asignatura: false, grupo: true },
    page: 2,
    total: 17,
  } as const;
  const builders = [
    ["inscripcion.lista.consultada", inscripcionListaConsultadaEvent],
    [
      "inscripcion.estudiantes.consultada",
      inscripcionEstudiantesConsultadaEvent,
    ],
  ] as const;

  it.each(builders)(
    "%s is on the Facultad of the caller, not on a student",
    (accion, build) => {
      const event = build(args);

      expect(event.accion).toBe(accion);
      expect(event.entidadTipo).toBe("Facultad");
      expect(event.entidadId).toBe(3);
      expect(AUDIT_ACTIONS).toContain(accion);
    },
  );

  it.each(builders)(
    "%s carries exactly the closed payload keys, the three filters as booleans",
    (_accion, build) => {
      const event = build(args);

      expect(event.datos).toEqual({
        periodo: "2026-S2",
        status: "active",
        filters: { q: true, asignatura: false, grupo: true },
        page: 2,
        total: 17,
      });
      expect(Object.keys(event.datos)).toEqual([
        "periodo",
        "status",
        "filters",
        "page",
        "total",
      ]);
      expect(Object.keys((event.datos as { filters: object }).filters)).toEqual(
        ["q", "asignatura", "grupo"],
      );
    },
  );

  it.each(builders)(
    "%s keeps no search text, student id, name, CIF, group id or request count",
    (_accion, build) => {
      const event = build({
        ...args,
        q: "Pérez",
        estudianteId: 777,
        nombreCompleto: "Ana Pérez",
        cif: "2020-0481",
        grupoId: 9051,
        solicitudes: 4242,
        filters: {
          ...args.filters,
          q: "Pérez",
          asignatura: "MAT-101",
          grupo: "9051",
        },
      } as unknown as Parameters<typeof build>[0]);

      expect(Object.keys(event.datos)).toEqual([
        "periodo",
        "status",
        "filters",
        "page",
        "total",
      ]);
      expect(JSON.stringify(event)).not.toMatch(
        /Pérez|Perez|777|Ana|2020-0481|9051|4242|MAT-101/,
      );
      expect((event.datos as { filters: object }).filters).toEqual({
        q: false,
        asignatura: false,
        grupo: false,
      });
    },
  );

  it.each(builders)(
    "%s serializes without any email, phone or credential key",
    (_accion, build) => {
      expect(JSON.stringify(build(args))).not.toMatch(
        /correo|email|telefono|@|password|hash|clave|nombre|cif/i,
      );
    },
  );
});

describe("report event builders (RF-17 e, RNF-06, audit-log delta)", () => {
  const event = solicitudRankingConsultadoEvent({
    carreraId: 4,
    periodo: "2026-S2",
    estudiantes: 10,
    docentes: 4,
    asignaturas: 7,
  });

  it("the dashboard view is on the Carrera of the coordinator", () => {
    expect(event).toEqual({
      accion: "solicitud.ranking.consultado",
      entidadTipo: "Carrera",
      entidadId: 4,
      datos: {
        periodo: "2026-S2",
        estudiantes: 10,
        docentes: 4,
        asignaturas: 7,
      },
    });
    expect(AUDIT_ACTIONS).toContain(event.accion);
  });

  it("the payload holds the period and counts only, no name, CIF or request id", () => {
    expect(Object.keys(event.datos).sort()).toEqual([
      "asignaturas",
      "docentes",
      "estudiantes",
      "periodo",
    ]);
    expect(JSON.stringify(event.datos)).not.toMatch(/nombre|cif|solicitud|@/i);
  });

  it("accepts every period shape the page can show: a code, all, or none", () => {
    for (const periodo of ["2025-S1", "all", null]) {
      expect(
        solicitudRankingConsultadoEvent({
          carreraId: 4,
          periodo,
          estudiantes: 0,
          docentes: 0,
          asignaturas: 0,
        }).datos,
      ).toMatchObject({ periodo });
    }
  });

  it("leaves existing events byte-identical", () => {
    expect(
      JSON.stringify(
        solicitudColaConsultadaEvent({
          facultadId: 3,
          total: 12,
          estado: "pendiente",
        }),
      ),
    ).toBe(
      '{"accion":"solicitud.cola.consultada","entidadTipo":"Facultad","entidadId":3,"datos":{"total":12,"estado":"pendiente"}}',
    );
    expect(
      JSON.stringify(
        documentDownloadedEvent({
          documentoId: 11,
          solicitudId: 4,
          tipo: "png",
          modo: "descarga",
        }),
      ),
    ).toBe(
      '{"accion":"documento.descargado","entidadTipo":"DocumentoRespaldo","entidadId":11,"datos":{"solicitudId":4,"tipo":"png","modo":"descarga"}}',
    );
  });
});

describe("solicitudReporteConsultadoEvent (RF-13 b, RNF-06, audit-log delta)", () => {
  const event = solicitudReporteConsultadoEvent({
    carreraId: 4,
    periodo: "2026-S1",
    docenteId: 12,
    causa: "medica",
    busqueda: true,
    total: 18,
  });

  it("is the detail view on the Carrera of the coordinator", () => {
    expect(event).toEqual({
      accion: "solicitud.reporte.consultado",
      entidadTipo: "Carrera",
      entidadId: 4,
      datos: {
        periodo: "2026-S1",
        docenteId: 12,
        causa: "medica",
        busqueda: true,
        total: 18,
      },
    });
    expect(AUDIT_ACTIONS).toContain(event.accion);
  });

  it("holds the filters and the count only: a boolean for the search, never a term", () => {
    expect(Object.keys(event.datos).sort()).toEqual([
      "busqueda",
      "causa",
      "docenteId",
      "periodo",
      "total",
    ]);
    expect(JSON.stringify(event.datos)).toContain('"busqueda":true');
    expect(JSON.stringify(event)).not.toMatch(/nombre|cif|solicitudId|@/i);
  });

  it("accepts the unfiltered shape: every period, no teacher, no cause, no search", () => {
    expect(
      solicitudReporteConsultadoEvent({
        carreraId: 4,
        periodo: "all",
        docenteId: null,
        causa: null,
        busqueda: false,
        total: 0,
      }).datos,
    ).toEqual({
      periodo: "all",
      docenteId: null,
      causa: null,
      busqueda: false,
      total: 0,
    });
  });
});

describe("solicitudReporteDescargadoEvent (RF-13 a, RNF-06, audit-log delta)", () => {
  const args = {
    carreraId: 4,
    periodo: "2026-S1",
    docenteId: 12,
    causa: "medica",
    busqueda: true,
    total: 12,
  } as const;
  const event = solicitudReporteDescargadoEvent(args);

  it("is the workbook download on the Carrera of the coordinator", () => {
    expect(event).toEqual({
      accion: "solicitud.reporte.descargado",
      entidadTipo: "Carrera",
      entidadId: 4,
      datos: {
        periodo: "2026-S1",
        docenteId: 12,
        causa: "medica",
        busqueda: true,
        total: 12,
      },
    });
    expect(AUDIT_ACTIONS).toContain(event.accion);
  });

  it("has the same payload shape as the detail view, so one query reads both", () => {
    const viewed = solicitudReporteConsultadoEvent(args);

    expect(Object.keys(event.datos).sort()).toEqual(
      Object.keys(viewed.datos).sort(),
    );
    expect(event.datos).toEqual(viewed.datos);
    expect(event.accion).not.toBe(viewed.accion);
  });

  it("holds the filters and the row count only: a boolean for the search, never a term", () => {
    expect(JSON.stringify(event)).not.toMatch(/nombre|cif|solicitudId|@/i);
    expect(
      solicitudReporteDescargadoEvent({
        carreraId: 4,
        periodo: "all",
        docenteId: null,
        causa: null,
        busqueda: false,
        total: 0,
      }).datos,
    ).toEqual({
      periodo: "all",
      docenteId: null,
      causa: null,
      busqueda: false,
      total: 0,
    });
  });
});

describe("escalation event builders (RF-10, RF-15, RNF-06, RN-02)", () => {
  type Case = {
    name: string;
    event: AuditEvent;
    accion: string;
    entidadId: number;
    datos: Record<string, unknown>;
  };

  const cases: Case[] = [
    {
      name: "escalation of a pending request",
      event: solicitudEscaladaEvent({
        solicitudId: 41,
        escalamientoId: 7,
        motivo: "sospecha_documento",
        estadoPrevio: "pendiente",
        estadoNuevo: "en_revision_coordinacion",
      }),
      accion: "solicitud.escalada",
      entidadId: 41,
      datos: {
        escalamientoId: 7,
        motivo: "sospecha_documento",
        estadoPrevio: "pendiente",
        estadoNuevo: "en_revision_coordinacion",
      },
    },
    {
      name: "escalation of a special case (E18)",
      event: solicitudEscaladaEvent({
        solicitudId: 41,
        escalamientoId: 8,
        motivo: "caso_especial",
        estadoPrevio: "pendiente",
        estadoNuevo: "en_revision_coordinacion",
      }),
      accion: "solicitud.escalada",
      entidadId: 41,
      datos: {
        escalamientoId: 8,
        motivo: "caso_especial",
        estadoPrevio: "pendiente",
        estadoNuevo: "en_revision_coordinacion",
      },
    },
    {
      name: "escalation for another reason (FE-31)",
      event: solicitudEscaladaEvent({
        solicitudId: 41,
        escalamientoId: 9,
        motivo: "otro",
        estadoPrevio: "pendiente",
        estadoNuevo: "en_revision_coordinacion",
      }),
      accion: "solicitud.escalada",
      entidadId: 41,
      datos: {
        escalamientoId: 9,
        motivo: "otro",
        estadoPrevio: "pendiente",
        estadoNuevo: "en_revision_coordinacion",
      },
    },
    {
      name: "coordination answer",
      event: solicitudEscalamientoResueltoEvent({
        solicitudId: 41,
        escalamientoId: 7,
        estadoPrevio: "en_revision_coordinacion",
        estadoNuevo: "pendiente",
      }),
      accion: "solicitud.escalamiento_resuelto",
      entidadId: 41,
      datos: {
        escalamientoId: 7,
        estadoPrevio: "en_revision_coordinacion",
        estadoNuevo: "pendiente",
      },
    },
    {
      name: "absence report on an approved request",
      event: solicitudReporteInasistenciasEvent({
        solicitudId: 41,
        reporteId: 3,
        escalamientoId: 8,
        docenteId: 55,
      }),
      accion: "solicitud.reporte_inasistencias",
      entidadId: 41,
      datos: { reporteId: 3, escalamientoId: 8, docenteId: 55 },
    },
  ];

  it.each(cases)(
    "$name maps to $accion on the Solicitud $entidadId",
    ({ event, accion, entidadId, datos }) => {
      expect(event.accion).toBe(accion);
      expect(event.entidadTipo).toBe("Solicitud");
      expect(event.entidadId).toBe(entidadId);
      expect(event.datos).toEqual(datos);
      expect(AUDIT_ACTIONS).toContain(accion);
    },
  );

  it("payloads hold ids and closed codes only", () => {
    for (const { event } of cases) {
      const datos = event.datos as Record<string, unknown>;
      expect(Object.keys(datos).length).toBeGreaterThan(0);
      for (const [key, value] of Object.entries(datos)) {
        expect(key).not.toMatch(
          /nota|texto|respuesta|nombre|cif|correo|email|fecha|causa|carrera/i,
        );
        expect(["number", "string"]).toContain(typeof value);
        if (typeof value === "string") expect(value).toMatch(/^[a-z_]+$/);
      }
    }
  });

  it("carries the code otro and never the description in its note (FE-31)", () => {
    const description = "Situacion familiar: cuidado de un pariente enfermo";
    const event = solicitudEscaladaEvent({
      solicitudId: 41,
      escalamientoId: 9,
      motivo: "otro",
      estadoPrevio: "pendiente",
      estadoNuevo: "en_revision_coordinacion",
      nota: description,
    } as Parameters<typeof solicitudEscaladaEvent>[0]);

    const serialized = JSON.stringify(event);
    expect(serialized).toContain('"motivo":"otro"');
    expect(serialized).not.toContain(description);
    expect(serialized).not.toMatch(/familiar|pariente|nota/i);
  });

  it("drops a note, an answer, a teacher name or an email smuggled into the call", () => {
    const smuggled = {
      nota: "Diagnostico: depresion severa",
      respuesta: "El documento es falso",
      docenteNombre: "Ana Perez",
      correo: "ana@uam.edu.ni",
    };
    const events = [
      solicitudEscaladaEvent({
        solicitudId: 41,
        escalamientoId: 7,
        motivo: "sospecha_documento",
        estadoPrevio: "pendiente",
        estadoNuevo: "en_revision_coordinacion",
        ...smuggled,
      } as Parameters<typeof solicitudEscaladaEvent>[0]),
      solicitudEscalamientoResueltoEvent({
        solicitudId: 41,
        escalamientoId: 7,
        estadoPrevio: "en_revision_coordinacion",
        estadoNuevo: "pendiente",
        ...smuggled,
      } as Parameters<typeof solicitudEscalamientoResueltoEvent>[0]),
      solicitudReporteInasistenciasEvent({
        solicitudId: 41,
        reporteId: 3,
        escalamientoId: 8,
        docenteId: 55,
        ...smuggled,
      } as Parameters<typeof solicitudReporteInasistenciasEvent>[0]),
    ];
    for (const event of events) {
      expect(JSON.stringify(event)).not.toMatch(
        /Diagnostico|depresion|falso|Perez|@/,
      );
    }
  });

  it("leaves the existing review and remission payloads unchanged", () => {
    expect(
      solicitudColaConsultadaEvent({
        facultadId: 3,
        total: 4,
        estado: "aprobada",
      }).datos,
    ).toEqual({ total: 4, estado: "aprobada" });
    expect(
      solicitudConsultadaEvent({ solicitudId: 5, estado: "aprobada" }).datos,
    ).toEqual({ estado: "aprobada" });
    expect(
      remisionCreadaEvent({
        remisionId: 11,
        solicitudId: 41,
        estado: "pendiente",
      }).datos,
    ).toEqual({ solicitudId: 41, estado: "pendiente" });
  });
});

describe("escalation notice event builders (RF-10 b, RNF-06, RNF-02)", () => {
  type Case = {
    name: string;
    event: AuditEvent;
    accion: string;
    datos: Record<string, unknown>;
  };

  const cases: Case[] = [
    {
      name: "notice sent",
      event: escalamientoNotificacionEnviadaEvent({
        escalamientoId: 7,
        solicitudId: 41,
        origen: "escalamiento",
        intentos: 1,
        destinatarios: 2,
      }),
      accion: "escalamiento.notificacion_enviada",
      datos: {
        solicitudId: 41,
        origen: "escalamiento",
        intentos: 1,
        destinatarios: 2,
      },
    },
    {
      name: "notice failed",
      event: escalamientoNotificacionFallidaEvent({
        escalamientoId: 7,
        solicitudId: 41,
        origen: "reintento_automatico",
        intentos: 3,
        codigo: "unavailable",
      }),
      accion: "escalamiento.notificacion_fallida",
      datos: {
        solicitudId: 41,
        origen: "reintento_automatico",
        intentos: 3,
        codigo: "unavailable",
      },
    },
    {
      name: "notice blocked",
      event: escalamientoNotificacionBloqueadaEvent({
        escalamientoId: 7,
        solicitudId: 41,
        origen: "reenvio_manual",
        motivo: "sin_destinatarios",
      }),
      accion: "escalamiento.notificacion_bloqueada",
      datos: {
        solicitudId: 41,
        origen: "reenvio_manual",
        motivo: "sin_destinatarios",
      },
    },
    {
      name: "notice resend",
      event: escalamientoNotificacionReenviadaEvent({
        escalamientoId: 7,
        solicitudId: 41,
        estadoPrevio: "bloqueada",
      }),
      accion: "escalamiento.notificacion_reenviada",
      datos: { solicitudId: 41, estadoPrevio: "bloqueada" },
    },
  ];

  it.each(cases)(
    "$name maps to $accion on the Escalamiento 7",
    ({ event, accion, datos }) => {
      expect(event.accion).toBe(accion);
      expect(event.entidadTipo).toBe("Escalamiento");
      expect(event.entidadId).toBe(7);
      expect(event.datos).toEqual(datos);
      expect(AUDIT_ACTIONS).toContain(accion);
    },
  );

  it("payloads hold ids, counts and closed codes only", () => {
    for (const { event } of cases) {
      const datos = event.datos as Record<string, unknown>;
      expect(Object.keys(datos).length).toBeGreaterThan(0);
      for (const [key, value] of Object.entries(datos)) {
        expect(key).not.toMatch(
          /nota|texto|respuesta|nombre|cif|correo|email|fecha|causa|carrera|mensaje|error/i,
        );
        expect(["number", "string"]).toContain(typeof value);
        if (typeof value === "string") expect(value).toMatch(/^[a-z_]+$/);
      }
    }
  });

  it("drops a provider error text, an email or a recipient list smuggled into the call", () => {
    const smuggled = {
      error: "550 mailbox ana@uam.edu.ni unavailable",
      mensaje: "Asunto: Justifia",
      correos: ["ana@uam.edu.ni"],
    };
    const events = [
      escalamientoNotificacionEnviadaEvent({
        escalamientoId: 7,
        solicitudId: 41,
        origen: "escalamiento",
        intentos: 1,
        destinatarios: 1,
        ...smuggled,
      } as Parameters<typeof escalamientoNotificacionEnviadaEvent>[0]),
      escalamientoNotificacionFallidaEvent({
        escalamientoId: 7,
        solicitudId: 41,
        origen: "escalamiento",
        intentos: 1,
        codigo: "rejected",
        ...smuggled,
      } as Parameters<typeof escalamientoNotificacionFallidaEvent>[0]),
      escalamientoNotificacionBloqueadaEvent({
        escalamientoId: 7,
        solicitudId: 41,
        origen: "escalamiento",
        motivo: "sin_destinatarios",
        ...smuggled,
      } as Parameters<typeof escalamientoNotificacionBloqueadaEvent>[0]),
      escalamientoNotificacionReenviadaEvent({
        escalamientoId: 7,
        solicitudId: 41,
        estadoPrevio: "pendiente",
        ...smuggled,
      } as Parameters<typeof escalamientoNotificacionReenviadaEvent>[0]),
    ];
    for (const event of events) {
      expect(JSON.stringify(event)).not.toMatch(/550|mailbox|Asunto|@/);
    }
  });
});

describe("coordinator queue read event (RF-10, RNF-06, E1)", () => {
  it("maps to escalamiento.cola.consultada on the career of the caller", () => {
    const event = escalamientoColaConsultadaEvent({ carreraId: 9, total: 4 });

    expect(event.accion).toBe("escalamiento.cola.consultada");
    expect(event.entidadTipo).toBe("Carrera");
    expect(event.entidadId).toBe(9);
    expect(AUDIT_ACTIONS).toContain("escalamiento.cola.consultada");
  });

  it("carries the count only, whatever the career or total", () => {
    expect(
      escalamientoColaConsultadaEvent({ carreraId: 9, total: 4 }).datos,
    ).toEqual({ total: 4 });
    expect(
      escalamientoColaConsultadaEvent({ carreraId: 2, total: 0 }).datos,
    ).toEqual({ total: 0 });
  });

  it("drops a request id list, a name or a note smuggled into the call", () => {
    const event = escalamientoColaConsultadaEvent({
      carreraId: 9,
      total: 2,
      solicitudIds: [41, 42],
      nombre: "Ana Perez",
      nota: "Diagnostico: depresion severa",
    } as Parameters<typeof escalamientoColaConsultadaEvent>[0]);

    expect(JSON.stringify(event)).not.toMatch(/41|42|Perez|Diagnostico/);
  });
});

describe("account cancelled event (RNF-04, RN-27, RNF-06, audit-log delta)", () => {
  it("maps to usuario.cancelado on the student", () => {
    const event = accountCancelledEvent({
      usuarioId: 42,
      solicitudes: 2,
      documentos: 3,
    });

    expect(event.accion).toBe("usuario.cancelado");
    expect(event.entidadTipo).toBe("Usuario");
    expect(event.entidadId).toBe(42);
    expect(AUDIT_ACTIONS).toContain("usuario.cancelado");
  });

  it("carries exactly the closed code and the two counts, whatever the student", () => {
    const event = accountCancelledEvent({
      usuarioId: 42,
      solicitudes: 2,
      documentos: 3,
    });
    expect(Object.keys(event.datos).sort()).toEqual([
      "documentos",
      "motivo",
      "solicitudes",
    ]);
    expect(event.datos).toEqual({
      motivo: "retencion_5_anios",
      solicitudes: 2,
      documentos: 3,
    });
    expect(
      accountCancelledEvent({ usuarioId: 9, solicitudes: 0, documentos: 0 })
        .datos,
    ).toEqual({ motivo: "retencion_5_anios", solicitudes: 0, documentos: 0 });
  });

  it("drops a name, email, CIF, free text or request ids smuggled into the call", () => {
    const event = accountCancelledEvent({
      usuarioId: 42,
      solicitudes: 2,
      documentos: 3,
      nombre: "Ana Perez",
      correo: "ana.perez@uam.edu.ni",
      cif: "20260701",
      nota: "Diagnostico: depresion severa",
      solicitudIds: [701, 702],
      hashClave: "$2b$10$secret",
    } as Parameters<typeof accountCancelledEvent>[0]);

    expect(JSON.stringify(event)).not.toMatch(
      /Ana|Perez|@|20260701|Diagnostico|701|702|secret/,
    );
  });
});

describe("document data recorded event (manual-document-data, MD-31, MD-33)", () => {
  it("maps to documento.datos_registrados on the document, with the request in the payload", () => {
    const event = documentDataRecordedEvent({
      documentoId: 77,
      solicitudId: 41,
      campos: ["emisor"],
    });

    expect(event.accion).toBe("documento.datos_registrados");
    expect(event.entidadTipo).toBe("DocumentoRespaldo");
    expect(event.entidadId).toBe(77);
    expect(AUDIT_ACTIONS).toContain("documento.datos_registrados");
  });

  it("carries exactly the request id and the changed field names, whatever the save", () => {
    const one = documentDataRecordedEvent({
      documentoId: 77,
      solicitudId: 41,
      campos: ["emisor"],
    });
    const many = documentDataRecordedEvent({
      documentoId: 12,
      solicitudId: 9,
      campos: ["emisor", "reposo", "tipoDocumento", "tieneFirma"],
    });

    expect(Object.keys(one.datos).sort()).toEqual(["campos", "solicitudId"]);
    expect(one.datos).toEqual({ solicitudId: 41, campos: ["emisor"] });
    expect(Object.keys(many.datos).sort()).toEqual(["campos", "solicitudId"]);
    expect(many.datos).toEqual({
      solicitudId: 9,
      campos: ["emisor", "reposo", "tipoDocumento", "tieneFirma"],
    });
  });

  it("reports every field of the closed list by its own name, and no other name", () => {
    const names: DocumentDataField[] = [...DOCUMENT_DATA_FIELDS];
    expect(names).toEqual([
      "nombreEstudiante",
      "emisor",
      "fechaEmision",
      "reposo",
      "tipoDocumento",
      "tieneFirma",
      "tieneSello",
    ]);
    for (const name of names) {
      const event = documentDataRecordedEvent({
        documentoId: 77,
        solicitudId: 41,
        campos: [name],
      });
      expect(event.datos).toEqual({ solicitudId: 41, campos: [name] });
      const { campos } = event.datos as unknown as {
        campos: readonly string[];
      };
      expect(campos).toHaveLength(1);
      expect(DOCUMENT_DATA_FIELDS as readonly string[]).toContain(campos[0]);
    }
  });

  it("reports a cleared value by name, like any other change, with no value", () => {
    const event = documentDataRecordedEvent({
      documentoId: 77,
      solicitudId: 41,
      campos: ["emisor"],
    });
    expect(event.datos).toEqual({ solicitudId: 41, campos: ["emisor"] });
    expect(JSON.stringify(event.datos)).toBe(
      '{"solicitudId":41,"campos":["emisor"]}',
    );
  });

  it("drops a name, issuer, date, day count, type code or mark smuggled into the call", () => {
    const event = documentDataRecordedEvent({
      documentoId: 77,
      solicitudId: 41,
      campos: ["emisor", "reposo", "tipoDocumento", "tieneFirma"],
      nombreEstudiante: "Ana Lopez",
      emisor: "Clinica Santa Fe",
      fechaEmision: "2026-11-05",
      reposoDesde: "2026-11-05",
      reposoHasta: "2026-11-07",
      dias: 3,
      tipoDocumento: "constancia_medica",
      tieneFirma: false,
      tieneSello: true,
    } as Parameters<typeof documentDataRecordedEvent>[0]);

    const serialized = JSON.stringify(event);
    expect(serialized).not.toMatch(
      /Ana|Lopez|Clinica|Santa Fe|\d{4}-\d{2}-\d{2}|"dias"|constancia_medica|true|false/,
    );
    expect(Object.keys(event.datos).sort()).toEqual(["campos", "solicitudId"]);
  });
});

describe("parameter change events (normative-parameters, NP-AUD-1, NP-AUD-3)", () => {
  const CAUSES_BEFORE = [
    { codigo: "medica", activa: true, posicion: 1 },
    { codigo: "maternidad_paternidad", activa: true, posicion: 2 },
    { codigo: "actividad_representativa", activa: true, posicion: 3 },
    { codigo: "intercambio_academico", activa: true, posicion: 4 },
    { codigo: "fuerza_mayor", activa: true, posicion: 5 },
  ];
  const CAUSES_AFTER = [
    { codigo: "maternidad_paternidad", activa: true, posicion: 1 },
    { codigo: "medica", activa: true, posicion: 2 },
    { codigo: "actividad_representativa", activa: false, posicion: 3 },
    { codigo: "intercambio_academico", activa: true, posicion: 4 },
    { codigo: "fuerza_mayor", activa: true, posicion: 5 },
  ];
  const MAP_BEFORE = {
    constancia_medica: ["medica", "maternidad_paternidad"],
    constancia_institucional: ["fuerza_mayor"],
    otro: [],
  };
  const MAP_AFTER = {
    constancia_medica: ["medica"],
    constancia_institucional: ["fuerza_mayor", "intercambio_academico"],
    otro: [],
  };
  const CALENDAR_BEFORE = [
    { fecha: "2026-12-08", descripcion: "Inmaculada Concepcion" },
  ];
  const CALENDAR_AFTER = [
    { fecha: "2026-12-08", descripcion: "Inmaculada Concepcion" },
    { fecha: "2026-12-25", descripcion: "SENTINEL-DESC" },
  ];

  it.each([
    ["plazo_remision_dias", 2, 3],
    ["alerta_dias", 1, 2],
    ["presentacion_tardia_dias", 2, 4],
    ["ventana_presentacion_dias", 30, 60],
    ["umbral_reincidencia", 3, 2],
    ["tamano_maximo_mib", 10, 5],
    ["causas", CAUSES_BEFORE, CAUSES_AFTER],
    ["tipo_documento_causa", MAP_BEFORE, MAP_AFTER],
    [
      "calendario",
      CALENDAR_BEFORE.map((d) => d.fecha),
      CALENDAR_AFTER.map((d) => d.fecha),
    ],
  ] as const)(
    "%s: one event of the closed action and entity type, payload { clave, antes, despues }",
    (clave, antes, despues) => {
      const input =
        clave === "calendario"
          ? { clave, antes: CALENDAR_BEFORE, despues: CALENDAR_AFTER }
          : { clave, antes, despues };

      const event = parameterChangedEvent(input);

      expect(event.accion).toBe("parametro.actualizado");
      expect(event.entidadTipo).toBe("Parametro");
      expect(event.entidadId).toBeNull();
      expect(Object.keys(event.datos).sort()).toEqual([
        "antes",
        "clave",
        "despues",
      ]);
      expect(event.datos).toEqual({ clave, antes, despues });
    },
  );

  it("keeps a scalar as the integer on both sides", () => {
    const event = parameterChangedEvent({
      clave: "alerta_dias",
      antes: 1,
      despues: 2,
    });

    expect(JSON.stringify(event.datos)).toBe(
      '{"clave":"alerta_dias","antes":1,"despues":2}',
    );
  });

  it("drops the calendar descriptions, so the free text cannot reach Datos", () => {
    const event = parameterChangedEvent({
      clave: "calendario",
      antes: CALENDAR_BEFORE,
      despues: CALENDAR_AFTER,
    });

    expect(event.datos).toEqual({
      clave: "calendario",
      antes: ["2026-12-08"],
      despues: ["2026-12-08", "2026-12-25"],
    });
    expect(JSON.stringify(event)).not.toMatch(/SENTINEL-DESC|Inmaculada/);
  });

  it("copies the cause fields by name, so a field smuggled into an item is dropped", () => {
    const event = parameterChangedEvent({
      clave: "causas",
      antes: CAUSES_BEFORE,
      despues: CAUSES_AFTER.map((c) => ({ ...c, nota: "SENTINEL-NOTE" })),
    });

    expect(event.datos).toEqual({
      clave: "causas",
      antes: CAUSES_BEFORE,
      despues: CAUSES_AFTER,
    });
    expect(JSON.stringify(event)).not.toContain("SENTINEL-NOTE");
  });

  describe("parameterWriteEvents", () => {
    it("emits one event per applied change, in order", () => {
      const events = parameterWriteEvents({
        kind: "updated",
        changes: [
          { clave: "alerta_dias", antes: 1, despues: 2 },
          { clave: "umbral_reincidencia", antes: 3, despues: 4 },
        ],
      });

      expect(events.map((e) => e.datos)).toEqual([
        { clave: "alerta_dias", antes: 1, despues: 2 },
        { clave: "umbral_reincidencia", antes: 3, despues: 4 },
      ]);
      expect(events.every((e) => e.accion === "parametro.actualizado")).toBe(
        true,
      );
    });

    it("emits nothing for an unchanged save", () => {
      expect(parameterWriteEvents({ kind: "unchanged" })).toEqual([]);
    });

    it("emits nothing for an invalid save", () => {
      expect(
        parameterWriteEvents({
          kind: "invalid",
          clave: "alerta_dias",
          reason: "schema",
        }),
      ).toEqual([]);
      expect(
        parameterWriteEvents({
          kind: "invalid",
          clave: "alerta_dias",
          reason: "alert_not_below_remission",
        }),
      ).toEqual([]);
    });
  });
});
