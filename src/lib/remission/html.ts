import { BRAND } from "@/lib/escalation/brand";
import {
  EMAIL_FONT as FONT,
  EMAIL_SIDE as SIDE,
  detailsSection,
  escapeHtml,
  renderEmailFrame,
} from "@/lib/mail/html-frame";

// The HTML part of the teacher remission (RF-09 a, RN-18), inside the shared
// email-safe frame. The remission has no link: the teacher acts on the attached
// documents, not in the app. Every value that comes from data is escaped here;
// the caller passes plain text, already collapsed to one line.

const TITLE = "Justificación de inasistencia";

export type RemissionHtmlInput = {
  /** The request sentence of the text part, greeting included. */
  request: string;
  details: readonly { label: string; value: string }[];
  /** "MAT101 Matematica I, grupo A". */
  clases: readonly string[];
  /** Original names of the attached files. */
  adjuntos: readonly string[];
  /** RN-18, with the discretion note when it applies. */
  warning: string;
};

const TEXT = `font-family:${FONT};font-size:15px;line-height:22px;color:${BRAND.text};`;

function listSection(heading: string, items: readonly string[]): string {
  return (
    `<tr><td style="padding:16px ${SIDE}px 0 ${SIDE}px;">` +
    `<p style="margin:0 0 6px 0;font-family:${FONT};font-size:14px;line-height:20px;font-weight:bold;color:${BRAND.text};">${escapeHtml(heading)}</p>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">` +
    items
      .map(
        (item) =>
          `<tr>` +
          `<td valign="top" width="16" style="padding:3px 0;font-family:${FONT};font-size:14px;line-height:20px;color:${BRAND.orange};">&#8226;</td>` +
          `<td valign="top" style="padding:3px 0;font-family:${FONT};font-size:14px;line-height:20px;color:${BRAND.text};">${escapeHtml(item)}</td>` +
          `</tr>`,
      )
      .join("") +
    `</table></td></tr>`
  );
}

export function renderRemissionHtml(input: RemissionHtmlInput): string {
  const sections = [
    // Greeting and request, as in the text part.
    `<tr><td style="padding:24px ${SIDE}px 8px ${SIDE}px;${TEXT}">` +
      `<p style="margin:0;">${escapeHtml(input.request)}</p>` +
      `</td></tr>`,
    detailsSection(input.details),
    ...(input.clases.length > 0
      ? [listSection("Asignaturas y grupos a su cargo", input.clases)]
      : []),
    ...(input.adjuntos.length > 0
      ? [listSection("Documentos adjuntos", input.adjuntos)]
      : []),
    // RN-18: set apart, so it is not read as part of a list.
    `<tr><td style="padding:20px ${SIDE}px 8px ${SIDE}px;">` +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>` +
      `<td bgcolor="${BRAND.page}" style="background-color:${BRAND.page};border-left:4px solid ${BRAND.orange};padding:12px 16px;font-family:${FONT};font-size:14px;line-height:20px;color:${BRAND.text};">${escapeHtml(input.warning)}</td>` +
      `</tr></table></td></tr>`,
    // Closing.
    `<tr><td style="padding:16px ${SIDE}px 24px ${SIDE}px;${TEXT}">` +
      `<p style="margin:0;">Gracias de antemano.</p>` +
      `</td></tr>`,
  ];
  return renderEmailFrame({ title: TITLE, sections });
}
