import type { RevisionClase } from "@/db/schema";
import { brandLogoAttachment } from "@/lib/escalation/brand";
import type { Causa } from "@/lib/intake/causes";
import {
  CAUSE_PHRASES,
  formatDateRange,
} from "@/lib/intake/decision-templates";
import type { MailAttachment } from "@/lib/intake/ports";
import { oneLine } from "@/lib/mail/one-line";

import { renderRemissionHtml } from "./html";

// Pure Spanish message of one remission (RF-09 a, RN-18, TR-10). The wording is
// institutional and independent of the reviewer's UI locale (as SR-8).
// Multipart: the plain text is the fallback and the HTML part (`html.ts`)
// carries the same information under the identity of the UAM and its Faculty.
// Names are data, never markup: the HTML part escapes them.

/**
 * Cause of the details table. The same wording as the Spanish catalog
 * (`intake.causes`), fixed here because the message does not follow the UI
 * locale.
 */
export const CAUSE_LABELS: Record<Causa, string> = {
  maternidad_paternidad: "Maternidad, paternidad o lactancia",
  actividad_representativa:
    "Actividad cultural o deportiva en representación de la UAM",
  intercambio_academico: "Intercambio académico",
  medica: "Causa médica",
  fuerza_mayor: "Otra causa de fuerza mayor",
};

/** RN-18, always present. Owner-approved 2026-10-19 (TR-10). */
export const RN18_WARNING =
  "Esta justificación habilita la reprogramación de las evaluaciones o actividades de las fechas indicadas; no elimina la inasistencia del registro.";

/** RN-18 for force majeure only. Owner-approved 2026-10-19 (TR-10). */
export const RN18_DISCRETION_NOTE =
  "Por tratarse de una causa de fuerza mayor, la aplicación de penalizaciones en las evaluaciones reprogramadas queda a criterio del docente.";

export type RemissionMessageInput = {
  /** Teacher email recorded at approval. */
  to: string;
  /** Student email recorded at submission. */
  cc: string;
  estudianteNombre: string;
  estudianteCif: string;
  causa: Causa;
  /** Managua `YYYY-MM-DD`. */
  fechaInicio: string;
  fechaFin: string;
  /** Only this teacher's groups. */
  clases: readonly RevisionClase[];
  /** Original names of the attached files. */
  adjuntos: readonly string[];
};

export type RemissionDraft = {
  to: string;
  cc: string[];
  subject: string;
  text: string;
  /** The same message as HTML, for the clients that render it. */
  html: string;
  /**
   * Only the inline brand image the HTML references by content id; the
   * request documents are loaded and attached by the dispatcher.
   */
  attachments: MailAttachment[];
};

function classLabel(clase: RevisionClase): string {
  return `${oneLine(clase.codigo)} ${oneLine(clase.nombre)}, grupo ${oneLine(clase.numeroGrupo)}`;
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function buildRemissionMessage(
  input: RemissionMessageInput,
): RemissionDraft {
  const estudiante = oneLine(input.estudianteNombre);
  const fechas = formatDateRange(input.fechaInicio, input.fechaFin);
  const warning =
    input.causa === "fuerza_mayor"
      ? `${RN18_WARNING} ${RN18_DISCRETION_NOTE}`
      : RN18_WARNING;

  // The same values feed the text and the HTML, so the two parts cannot drift.
  const request = `Buenos días, su apoyo en justificar la inasistencia de ${estudiante} por motivos ${CAUSE_PHRASES[input.causa]}, ${fechas}.`;
  const studentValue = `${estudiante} (CIF ${oneLine(input.estudianteCif)})`;
  const clases = input.clases.map(classLabel);
  const adjuntos = input.adjuntos.map(oneLine);

  const lines = [
    request,
    "",
    `Estudiante: ${studentValue}`,
    "",
    "Asignaturas y grupos a su cargo:",
    ...clases.map((clase) => `- ${clase}`),
    "",
    "Documentos adjuntos:",
    ...adjuntos.map((name) => `- ${name}`),
    "",
    warning,
    "",
    "Gracias de antemano.",
  ];

  return {
    to: input.to,
    cc: [input.cc],
    subject: `Justificar la inasistencia de ${estudiante}`,
    text: lines.join("\n"),
    html: renderRemissionHtml({
      request,
      details: [
        { label: "Estudiante", value: studentValue },
        { label: "Fechas de ausencia", value: capitalize(fechas) },
        { label: "Causa", value: CAUSE_LABELS[input.causa] },
      ],
      clases,
      adjuntos,
      warning,
    }),
    attachments: [brandLogoAttachment()],
  };
}
