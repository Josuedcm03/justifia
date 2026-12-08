import { describe, expect, it } from "vitest";

import {
  CAUSE_PHRASES,
  formatDateRange,
} from "@/lib/intake/decision-templates";

import esMessages from "../../../i18n/es.json";

import {
  CAUSE_LABELS,
  RN18_DISCRETION_NOTE,
  RN18_WARNING,
  buildRemissionMessage,
  type RemissionMessageInput,
} from "./message";

const groupA = {
  asignaturaId: 10,
  codigo: "MAT101",
  nombre: "Matematica I",
  numeroGrupo: "A",
};
const groupB = {
  asignaturaId: 11,
  codigo: "FIS101",
  nombre: "Fisica I",
  numeroGrupo: "B",
};

function input(
  overrides: Partial<RemissionMessageInput> = {},
): RemissionMessageInput {
  return {
    to: "ana@uam.edu.ni",
    cc: "estudiante@uam.edu.ni",
    estudianteNombre: "Carlos Ruiz",
    estudianteCif: "2021-0042",
    causa: "medica",
    fechaInicio: "2026-03-03",
    fechaFin: "2026-03-05",
    clases: [groupA],
    adjuntos: ["constancia.pdf"],
    ...overrides,
  };
}

describe("buildRemissionMessage (RF-09 a, RN-18, TR-10)", () => {
  it("is addressed to the snapshot email with the student in copy", () => {
    const message = buildRemissionMessage(input());
    expect(message.to).toBe("ana@uam.edu.ni");
    expect(message.cc).toEqual(["estudiante@uam.edu.ni"]);
  });

  it("uses the approved Spanish subject", () => {
    expect(buildRemissionMessage(input()).subject).toBe(
      "Justificar la inasistencia de Carlos Ruiz",
    );
  });

  it("opens and closes like the secretary's own messages", () => {
    const { text } = buildRemissionMessage(input());
    expect(text).toContain(
      `Buenos días, su apoyo en justificar la inasistencia de Carlos Ruiz por motivos ${CAUSE_PHRASES.medica}, ${formatDateRange("2026-03-03", "2026-03-05")}.`,
    );
    expect(text.trimEnd().endsWith("Gracias de antemano.")).toBe(true);
  });

  it("states the student CIF and the cause phrase of each cause", () => {
    const medica = buildRemissionMessage(input({ causa: "medica" })).text;
    const exchange = buildRemissionMessage(
      input({ causa: "intercambio_academico" }),
    ).text;
    expect(medica).toContain("2021-0042");
    expect(medica).toContain(`por motivos ${CAUSE_PHRASES.medica},`);
    expect(exchange).toContain(
      `por motivos ${CAUSE_PHRASES.intercambio_academico},`,
    );
  });

  it("renders a single day with the shared date formatter", () => {
    const { text } = buildRemissionMessage(
      input({ fechaInicio: "2026-03-03", fechaFin: "2026-03-03" }),
    );
    expect(text).toContain(formatDateRange("2026-03-03", "2026-03-03"));
  });

  it("lists only the groups of this teacher (T1 never sees T2)", () => {
    const t1 = buildRemissionMessage(input({ clases: [groupA] })).text;
    const t2 = buildRemissionMessage(input({ clases: [groupB] })).text;
    expect(t1).toContain("MAT101");
    expect(t1).not.toContain("FIS101");
    expect(t2).toContain("FIS101");
    expect(t2).not.toContain("MAT101");
  });

  it("lists the names of the attachments", () => {
    const { text } = buildRemissionMessage(
      input({ adjuntos: ["constancia.pdf", "receta.png"] }),
    );
    expect(text).toContain("constancia.pdf");
    expect(text).toContain("receta.png");
  });

  it("carries the approved RN-18 warning verbatim for every cause", () => {
    expect(RN18_WARNING).toBe(
      "Esta justificación habilita la reprogramación de las evaluaciones o actividades de las fechas indicadas; no elimina la inasistencia del registro.",
    );
    for (const causa of Object.keys(CAUSE_PHRASES) as never[]) {
      expect(buildRemissionMessage(input({ causa })).text).toContain(
        RN18_WARNING,
      );
    }
  });

  it("adds the discretion note only for force majeure", () => {
    expect(RN18_DISCRETION_NOTE).toBe(
      "Por tratarse de una causa de fuerza mayor, la aplicación de penalizaciones en las evaluaciones reprogramadas queda a criterio del docente.",
    );
    expect(
      buildRemissionMessage(input({ causa: "fuerza_mayor" })).text,
    ).toContain(RN18_DISCRETION_NOTE);
    for (const causa of [
      "medica",
      "maternidad_paternidad",
      "actividad_representativa",
      "intercambio_academico",
    ] as const) {
      expect(buildRemissionMessage(input({ causa })).text).not.toContain(
        RN18_DISCRETION_NOTE,
      );
    }
  });

  it("keeps a student name with line breaks on one line of the subject", () => {
    const message = buildRemissionMessage(
      input({ estudianteNombre: "Carlos\r\nBcc: x@y.z Ruiz" }),
    );
    expect(message.subject).toBe(
      "Justificar la inasistencia de Carlos Bcc: x@y.z Ruiz",
    );
    expect(message.subject).not.toMatch(/[\r\n]/);
  });
});

