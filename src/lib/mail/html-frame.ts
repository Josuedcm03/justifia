import {
  BRAND,
  BRAND_LOGO_ALT,
  BRAND_LOGO_CONTENT_ID,
} from "@/lib/escalation/brand";

// The frame shared by the HTML notices (the coordination notice, E6, E18, and
// the teacher remission, RF-09 a): page, 600 px column, brand header, title bar
// and institutional footer. Email-safe, which means a table layout, inline
// styles only, a 600 px column and a system font stack. It loads nothing but the
// inline brand image (`cid:`): no script, no stylesheet, no remote image, no
// tracking pixel. Every value that comes from data is escaped by the helpers
// here; callers pass plain text, except for the `sections` of the frame, which
// are rows they already built with these helpers.

export const EMAIL_FONT = `-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`;
export const EMAIL_WIDTH = 600;
/** Horizontal padding of every row of the column. */
export const EMAIL_SIDE = 32;

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

function detailRow(label: string, value: string): string {
  return (
    `<tr>` +
    `<td valign="top" width="120" style="padding:8px 12px 8px 0;border-bottom:1px solid ${BRAND.line};font-family:${EMAIL_FONT};font-size:14px;line-height:20px;color:${BRAND.muted};">${escapeHtml(label)}</td>` +
    `<td valign="top" style="padding:8px 0;border-bottom:1px solid ${BRAND.line};font-family:${EMAIL_FONT};font-size:14px;line-height:20px;color:${BRAND.text};">${escapeHtml(value)}</td>` +
    `</tr>`
  );
}

/** One row of the column: a label and value table, each value escaped. */
export function detailsSection(
  rows: readonly { label: string; value: string }[],
): string {
  return (
    `<tr><td style="padding:12px ${EMAIL_SIDE}px 8px ${EMAIL_SIDE}px;">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${BRAND.line};">` +
    rows.map((r) => detailRow(r.label, r.value)).join("") +
    `</table></td></tr>`
  );
}

export type EmailFrameInput = {
  /** Title bar and document title, plain text. */
  title: string;
  /** Rows of the column between the title bar and the footer, already built. */
  sections: readonly string[];
};

export function renderEmailFrame(input: EmailFrameInput): string {
  const title = escapeHtml(input.title);

  return [
    `<!DOCTYPE html>`,
    `<html lang="es" xmlns="http://www.w3.org/1999/xhtml">`,
    `<head>`,
    `<meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1">`,
    `<meta name="x-apple-disable-message-reformatting">`,
    `<meta name="color-scheme" content="light">`,
    `<title>${title}</title>`,
    `</head>`,
    `<body style="margin:0;padding:0;background-color:${BRAND.page};">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${BRAND.page};">`,
    `<tr><td align="center" style="padding:24px 12px;">`,
    `<table role="presentation" width="${EMAIL_WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:${EMAIL_WIDTH}px;background-color:${BRAND.surface};">`,
    // Header with the lockup.
    `<tr><td align="left" style="padding:24px ${EMAIL_SIDE}px 20px ${EMAIL_SIDE}px;">` +
      `<img src="cid:${BRAND_LOGO_CONTENT_ID}" width="240" alt="${escapeHtml(BRAND_LOGO_ALT)}" style="display:block;border:0;outline:none;text-decoration:none;width:240px;max-width:100%;height:auto;">` +
      `</td></tr>`,
    // Title bar: the teal of the UAM, with the orange of the FIA as an accent.
    `<tr><td bgcolor="${BRAND.teal}" style="background-color:${BRAND.teal};padding:16px ${EMAIL_SIDE}px;font-family:${EMAIL_FONT};font-size:20px;line-height:26px;font-weight:bold;color:${BRAND.onTeal};">${title}</td></tr>`,
    `<tr><td height="4" bgcolor="${BRAND.orange}" style="background-color:${BRAND.orange};font-size:0;line-height:4px;">&nbsp;</td></tr>`,
    ...input.sections,
    // Footer.
    `<tr><td style="padding:16px ${EMAIL_SIDE}px 24px ${EMAIL_SIDE}px;border-top:1px solid ${BRAND.line};font-family:${EMAIL_FONT};font-size:12px;line-height:18px;color:${BRAND.muted};">` +
      `Secretaría Académica · Facultad de Ingeniería y Arquitectura · Universidad Americana (UAM)<br>` +
      `Este es un aviso automático de Justifia; no responda a este correo.` +
      `</td></tr>`,
    `</table>`,
    `</td></tr>`,
    `</table>`,
    `</body>`,
    `</html>`,
  ].join("\n");
}
