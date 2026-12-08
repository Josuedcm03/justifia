import { BRAND } from "@/lib/escalation/brand";
import {
  EMAIL_FONT as FONT,
  EMAIL_SIDE as SIDE,
  detailsSection,
  escapeHtml,
  renderEmailFrame,
} from "@/lib/mail/html-frame";

// The HTML part of the coordination notice (E6, E18): one template for the
// escalation and for the informational excess notice, inside the shared
// email-safe frame (`@/lib/mail/html-frame`). On top of the frame it adds a
// "bulletproof" button (the colored cell carries the padding, because Outlook
// ignores the padding of a link) and the same link as plain text. Every value
// that comes from data is escaped here; the caller passes plain text.

export type EscalationHtmlInput = {
  /** Title bar, e.g. "Solicitud escalada a coordinación". */
  title: string;
  intro: string;
  rows: readonly { label: string; value: string }[];
  /** Label of the button, e.g. "Revisar solicitud". */
  buttonLabel: string;
  link: string;
};

export function renderEscalationHtml(input: EscalationHtmlInput): string {
  const link = escapeHtml(input.link);

  return renderEmailFrame({
    title: input.title,
    sections: [
      // Greeting and introduction.
      `<tr><td style="padding:24px ${SIDE}px 8px ${SIDE}px;font-family:${FONT};font-size:15px;line-height:22px;color:${BRAND.text};">` +
        `<p style="margin:0 0 12px 0;">Estimada coordinación:</p>` +
        `<p style="margin:0;">${escapeHtml(input.intro)}</p>` +
        `</td></tr>`,
      // Summary.
      detailsSection(input.rows),
      // Button.
      `<tr><td align="left" style="padding:16px ${SIDE}px 8px ${SIDE}px;">` +
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>` +
        `<td align="center" bgcolor="${BRAND.orange}" style="background-color:${BRAND.orange};border-radius:4px;padding:12px 28px;">` +
        `<a href="${link}" target="_blank" style="font-family:${FONT};font-size:16px;line-height:20px;font-weight:bold;color:${BRAND.onOrange};text-decoration:none;display:inline-block;">${escapeHtml(input.buttonLabel)}</a>` +
        `</td></tr></table></td></tr>`,
      // The same link as plain text.
      `<tr><td style="padding:12px ${SIDE}px 24px ${SIDE}px;font-family:${FONT};font-size:13px;line-height:20px;color:${BRAND.muted};">` +
        `Debe iniciar sesión en el sistema para ver la solicitud. Si el botón no funciona, copie este enlace en su navegador:<br>` +
        `<a href="${link}" target="_blank" style="color:${BRAND.text};word-break:break-all;">${link}</a>` +
        `</td></tr>`,
    ],
  });
}