describe("buildRemissionMessage HTML part (RF-09 a, RN-18)", () => {
  const html = (overrides: Partial<RemissionMessageInput> = {}) =>
    buildRemissionMessage(input(overrides)).html;

  /** `>label</td>` followed by the cell that holds `value`, escaped for a RegExp. */
  function detailRow(label: string, value: string): RegExp {
    const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`>${label}</td>\\s*<td[^>]*>${escaped}</td>`);
  }

  it("is a complete, email-safe Spanish document: tables, inline styles, 600 px", () => {
    const doc = html();
    expect(doc.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(doc).toContain('<html lang="es"');
    expect(doc).toContain('<meta charset="utf-8"');
    expect(doc).toContain('role="presentation"');
    expect(doc).toContain("max-width:600px");
    expect(doc).toContain('width="600"');
    expect(doc).toMatch(/font-family:[^;"]*Arial/);
    expect(doc).not.toMatch(/<style|<link|<script|<iframe|<form|<video/i);
    expect(doc).not.toMatch(/\sclass=/);
    expect(doc.trimEnd().endsWith("</html>")).toBe(true);
  });

  it("holds the title and the request sentence of the text part", () => {
    const doc = html();
    expect(doc).toContain("<title>Justificación de inasistencia</title>");
    expect(doc).toMatch(/>Justificación de inasistencia<\/td>/);
    expect(doc).toContain(
      `Buenos días, su apoyo en justificar la inasistencia de Carlos Ruiz por motivos ${CAUSE_PHRASES.medica}, ${formatDateRange("2026-03-03", "2026-03-05")}.`,
    );
  });

  it("shows the student with CIF, the absence dates and the cause in a details table", () => {
    const doc = html();
    expect(doc).toMatch(detailRow("Estudiante", "Carlos Ruiz (CIF 2021-0042)"));
    expect(doc).toMatch(
      detailRow("Fechas de ausencia", "Del 3 al 5 de marzo de 2026"),
    );
    expect(doc).toMatch(detailRow("Causa", "Causa médica"));
  });

  it("names every cause with its Spanish catalog label", () => {
    expect(html({ causa: "maternidad_paternidad" })).toMatch(
      detailRow("Causa", "Maternidad, paternidad o lactancia"),
    );
    expect(html({ causa: "fuerza_mayor" })).toMatch(
      detailRow("Causa", "Otra causa de fuerza mayor"),
    );
  });

  it("keeps the cause labels equal to the Spanish catalog", () => {
    expect(CAUSE_LABELS).toEqual(esMessages.intake.causes);
  });

  it("writes a single day the same way as the text part, capitalized", () => {
    expect(html({ fechaInicio: "2026-12-08", fechaFin: "2026-12-08" })).toMatch(
      detailRow("Fechas de ausencia", "El día 8 de diciembre de 2026"),
    );
  });

  it("lists each subject and group of this teacher only", () => {
    const doc = html({ clases: [groupA, groupB] });
    expect(doc).toContain("Asignaturas y grupos a su cargo");
    expect(doc).toMatch(/>MAT101 Matematica I, grupo A<\/td>/);
    expect(doc).toMatch(/>FIS101 Fisica I, grupo B<\/td>/);
    expect(html({ clases: [groupA] })).not.toContain("FIS101");
  });

  it("lists the name of each attached document", () => {
    const doc = html({ adjuntos: ["constancia.pdf", "receta.png"] });
    expect(doc).toContain("Documentos adjuntos");
    expect(doc).toMatch(/>constancia\.pdf<\/td>/);
    expect(doc).toMatch(/>receta\.png<\/td>/);
    expect(doc.indexOf("Documentos adjuntos")).toBeGreaterThan(
      doc.indexOf("Asignaturas y grupos a su cargo"),
    );
  });

  it("leaves the documents list out when nothing is attached", () => {
    expect(html({ adjuntos: [] })).not.toContain("Documentos adjuntos");
  });

  it("carries the RN-18 warning, with the discretion note only for force majeure", () => {
    expect(html()).toContain(RN18_WARNING);
    expect(html()).not.toContain(RN18_DISCRETION_NOTE);
    expect(html({ causa: "fuerza_mayor" })).toContain(
      `${RN18_WARNING} ${RN18_DISCRETION_NOTE}`,
    );
  });

  it("closes with the thanks and the institutional footer, in reading order", () => {
    const doc = html();
    const order = [
      "Buenos días",
      ">Estudiante</td>",
      "Asignaturas y grupos a su cargo",
      "Documentos adjuntos",
      RN18_WARNING,
      "Gracias de antemano.",
      "Secretaría Académica · Facultad de Ingeniería y Arquitectura · Universidad Americana (UAM)",
      "Este es un aviso automático de Justifia; no responda a este correo.",
    ].map((needle) => doc.indexOf(needle));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("references the brand image by content id and attaches it inline", () => {
    const message = buildRemissionMessage(input());
    expect(message.html).toContain('src="cid:uam-fia-logo"');
    expect(message.html).toMatch(
      /<img [^>]*alt="Universidad Americana \(UAM\)[^"]*Facultad de Ingeniería y Arquitectura"/,
    );
    expect(message.attachments).toHaveLength(1);
    const [logo] = message.attachments;
    expect(logo.contentId).toBe("uam-fia-logo");
    expect(logo.contentType).toBe("image/png");
    expect(logo.filename).toBe("uam-fia-logo.png");
    expect([...logo.content.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it("loads nothing from the network and has no link: no remote image, script or tracking pixel", () => {
    const doc = html();
    expect(doc).not.toMatch(/src="(?!cid:)/);
    expect(doc).not.toMatch(/url\(/);
    expect(doc).not.toMatch(/<img[^>]*(width|height)="1"/);
    expect(doc).not.toMatch(/<a\s|href=/i);
  });

  it("escapes every value that comes from data", () => {
    const doc = html({
      estudianteNombre: 'Ana <script>alert("x")</script> & Cía',
      estudianteCif: "<b>2021</b>",
      clases: [
        {
          asignaturaId: 1,
          codigo: "<i>X1</i>",
          nombre: "Redes & 'Datos'",
          numeroGrupo: '"2"',
        },
      ],
      adjuntos: ["<img src=x onerror=alert(1)>.pdf"],
    });
    expect(doc).not.toContain("<script");
    expect(doc).not.toContain("<b>2021");
    expect(doc).not.toContain("<i>X1");
    expect(doc).not.toContain("<img src=x");
    expect(doc).toContain(
      "Ana &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; Cía",
    );
    expect(doc).toContain("&lt;b&gt;2021&lt;/b&gt;");
    expect(doc).toContain(
      "&lt;i&gt;X1&lt;/i&gt; Redes &amp; &#39;Datos&#39;, grupo &quot;2&quot;",
    );
    expect(doc).toContain("&lt;img src=x onerror=alert(1)&gt;.pdf");
  });

  it("collapses line breaks and header-injection characters, as the text part does", () => {
    const doc = html({
      estudianteNombre: "Carlos\r\nBcc: x@y.z Ruiz",
      adjuntos: ["a\r\n\u0007b.pdf"],
    });
    expect(doc).toContain("Carlos Bcc: x@y.z Ruiz (CIF 2021-0042)");
    expect(doc).toContain(">a b.pdf</td>");
    expect(doc).not.toMatch(/Carlos[\r\n]/);
  });
});

describe("buildRemissionMessage plain-text part", () => {
  it("keeps the whole plain-text part as it was before the HTML part existed", () => {
    expect(
      buildRemissionMessage(
        input({
          causa: "fuerza_mayor",
          clases: [groupA, groupB],
          adjuntos: ["constancia.pdf", "receta.png"],
        }),
      ).text,
    ).toBe(
      [
        `Buenos días, su apoyo en justificar la inasistencia de Carlos Ruiz por motivos de fuerza mayor, del 3 al 5 de marzo de 2026.`,
        "",
        "Estudiante: Carlos Ruiz (CIF 2021-0042)",
        "",
        "Asignaturas y grupos a su cargo:",
        "- MAT101 Matematica I, grupo A",
        "- FIS101 Fisica I, grupo B",
        "",
        "Documentos adjuntos:",
        "- constancia.pdf",
        "- receta.png",
        "",
        `${RN18_WARNING} ${RN18_DISCRETION_NOTE}`,
        "",
        "Gracias de antemano.",
      ].join("\n"),
    );
  });
});
