import type { InscripcionStatusFilter } from "@/lib/catalog/types";
import type { DocumentDataField } from "@/lib/document-data/types";
import type { Causa } from "@/lib/intake/causes";
import type {
  EscalationReason,
  EscalationNoticeState,
  EscalationNoticeTrigger,
} from "@/lib/intake/escalation";
import type { EstadoSolicitud } from "@/lib/intake/states";
import type { ReturnReason } from "@/lib/intake/return-reasons";
import type {
  RemissionReason,
  RemissionState,
  RemissionTrigger,
} from "@/lib/remission/states";
import type { EntityCounts, EntityName } from "@/lib/import/types";
import type { ParameterKey } from "@/lib/parameters/registry";
import type { RolUsuario } from "@/lib/validations/auth";

// PURE. No db, no clock, no I/O (decisions 18, 22). Types and constants only:
// the closed `AuditEvent` union is constructible ONLY through the builders in
// `src/lib/audit/events.ts` (WU2b-2), never by hand elsewhere.

export const AUDIT_ACTIONS = [
  "catalogo.importacion.aplicada",
  "usuario.creado",
  "usuario.actualizado",
  "solicitud.presentada",
  "documento.adjuntado",
  "documento.rechazado",
  "documento.eliminado",
  "documento.descargado",
  "solicitud.aprobada",
  "solicitud.rechazada",
  "solicitud.devuelta",
  "solicitud.corregida",
  "solicitud.consultada",
  "solicitud.cola.consultada",
  "documento.retirado",
  "remision.creada",
  "remision.enviada",
  "remision.fallida",
  "remision.bloqueada",
  "remision.reenviada",
  "documento.formato_especial",
  "asignatura.creada",
  "asignatura.actualizada",
  "asignatura.desactivada",
  "asignatura.reactivada",
  "grupo.creado",
  "grupo.actualizado",
  "grupo.desactivado",
  "grupo.reactivado",
  "inscripcion.creada",
  "inscripcion.reactivada",
  "inscripcion.desactivada",
  "inscripcion.lista.consultada",
  "inscripcion.estudiantes.consultada",
  "solicitud.ranking.consultado",
  "solicitud.reporte.consultado",
  "solicitud.reporte.descargado",
  "solicitud.escalada",
  "solicitud.escalamiento_resuelto",
  "solicitud.reporte_inasistencias",
  "escalamiento.notificacion_enviada",
  "escalamiento.notificacion_fallida",
  "escalamiento.notificacion_bloqueada",
  "escalamiento.notificacion_reenviada",
  "escalamiento.cola.consultada",
  "usuario.cancelado",
  "documento.datos_registrados",
  "usuario.desactivado",
  "usuario.reactivado",
  "parametro.actualizado",
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export type AuditEntityType =
  | "Importacion"
  | "Usuario"
  | "Solicitud"
  | "DocumentoRespaldo"
  | "Facultad"
  | "Asignatura"
  | "Grupo"
  | "Remision"
  | "Inscripcion"
  | "Escalamiento"
  | "Carrera"
  | "Parametro";

/** Coordination report events (coordination-reports, RF-17 e, RNF-06). The
 *  period code (or "all"), and counts only: no name, CIF, request id or search
 *  term. */
type RankingReadPayload = {
  /** A `AAAA-S1|S2` code, "all", or null when there is no data. */
  periodo: string | null;
  /** Rows shown per ranking. */
  estudiantes: number;
  docentes: number;
  asignaturas: number;
};

/** The request detail open (RF-13 b) or the workbook download (RF-13 a): the
 *  filters that were applied and the total they matched (the rows of the file
 *  for a download). The search is a boolean, never the typed term, which may
 *  be a student name (RNF-06). */
type ReportReadPayload = {
  /** A `AAAA-S1|S2` code or "all". */
  periodo: string;
  docenteId: number | null;
  causa: Causa | null;
  busqueda: boolean;
  total: number;
};

/** Closed list. A field not named here can never be reported as changed.
 *  `login` and `hashClave` are ABSENT on purpose: `hashClave` is a
 *  credential, and `login` is never rewritten by an import (decision 7). */
export const AUDITABLE_USER_FIELDS = [
  "nombreCompleto",
  "correo",
  "telefono",
  "cif",
  "carreraId",
  "facultadId",
  "rolId",
  "activo",
] as const;

export type AuditableUserField = (typeof AUDITABLE_USER_FIELDS)[number];

type ImportAppliedPayload = {
  archivoSha256: string;
  conteos: Record<EntityName, EntityCounts>;
  cuentasCreadas: number;
  cuentasActualizadas: number;
  /** Counts only, so the losing side of the precedence rule stays visible
   *  after the preview is gone (CEI-AUD). */
  asignaturasReactivadas: number;
  gruposManualesDesactivados: number;
};

/** FIELD NAMES ONLY — never values (RNF-05, decision 22). The origin is the
 *  import (with its digest) or a manual write (no digest). */
type UserChangedPayload = CatalogRecordPayload<AuditableUserField> & {
  rol: RolUsuario;
};

/** The payload of `usuario.creado` (RNF-06 a). It is the only user payload
 *  that admits the origin `registro`: the self-registration of a student
 *  (register-audit, D3). Field names only, like every user payload. */
type UserCreatedPayload = {
  /** FIELD NAMES ONLY, never values (RNF-05). */
  campos: readonly AuditableUserField[];
  rol: RolUsuario;
} & AccountCreationOrigin;

/**
 * Counts and the consent version code: no cause, dates or student data
 * (RNF-02, RN-02), and neither the consent text nor its instant (RC-7).
 */
type RequestSubmittedPayload = {
  asignaturas: number;
  documentos: number;
  consentimientoVersion: string;
};

/** Reason codes of a rejected finalize (supporting-documents). */
export type DocumentRejectionReason =
  | "unsupported_format"
  | "too_large"
  | "empty_file"
  | "not_found"
  | "not_allowed"
  | "too_many_documents";

/** Payloads carry ids, detected type, size and the reason code only: never a
 *  file name, content or storage location (RNF-02, D13). */
type DocumentAttachedPayload = {
  solicitudId: number;
  tipo: "pdf" | "png" | "jpeg";
  tamanoBytes: number;
};

type DocumentRejectedPayload = { reason: DocumentRejectionReason };

type DocumentRemovedPayload = { solicitudId: number };

/** How a document was opened: inline in the browser or as an attachment. */
export type DocumentMode = "ver" | "descarga";

type DocumentDownloadedPayload = {
  solicitudId: number;
  tipo: "pdf" | "png" | "jpeg";
  modo: DocumentMode;
};

/** Review events (secretary-review, SR-9). Ids, codes and counts only: no
 *  decision text, name, CIF, email, cause, dates, file name or id list
 *  (RNF-06, RN-02). */
type DecisionPayload = {
  decisionId: number;
  /** Template code, never its body. */
  plantilla: string;
  /** RN-17 code; present only on a return. */
  motivo?: ReturnReason;
  /** Whether the secretary changed the rendered template text. */
  textoEditado: boolean;
};

type RequestCorrectedPayload = {
  revision: number;
  asignaturas: number;
  documentos: number;
  documentosRetirados: number;
};

type RequestReadPayload = { estado: EstadoSolicitud };

/** Count and tab code only: never the list of request ids. */
type QueueReadPayload = { total: number; estado: EstadoSolicitud };

type DocumentRetiredPayload = { solicitudId: number };

/** Remission events (teacher-remission, TR-13). Ids, closed codes and counts
 *  only: no email, name, CIF, cause, dates, file name, pathname, provider id
 *  or message text (RNF-06, RNF-02). */
type RemissionCreatedPayload = {
  solicitudId: number;
  estado: RemissionState;
  /** Present only when the remission is born blocked. */
  motivo?: RemissionReason;
};

type RemissionSentPayload = {
  solicitudId: number;
  origen: RemissionTrigger;
  intentos: number;
  adjuntos: number;
};

/** Closed reason a send failed; never the provider's own message. */
export type MailFailureCode = "not_configured" | "rejected" | "unavailable";

export type RemissionFailureCode = MailFailureCode | "documento_no_disponible";

type RemissionFailedPayload = {
  solicitudId: number;
  origen: RemissionTrigger;
  intentos: number;
  codigo: RemissionFailureCode;
};

type RemissionBlockedPayload = {
  solicitudId: number;
  origen: RemissionTrigger;
  motivo: RemissionReason;
};

type RemissionResentPayload = {
  solicitudId: number;
  estadoPrevio: RemissionState;
};

type SpecialFormatPayload = {
  solicitudId: number;
  tipo: "pdf" | "png" | "jpeg";
  tamanoBytes: number;
  remisionesDesbloqueadas: number;
};

/** Escalation events (escalation, ES-13). Ids and closed codes only: never the
 *  secretary note, the coordinator answer, a teacher name or an email (RNF-06,
 *  RN-02). The entity is the request, not the escalation. */
type RequestEscalatedPayload = {
  escalamientoId: number;
  motivo: EscalationReason;
  estadoPrevio: EstadoSolicitud;
  estadoNuevo: EstadoSolicitud;
};

type EscalationResolvedPayload = {
  escalamientoId: number;
  estadoPrevio: EstadoSolicitud;
  estadoNuevo: EstadoSolicitud;
};

type AbsenceReportedPayload = {
  reporteId: number;
  escalamientoId: number;
  docenteId: number;
};

/** Coordination notice events (escalation, ES-13). Ids, counts and closed
 *  codes only: never an address, the message or the provider's error text. */
type NoticeSentPayload = {
  solicitudId: number;
  origen: EscalationNoticeTrigger;
  intentos: number;
  destinatarios: number;
};

type NoticeFailedPayload = {
  solicitudId: number;
  origen: EscalationNoticeTrigger;
  intentos: number;
  codigo: MailFailureCode;
};

type NoticeBlockedPayload = {
  solicitudId: number;
  origen: EscalationNoticeTrigger;
  motivo: "sin_destinatarios";
};

type NoticeResentPayload = {
  solicitudId: number;
  estadoPrevio: EscalationNoticeState;
};

/** The coordinator's open of the escalation list: the count only, never the
 *  request ids (RNF-06). */
type CoordinatorQueueReadPayload = { total: number };

/** Retention event (data-retention, RNF-04, RN-27, RNF-06). Counts and the
 *  closed reason code only: never a name, email, CIF, free text, request id
 *  or credential of the cancelled student. */
type AccountCancelledPayload = {
  motivo: "retencion_5_anios";
  solicitudes: number;
  documentos: number;
};

/** Manual document data event (manual-document-data, MD-33, RNF-06). The
 *  document is the entity; the payload holds the request id and the NAMES of
 *  the fields that changed, from the closed list. Never a value: the name,
 *  issuer and dates are personal data, and a cleared value is named like any
 *  other change. */
type DocumentDataRecordedPayload = {
  solicitudId: number;
  campos: readonly DocumentDataField[];
};

/** What a parameter payload may hold (normative-parameters, NP-AUD-3): the
 *  integer of a scalar, the causes with flag and position, the type-to-causes
 *  table, or the ISO dates of the calendar. Never a description or free text. */
export type AuditParameterValue =
  | number
  | readonly string[]
  | readonly { codigo: Causa; activa: boolean; posicion: number }[]
  | Readonly<Record<string, readonly Causa[]>>;

/** The key and its value in force before and after: institutional values, not
 *  personal data (D4). */
type ParameterChangedPayload = {
  clave: ParameterKey;
  antes: AuditParameterValue;
  despues: AuditParameterValue;
};

/** Closed lists for the manual catalog events. A field not named here can
 *  never be reported as changed (AL-PAY). */
export const AUDITABLE_ASIGNATURA_FIELDS = [
  "codigo",
  "nombre",
  "carreraId",
  "horasTotales",
  "activo",
] as const;

export type AuditableAsignaturaField =
  (typeof AUDITABLE_ASIGNATURA_FIELDS)[number];

export const AUDITABLE_GRUPO_FIELDS = [
  "asignaturaId",
  "periodo",
  "numeroGrupo",
  "docenteId",
  "activo",
  "origen",
  "dias",
] as const;

export type AuditableGrupoField = (typeof AUDITABLE_GRUPO_FIELDS)[number];

/** How a catalog record was written. The manual variant has no digest field at
 *  all, so it cannot be half-filled. */
export type AuditOrigin =
  { origen: "manual" } | { origen: "importacion"; importacionSha256: string };

/** The origins of an account creation: those of every other write, plus the
 *  self-registration at `/register`. It is wider than `AuditOrigin` on purpose:
 *  only `usuario.creado` may claim `registro`, so no catalog or other user event
 *  can (register-audit, D3). */
export type AccountCreationOrigin = AuditOrigin | { origen: "registro" };

type CatalogRecordPayload<F extends string> = {
  /** FIELD NAMES ONLY — never values (RNF-05). */
  campos: readonly F[];
} & AuditOrigin;

/** Enrollment events (student-enrollment, SE-8). Ids and a closed reason code
 *  only: no period, group number, asignatura, docente or student data
 *  (RNF-05). */
type InscripcionPayload = {
  grupoId: number;
  /** Present only on a deactivation: a drop or a replace. */
  motivo?: "baja" | "reemplazo";
};

/** Staff reads of the inscriptions (catalog-schedule, D10, RNF-06 a). The
 *  entity is the caller's faculty. Closed values only: the period code, the
 *  status filter, which filters are present as booleans, the page and the rows
 *  returned. Never the search text, a student id, name or CIF, a group or
 *  asignatura id typed as a filter, or a count of requests. */
export type InscripcionReadPayload = {
  periodo: string;
  status: InscripcionStatusFilter;
  filters: { q: boolean; asignatura: boolean; grupo: boolean };
  page: number;
  total: number;
};

/** Closed discriminated union. Built ONLY by `src/lib/audit/events.ts`.
 *  `actorId` and `ocurridoEn` are NOT on this type: the actor is supplied by
 *  the writer from the session, and the timestamp is the column default, so
 *  a builder cannot forge either one. */
export type AuditEvent =
  | {
      accion: "catalogo.importacion.aplicada";
      entidadTipo: "Importacion";
      entidadId: null;
      datos: ImportAppliedPayload;
    }
  | {
      accion: "usuario.creado";
      entidadTipo: "Usuario";
      entidadId: number;
      datos: UserCreatedPayload;
    }
  | {
      accion:
        "usuario.actualizado" | "usuario.desactivado" | "usuario.reactivado";
      entidadTipo: "Usuario";
      entidadId: number;
      datos: UserChangedPayload;
    }
  | {
      accion: "solicitud.presentada";
      entidadTipo: "Solicitud";
      entidadId: number;
      datos: RequestSubmittedPayload;
    }
  | {
      accion: "documento.adjuntado";
      entidadTipo: "DocumentoRespaldo";
      entidadId: number;
      datos: DocumentAttachedPayload;
    }
  | {
      // Concerns no persisted document: the entity is the draft (Solicitud).
      accion: "documento.rechazado";
      entidadTipo: "Solicitud";
      entidadId: number;
      datos: DocumentRejectedPayload;
    }
  | {
      accion: "documento.eliminado";
      entidadTipo: "DocumentoRespaldo";
      entidadId: number;
      datos: DocumentRemovedPayload;
    }
  | {
      accion: "documento.descargado";
      entidadTipo: "DocumentoRespaldo";
      entidadId: number;
      datos: DocumentDownloadedPayload;
    }
  | {
      accion:
        "solicitud.aprobada" | "solicitud.rechazada" | "solicitud.devuelta";
      entidadTipo: "Solicitud";
      entidadId: number;
      datos: DecisionPayload;
    }
  | {
      accion: "solicitud.corregida";
      entidadTipo: "Solicitud";
      entidadId: number;
      datos: RequestCorrectedPayload;
    }
  | {
      accion: "solicitud.consultada";
      entidadTipo: "Solicitud";
      entidadId: number;
      datos: RequestReadPayload;
    }
  | {
      // The entity is the caller's faculty: the queue is a scope, not a request.
      accion: "solicitud.cola.consultada";
      entidadTipo: "Facultad";
      entidadId: number;
      datos: QueueReadPayload;
    }
  | {
      accion: "documento.retirado";
      entidadTipo: "DocumentoRespaldo";
      entidadId: number;
      datos: DocumentRetiredPayload;
    }
  | {
      accion: "remision.creada";
      entidadTipo: "Remision";
      entidadId: number;
      datos: RemissionCreatedPayload;
    }
  | {
      accion: "remision.enviada";
      entidadTipo: "Remision";
      entidadId: number;
      datos: RemissionSentPayload;
    }
  | {
      accion: "remision.fallida";
      entidadTipo: "Remision";
      entidadId: number;
      datos: RemissionFailedPayload;
    }
  | {
      accion: "remision.bloqueada";
      entidadTipo: "Remision";
      entidadId: number;
      datos: RemissionBlockedPayload;
    }
  | {
      accion: "remision.reenviada";
      entidadTipo: "Remision";
      entidadId: number;
      datos: RemissionResentPayload;
    }
  | {
      accion: "documento.formato_especial";
      entidadTipo: "DocumentoRespaldo";
      entidadId: number;
      datos: SpecialFormatPayload;
    }
  | {
      accion:
        | "asignatura.creada"
        | "asignatura.actualizada"
        | "asignatura.desactivada"
        | "asignatura.reactivada";
      entidadTipo: "Asignatura";
      entidadId: number;
      datos: CatalogRecordPayload<AuditableAsignaturaField>;
    }
  | {
      accion:
        | "grupo.creado"
        | "grupo.actualizado"
        | "grupo.desactivado"
        | "grupo.reactivado";
      entidadTipo: "Grupo";
      entidadId: number;
      datos: CatalogRecordPayload<AuditableGrupoField>;
    }
  | {
      // The entity is the student: history per student hits the entity index.
      accion:
        | "inscripcion.creada"
        | "inscripcion.reactivada"
        | "inscripcion.desactivada";
      entidadTipo: "Inscripcion";
      entidadId: number;
      datos: InscripcionPayload;
    }
  | {
      // The entity is the caller's faculty: the list and the student search
      // are scopes, not a student.
      accion:
        "inscripcion.lista.consultada" | "inscripcion.estudiantes.consultada";
      entidadTipo: "Facultad";
      entidadId: number;
      datos: InscripcionReadPayload;
    }
  | {
      // The entity is the coordinator's career: the dashboard is a scope.
      accion: "solicitud.ranking.consultado";
      entidadTipo: "Carrera";
      entidadId: number;
      datos: RankingReadPayload;
    }
  | {
      // The entity is the coordinator's career: the detail and its workbook
      // are a scope too, with one payload shape for both.
      accion: "solicitud.reporte.consultado" | "solicitud.reporte.descargado";
      entidadTipo: "Carrera";
      entidadId: number;
      datos: ReportReadPayload;
    }
  | {
      accion: "solicitud.escalada";
      entidadTipo: "Solicitud";
      entidadId: number;
      datos: RequestEscalatedPayload;
    }
  | {
      accion: "solicitud.escalamiento_resuelto";
      entidadTipo: "Solicitud";
      entidadId: number;
      datos: EscalationResolvedPayload;
    }
  | {
      accion: "solicitud.reporte_inasistencias";
      entidadTipo: "Solicitud";
      entidadId: number;
      datos: AbsenceReportedPayload;
    }
  | {
      accion: "escalamiento.notificacion_enviada";
      entidadTipo: "Escalamiento";
      entidadId: number;
      datos: NoticeSentPayload;
    }
  | {
      accion: "escalamiento.notificacion_fallida";
      entidadTipo: "Escalamiento";
      entidadId: number;
      datos: NoticeFailedPayload;
    }
  | {
      accion: "escalamiento.notificacion_bloqueada";
      entidadTipo: "Escalamiento";
      entidadId: number;
      datos: NoticeBlockedPayload;
    }
  | {
      accion: "escalamiento.notificacion_reenviada";
      entidadTipo: "Escalamiento";
      entidadId: number;
      datos: NoticeResentPayload;
    }
  | {
      accion: "escalamiento.cola.consultada";
      entidadTipo: "Carrera";
      entidadId: number;
      datos: CoordinatorQueueReadPayload;
    }
  | {
      // The entity is the cancelled student. Written only by the retention run,
      // under the system actor.
      accion: "usuario.cancelado";
      entidadTipo: "Usuario";
      entidadId: number;
      datos: AccountCancelledPayload;
    }
  | {
      accion: "documento.datos_registrados";
      entidadTipo: "DocumentoRespaldo";
      entidadId: number;
      datos: DocumentDataRecordedPayload;
    }
  | {
      // The key is in the payload, so no entity id: the row is not a record.
      accion: "parametro.actualizado";
      entidadTipo: "Parametro";
      entidadId: null;
      datos: ParameterChangedPayload;
    };
