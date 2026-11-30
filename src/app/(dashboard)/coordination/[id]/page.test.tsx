import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  messages,
  sessionFor,
  type Locale,
} from "@/app/(dashboard)/review/test-support";
import { ACCESS_DENIED_PATH, PASSWORD_CHANGE_PATH } from "@/lib/auth/routes";
import { rolesUsuario } from "@/lib/validations/auth";

vi.mock("server-only", () => ({}));

const {
  redirectMock,
  notFoundMock,
  getSessionMock,
  scopeMock,
  detailMock,
  readMock,
  signalsMock,
  marksMock,
  state,
} = vi.hoisted(() => ({
  redirectMock: vi.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
  notFoundMock: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
  getSessionMock: vi.fn(),
  scopeMock: vi.fn(),
  detailMock: vi.fn(),
  readMock: vi.fn(),
  signalsMock: vi.fn(),
  marksMock: vi.fn(),
  state: { locale: "en" as Locale },
}));

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
  notFound: notFoundMock,
}));
vi.mock("next/link", async () =>
  (await import("@/app/(dashboard)/review/test-support")).linkDouble(),
);
vi.mock("@/lib/auth/cookies", () => ({ getSession: getSessionMock }));
vi.mock("@/lib/data/coordination-scope", () => ({
  resolveCoordinationScope: scopeMock,
}));
vi.mock("@/lib/data/coordination-queue", () => ({
  getCoordinationDetail: detailMock,
}));
vi.mock("@/lib/data/request-reads", () => ({ recordRequestRead: readMock }));
vi.mock("@/lib/data/signals", () => ({ loadSignals: signalsMock }));
vi.mock("@/lib/data/document-marks-read", () => ({
  listDocumentMarks: marksMock,
}));
vi.mock("@/app/(dashboard)/coordination/[id]/actions", () => ({
  answerEscalationAction: vi.fn(),
}));
vi.mock("next-intl/server", async () =>
  (await import("@/app/(dashboard)/review/test-support")).serverIntl(state),
);

const CLASS = {
  asignaturaId: 1,
  codigo: "MAT-101",
  nombre: "Calculo",
  numeroGrupo: "2",
  docenteNombre: "Pedro Ruiz",
};

function escalation(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    kind: "escalation",
    id: 9,
    solicitudId: 41,
    estado: "en_revision_coordinacion",
    motivo: "sospecha_documento",
    nota: "La firma del medico no coincide con el sello.",
    creadoEn: new Date("2026-10-14T15:00:00.000Z"),
    estudiante: {
      nombre: "Ana Lopez",
      cif: "2021-0042",
      carrera: "Ingenieria de Sistemas",
    },
    causa: "medica",
    fechaInicio: "2026-10-05",
    fechaFin: "2026-10-07",
    clases: [CLASS],
    documentos: [
      {
        id: 31,
        nombreOriginal: "constancia.pdf",
        tipoDetectado: "application/pdf",
        tamanoBytes: 2048,
        creadoEn: new Date("2026-10-08T14:00:00Z"),
      },
    ],
    ...overrides,
  };
}

function notice(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    kind: "notice",
    id: 12,
    solicitudId: 41,
    estado: "aprobada",
    creadoEn: new Date("2026-10-14T15:00:00.000Z"),
    estudiante: {
      nombre: "Ana Lopez",
      cif: "2021-0042",
      carrera: "Ingenieria de Sistemas",
    },
    docenteNombre: "Marta Ruiz",
    comunicadoEl: "2026-10-13",
    nota: "Supera el limite de faltas.",
    ...overrides,
  };
}

// What the loader hands the page: the full report, evidence included. The page
// must project it before rendering, so none of these values may reach the DOM.
const SIGNAL_REPORT = {
  verdict: "review_carefully",
  results: [
    {
      signal: "rn07",
      outcome: "present",
      evidence: {
        kind: "timing",
        presented: "2026-10-14",
        deadline: "2026-10-13",
      },
    },
    {
      signal: "rn09",
      outcome: "absent",
      evidence: {
        kind: "incoherent",
        documents: [
          { documentId: 31, issueDate: "2026-10-09", restTo: "2026-10-12" },
        ],
      },
    },
    { signal: "rn10", outcome: "not_evaluable", reason: "extraction_pending" },
    {
      signal: "rn11",
      outcome: "present",
      evidence: { kind: "documents", documentIds: [31] },
    },
    {
      signal: "rn12",
      outcome: "absent",
      evidence: { kind: "documents", documentIds: [] },
    },
    { signal: "rn13", outcome: "not_evaluable", reason: "not_registered" },
    {
      signal: "rn14",
      outcome: "not_evaluable",
      reason: "no_period",
    },
    {
      signal: "rn26",
      outcome: "present",
      evidence: { kind: "repeated", references: [58] },
    },
  ],
  notEvaluable: [
    { signal: "rn10", reason: "extraction_pending" },
    { signal: "rn13", reason: "not_registered" },
    { signal: "rn14", reason: "no_period" },
  ],
};

// What the narrow read hands the page: the type and marks only.
const MARKS = {
  degraded: false,
  data: [
    {
      documentoId: 31,
      nombreOriginal: "constancia.pdf",
      type: "constancia_medica",
      hasSignature: false,
      hasSeal: true,
    },
  ],
};

let Page: (props: {
  params: Promise<{ id: string }>;
}) => Promise<React.ReactNode>;

async function renderPage(id = "9") {
  const ui = await Page({ params: Promise.resolve({ id }) });
  return render(
    <NextIntlClientProvider
      locale={state.locale}
      messages={messages[state.locale]}
      onError={(error) => {
        throw error;
      }}
    >
      {ui}
    </NextIntlClientProvider>,
  );
}

const en = messages.en.coordination.detail;

beforeAll(async () => {
  // The first dynamic import transforms the whole page tree.
  Page = (await import("@/app/(dashboard)/coordination/[id]/page")).default;
}, 60_000);

beforeEach(() => {
  state.locale = "en";
  redirectMock.mockClear();
  notFoundMock.mockClear();
  getSessionMock.mockReset();
  getSessionMock.mockResolvedValue(sessionFor("coordinacion"));
  scopeMock.mockReset();
  scopeMock.mockResolvedValue({ kind: "carrera", carreraId: 4 });
  detailMock.mockReset();
  detailMock.mockResolvedValue(escalation());
  readMock.mockReset();
  readMock.mockResolvedValue(undefined);
  signalsMock.mockReset();
  signalsMock.mockResolvedValue({ data: SIGNAL_REPORT, degraded: false });
  marksMock.mockReset();
  marksMock.mockResolvedValue(MARKS);
});

describe("CoordinationDetailPage access (RNF-01, ES-9)", () => {
  it("reads the scope for the session user and the detail by escalation id", async () => {
    await renderPage("9");

    expect(scopeMock).toHaveBeenCalledWith(7, "coordinacion");
    expect(detailMock).toHaveBeenCalledWith(
      { kind: "carrera", carreraId: 4 },
      9,
    );
  });

  it.each(rolesUsuario.filter((r) => r !== "coordinacion"))(
    "sends %s to /denied with no scope read, no data and no audit row",
    async (rol) => {
      getSessionMock.mockResolvedValue(sessionFor(rol));

      await expect(renderPage()).rejects.toThrow(
        `REDIRECT:${ACCESS_DENIED_PATH}`,
      );

      expect(scopeMock).not.toHaveBeenCalled();
      expect(detailMock).not.toHaveBeenCalled();
      expect(readMock).not.toHaveBeenCalled();
    },
  );

  it("sends an anonymous caller to /login and a flagged session to the change screen", async () => {
    getSessionMock.mockResolvedValue(null);
    await expect(renderPage()).rejects.toThrow("REDIRECT:/login");

    getSessionMock.mockResolvedValue(sessionFor("coordinacion", true));
    await expect(renderPage()).rejects.toThrow(
      `REDIRECT:${PASSWORD_CHANGE_PATH}`,
    );
    expect(detailMock).not.toHaveBeenCalled();
  });

  it.each(["abc", "0", "-3", "1.5", "9007199254740993", ""])(
    "answers notFound for the malformed id %j before any read",
    async (id) => {
      await expect(renderPage(id)).rejects.toThrow("NOT_FOUND");

      expect(scopeMock).not.toHaveBeenCalled();
      expect(detailMock).not.toHaveBeenCalled();
      expect(readMock).not.toHaveBeenCalled();
    },
  );

  it("answers notFound, with no data read and no audit row, for a coordinacion without a career", async () => {
    scopeMock.mockResolvedValue({ kind: "none" });

    await expect(renderPage()).rejects.toThrow("NOT_FOUND");

    expect(detailMock).not.toHaveBeenCalled();
    expect(readMock).not.toHaveBeenCalled();
  });

  it("answers notFound with no audit row when the data layer finds nothing (another career, answered, a draft, unknown)", async () => {
    detailMock.mockResolvedValue(null);

    await expect(renderPage("404")).rejects.toThrow("NOT_FOUND");

    expect(readMock).not.toHaveBeenCalled();
  });

  it("answers notFound for a record of a draft request even if the data layer returned it", async () => {
    detailMock.mockResolvedValue(escalation({ estado: "borrador" }));

    await expect(renderPage()).rejects.toThrow("NOT_FOUND");
    expect(readMock).not.toHaveBeenCalled();
  });
});

describe("CoordinationDetailPage: a special case (E18)", () => {
  it("shows the special-case reason label and the answer form, like a suspicion", async () => {
    detailMock.mockResolvedValue(escalation({ motivo: "caso_especial" }));

    await renderPage();

    const escalated = screen.getByRole("region", {
      name: en.sections.escalation,
    });
    expect(
      within(escalated).getByText(
        messages.en.review.escalation.reasons.caso_especial,
      ),
    ).toBeInTheDocument();
    expect(
      within(escalated).getByText(
        "La firma del medico no coincide con el sello.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: en.sections.answer }),
    ).toBeInTheDocument();
  });
});

describe("CoordinationDetailPage: the motive otro (FE-9)", () => {
  it("shows the label Other, the description note and the answer form, like the other motives", async () => {
    detailMock.mockResolvedValue(
      escalation({
        motivo: "otro",
        nota: "Situación familiar que el reglamento no prevé.",
      }),
    );

    await renderPage();

    const escalated = screen.getByRole("region", {
      name: en.sections.escalation,
    });
    expect(
      within(escalated).getByText(messages.en.review.escalation.reasons.otro),
    ).toBeInTheDocument();
    expect(messages.en.review.escalation.reasons.otro).toBe("Other");
    expect(
      within(escalated).getByText(
        "Situación familiar que el reglamento no prevé.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: en.sections.answer }),
    ).toBeInTheDocument();
  });
});

describe("CoordinationDetailPage: an open escalation (E1, E3, RNF-02)", () => {
  it("shows the student, the cause, the dates, the reason, the note and the time", async () => {
    await renderPage();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Request of Ana Lopez",
    );
    const student = screen.getByRole("region", {
      name: en.sections.student,
    });
    expect(within(student).getByText("Ana Lopez")).toBeInTheDocument();
    expect(within(student).getByText("2021-0042")).toBeInTheDocument();
    expect(
      within(student).getByText("Ingenieria de Sistemas"),
    ).toBeInTheDocument();

    const request = screen.getByRole("region", { name: en.sections.request });
    expect(
      within(request).getByText(messages.en.intake.causes.medica),
    ).toBeInTheDocument();
    expect(within(request).getByText(/Oct 5, 2026/)).toBeInTheDocument();

    const escalated = screen.getByRole("region", {
      name: en.sections.escalation,
    });
    expect(
      within(escalated).getByText(
        messages.en.review.escalation.reasons.sospecha_documento,
      ),
    ).toBeInTheDocument();
    expect(
      within(escalated).getByText(
        "La firma del medico no coincide con el sello.",
      ),
    ).toBeInTheDocument();
    expect(
      within(escalated).getByText(/Oct 14, 2026, 9:00 AM/),
    ).toBeInTheDocument();
  });

  it("shows the subjects with group and teacher", async () => {
    await renderPage();

    expect(screen.getByText(/MAT-101/)).toBeInTheDocument();
    expect(screen.getByText(/Pedro Ruiz/)).toBeInTheDocument();
  });

  it("views each document inline through the authenticated route, with a new-tab link", async () => {
    await renderPage();

    const view = screen.getByRole("button", {
      name: /View.*constancia\.pdf/,
    });
    expect(document.querySelector("iframe")).toBeNull();
    await userEvent.click(view);
    expect(document.querySelector("iframe")).toHaveAttribute(
      "src",
      "/api/intake/documents/31?modo=ver",
    );
    const tab = screen.getByRole("link", {
      name: messages.en.review.detail.documents.openNewTab,
    });
    expect(tab).toHaveAttribute("href", "/api/intake/documents/31?modo=ver");
    expect(tab).toHaveAttribute("target", "_blank");
    expect(tab).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("offers the answer form and nothing to approve, reject, return or escalate", async () => {
    await renderPage();

    expect(
      screen.getByRole("button", {
        name: messages.en.coordination.answer.dialog.trigger,
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /approve|reject/i }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: /escalat/i })).toBeNull();
  });

  it("never shows the student email, the consent or a decision history", async () => {
    await renderPage();

    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/@|Consent|Email|History|decision/i);
  });

  it("links back to the list without prefetching it", async () => {
    await renderPage();

    const back = screen.getByRole("link", { name: en.back });
    expect(back).toHaveAttribute("href", "/coordination");
    expect(back).toHaveAttribute("data-prefetch", "false");
  });

  it("renders in neutral Spanish", async () => {
    state.locale = "es";

    await renderPage();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Solicitud de Ana Lopez",
    );
  });
});

describe("CoordinationDetailPage: a notice (E10)", () => {
  beforeEach(() => detailMock.mockResolvedValue(notice()));

  it("shows the student, the teacher, the communicated date and the note", async () => {
    await renderPage("12");

    const section = screen.getByRole("region", { name: en.sections.notice });
    expect(within(section).getByText("Marta Ruiz")).toBeInTheDocument();
    expect(within(section).getByText(/Oct 13, 2026/)).toBeInTheDocument();
    expect(
      within(section).getByText("Supera el limite de faltas."),
    ).toBeInTheDocument();
    expect(
      within(
        screen.getByRole("region", { name: en.sections.student }),
      ).getByText("2021-0042"),
    ).toBeInTheDocument();
  });

  it("shows a no-note text when the report has no note", async () => {
    detailMock.mockResolvedValue(notice({ nota: null }));

    await renderPage("12");

    expect(screen.getByText(en.noNote)).toBeInTheDocument();
  });

  it("has no documents, cause, dates, subjects or answer form", async () => {
    await renderPage("12");

    expect(
      screen.queryByRole("region", { name: en.sections.request }),
    ).toBeNull();
    expect(
      screen.queryByRole("region", { name: en.sections.answer }),
    ).toBeNull();
    expect(
      screen.queryByRole("region", {
        name: messages.en.review.detail.sections.documents,
      }),
    ).toBeNull();
    expect(
      screen.queryByRole("region", {
        name: messages.en.review.detail.sections.subjects,
      }),
    ).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link", { name: /View/ })).toBeNull();
  });

  it("explains that no answer is needed", async () => {
    await renderPage("12");

    expect(screen.getByText(en.noticeDescription)).toBeInTheDocument();
  });
});

describe("CoordinationDetailPage audited read (RNF-06, SR-11)", () => {
  it("writes exactly one solicitud.consultada row with the coordinator as actor and the request state", async () => {
    await renderPage();

    expect(readMock).toHaveBeenCalledTimes(1);
    expect(readMock).toHaveBeenCalledWith(7, 41, "en_revision_coordinacion");
  });

  it("writes the row of a notice with the state of its request", async () => {
    detailMock.mockResolvedValue(notice());

    await renderPage("12");

    expect(readMock).toHaveBeenCalledTimes(1);
    expect(readMock).toHaveBeenCalledWith(7, 41, "aprobada");
  });

  it("writes the row after the data loaded, never before", async () => {
    await renderPage();

    expect(detailMock.mock.invocationCallOrder[0]).toBeLessThan(
      readMock.mock.invocationCallOrder[0],
    );
  });

  it("returns no data when the audit insert fails", async () => {
    readMock.mockRejectedValue(new Error("audit down"));

    await expect(renderPage()).rejects.toThrow("audit down");
  });
});

describe("CoordinationDetailPage validation signals (RF-05, RN-15, RN-26, RNF-01)", () => {
  const sig = messages.en.review.signals;
  const signalsRegion = () => screen.getByRole("region", { name: sig.title });
  const noSignals = () =>
    expect(
      screen.queryByRole("region", { name: sig.title }),
    ).not.toBeInTheDocument();

  it("loads the signals of an open escalation by its request, with no reference scope, before the audited read", async () => {
    await renderPage();

    expect(signalsMock).toHaveBeenCalledTimes(1);
    expect(signalsMock).toHaveBeenCalledWith({
      solicitudId: 41,
      referenceScope: { kind: "none" },
    });
    expect(signalsMock.mock.invocationCallOrder[0]).toBeLessThan(
      readMock.mock.invocationCallOrder[0],
    );
  });

  it("renders the section after the documents and before the answer form", async () => {
    await renderPage();

    const documents = screen.getByRole("region", {
      name: messages.en.review.detail.sections.documents,
    });
    const answer = screen.getByRole("region", { name: en.sections.answer });
    expect(
      documents.compareDocumentPosition(signalsRegion()) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      signalsRegion().compareDocumentPosition(answer) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("shows the verdict, each outcome in words and the reason labels, from the projection (Outcomes and labels only)", async () => {
    await renderPage();

    const region = signalsRegion();
    expect(within(region).getByRole("status")).toHaveTextContent(
      "Suggestion: Review carefully",
    );
    for (const [signal, outcome] of [
      ["rn07", "present"],
      ["rn09", "absent"],
      ["rn11", "present"],
      ["rn12", "absent"],
      ["rn26", "present"],
    ] as const) {
      const term = within(region).getByText(sig.names[signal], {
        selector: "dt",
      });
      expect(term.nextElementSibling).toHaveTextContent(sig.outcomes[outcome]);
    }
    expect(region).toHaveTextContent(sig.reasons.extraction_pending);
    expect(region).toHaveTextContent(sig.reasons.no_period);
    expect(region).toHaveTextContent(sig.reasons.not_registered);
    // The note only explains, so it opens from the "i" next to the title.
    await userEvent.click(
      within(region).getByRole("button", {
        name: messages.en.common.moreInfo,
      }),
    );
    expect(await screen.findByText(sig.coordinationNote)).toBeInTheDocument();
  });

  it("shows no extracted value, date, count or document id of the report (Verdict shown, no extracted values)", async () => {
    await renderPage();

    const text = signalsRegion().textContent ?? "";
    expect(text).not.toMatch(/Oct|2026|Presented|deadline|threshold/i);
    expect(text).not.toMatch(/issued|rest ends|Absence|31/);
  });

  it("shows RN-26 as present with no number, count or link, whether the match is in the career or not (RN-26 match never gives a reference)", async () => {
    await renderPage();

    const region = signalsRegion();
    expect(within(region).queryAllByRole("link")).toHaveLength(0);
    expect(region).not.toHaveTextContent(/58|Request \d|earlier request/);
    expect(
      within(region).queryAllByRole("button", {
        name: (name) => name !== messages.en.common.moreInfo,
      }),
    ).toHaveLength(0);
  });

  it("leaves the answer form and the escalation unchanged with RN-26 present (Answer unaffected)", async () => {
    await renderPage();

    expect(
      screen.getByRole("button", {
        name: messages.en.coordination.answer.dialog.trigger,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: en.sections.answer }),
    ).toBeInTheDocument();
  });

  it("renders the rest, the answer form and the degraded notice when the read is degraded (Read failure)", async () => {
    signalsMock.mockResolvedValue({ data: null, degraded: true });

    await renderPage();

    expect(within(signalsRegion()).getByText(sig.degraded)).toBeInTheDocument();
    expect(signalsRegion()).not.toHaveTextContent("Suggestion");
    expect(
      screen.getByRole("region", { name: en.sections.student }),
    ).toHaveTextContent("Ana Lopez");
    expect(
      screen.getByRole("region", { name: en.sections.answer }),
    ).toBeInTheDocument();
    expect(readMock).toHaveBeenCalledTimes(1);
  });

  it("renders the rest, the answer form and the degraded notice when the read throws, logging the error name only", async () => {
    signalsMock.mockRejectedValue(new Error("connection lost"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await renderPage();

    expect(within(signalsRegion()).getByText(sig.degraded)).toBeInTheDocument();
    expect(signalsRegion()).not.toHaveTextContent("connection lost");
    expect(
      screen.getByRole("region", { name: en.sections.answer }),
    ).toBeInTheDocument();
    expect(console.error).toHaveBeenCalledWith("signals_read_failed", {
      solicitudId: 41,
      code: "Error",
    });
    vi.restoreAllMocks();
  });

  it("neither loads nor renders the section on a notice (Notices and the list carry none)", async () => {
    detailMock.mockResolvedValue(notice());

    await renderPage("12");

    expect(signalsMock).not.toHaveBeenCalled();
    noSignals();
    expect(document.body.textContent).not.toMatch(/Suggestion/);
  });

  it.each([
    ["another career, an answered suspicion or an unknown id", null],
    ["a draft", escalation({ estado: "borrador" })],
  ])(
    "answers notFound and never calls the loader for %s (Other careers and ids)",
    async (_label, found) => {
      detailMock.mockResolvedValue(found);

      await expect(renderPage("404")).rejects.toThrow("NOT_FOUND");

      expect(signalsMock).not.toHaveBeenCalled();
      expect(readMock).not.toHaveBeenCalled();
    },
  );

  it("never calls the loader for a coordinator without a career, a malformed id or another role", async () => {
    scopeMock.mockResolvedValue({ kind: "none" });
    await expect(renderPage()).rejects.toThrow("NOT_FOUND");
    scopeMock.mockResolvedValue({ kind: "carrera", carreraId: 4 });
    await expect(renderPage("abc")).rejects.toThrow("NOT_FOUND");
    getSessionMock.mockResolvedValue(sessionFor("secretaria"));
    await expect(renderPage()).rejects.toThrow(
      `REDIRECT:${ACCESS_DENIED_PATH}`,
    );

    expect(signalsMock).not.toHaveBeenCalled();
  });

  it("adds no audit row: the only read is the existing one (No audit row)", async () => {
    await renderPage();

    expect(readMock).toHaveBeenCalledTimes(1);
    expect(readMock).toHaveBeenCalledWith(7, 41, "en_revision_coordinacion");
  });

  it("renders in neutral Spanish with the coordination note", async () => {
    state.locale = "es";

    await renderPage();

    const region = screen.getByRole("region", {
      name: messages.es.review.signals.title,
    });
    expect(region).toHaveTextContent("Sugerencia: Revisar con cuidado");
    await userEvent.click(
      within(region).getByRole("button", {
        name: messages.es.common.moreInfo,
      }),
    );
    expect(
      await screen.findByText(messages.es.review.signals.coordinationNote),
    ).toBeInTheDocument();
  });

  it("decides access through the shared helper and projects before rendering", async () => {
    const { readFileSync } = await import("node:fs");
    const text = readFileSync(
      "src/app/(dashboard)/coordination/[id]/page.tsx",
      "utf8",
    );

    expect(text).toContain("signalsAccess(");
    expect(text).toContain("toCoordinationView(");
    expect(text).not.toMatch(/\.rol\s*[!=]==?|rolesUsuario|isCoordinacion/);
  });
});

describe("CoordinationDetailPage document type and marks (MD-30, RF-10 c, RNF-01, RNF-02)", () => {
  const marksRegion = () =>
    screen.getByRole("region", { name: en.sections.marks });
  const noMarks = () =>
    expect(
      screen.queryByRole("region", { name: en.sections.marks }),
    ).not.toBeInTheDocument();

  it("reads the marks of an open escalation by its request, before the audited read (Type and marks shown read-only)", async () => {
    await renderPage();

    expect(marksMock).toHaveBeenCalledTimes(1);
    expect(marksMock).toHaveBeenCalledWith(41);
    expect(marksMock.mock.invocationCallOrder[0]).toBeLessThan(
      readMock.mock.invocationCallOrder[0],
    );
  });

  it("shows the type, the firma and the sello as text, with no control", async () => {
    await renderPage();

    const region = marksRegion();
    const read = (label: string) =>
      within(region).getByText(label, { selector: "dt" }).nextElementSibling;
    expect(read(en.marks.type)).toHaveTextContent("Medical certificate");
    expect(read(en.marks.signature)).toHaveTextContent("No");
    expect(read(en.marks.seal)).toHaveTextContent("Yes");
    expect(
      within(region).queryAllByRole("button", {
        name: (name) => name !== messages.en.common.moreInfo,
      }),
    ).toHaveLength(0);
    expect(within(region).queryAllByRole("link")).toHaveLength(0);
    expect(within(region).queryAllByRole("textbox")).toHaveLength(0);
  });

  it("renders the block after the signals and before the answer form", async () => {
    await renderPage();

    const signals = screen.getByRole("region", {
      name: messages.en.review.signals.title,
    });
    const answer = screen.getByRole("region", { name: en.sections.answer });
    expect(
      signals.compareDocumentPosition(marksRegion()) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      marksRegion().compareDocumentPosition(answer) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("reads Sin registrar for a type and marks not registered, in neutral Spanish (Unregistered data reads as such)", async () => {
    state.locale = "es";
    marksMock.mockResolvedValue({
      degraded: false,
      data: [
        {
          documentoId: 31,
          nombreOriginal: "constancia.pdf",
          type: null,
          hasSignature: null,
          hasSeal: null,
        },
      ],
    });

    await renderPage();

    const es = messages.es.coordination.detail;
    const region = screen.getByRole("region", { name: es.sections.marks });
    for (const label of [es.marks.type, es.marks.signature, es.marks.seal]) {
      expect(
        within(region).getByText(label, { selector: "dt" }).nextElementSibling,
      ).toHaveTextContent("Sin registrar");
    }
  });

  it("shows no name, issuer, date or rest, and the block holds none (Registered values stay hidden)", async () => {
    marksMock.mockResolvedValue({
      degraded: false,
      data: [
        {
          ...MARKS.data[0],
          studentName: "Ana Lopez",
          issuer: "Clinica Central",
          issueDate: "2026-10-19",
          restFrom: "2026-10-19",
          restTo: "2026-10-23",
        },
      ],
    });

    await renderPage();

    const text = marksRegion().textContent ?? "";
    expect(text).not.toMatch(/Ana Lopez|Clinica Central|Oct|2026/);
    expect(text).not.toMatch(/issuer|rest|issue date/i);
  });

  it("renders the rest, the answer form and the degraded notice when the read is degraded (fail-soft)", async () => {
    marksMock.mockResolvedValue({ data: [], degraded: true });

    await renderPage();

    expect(
      within(marksRegion()).getByText(en.marksDegraded),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: en.sections.student }),
    ).toHaveTextContent("Ana Lopez");
    expect(
      screen.getByRole("region", { name: en.sections.answer }),
    ).toBeInTheDocument();
    expect(readMock).toHaveBeenCalledTimes(1);
  });

  it("neither reads nor renders the block on a notice, whose request has no documents (Notices and the list carry none)", async () => {
    detailMock.mockResolvedValue(notice());

    await renderPage("12");

    expect(marksMock).not.toHaveBeenCalled();
    noMarks();
  });

  it.each([
    ["another career, an answered suspicion or an unknown id", null],
    ["a draft", escalation({ estado: "borrador" })],
  ])(
    "answers notFound and never reads the marks for %s (the same access as the signals)",
    async (_label, found) => {
      detailMock.mockResolvedValue(found);

      await expect(renderPage("404")).rejects.toThrow("NOT_FOUND");

      expect(marksMock).not.toHaveBeenCalled();
      expect(readMock).not.toHaveBeenCalled();
    },
  );

  it("never reads the marks for a coordinator without a career, a malformed id or another role", async () => {
    scopeMock.mockResolvedValue({ kind: "none" });
    await expect(renderPage()).rejects.toThrow("NOT_FOUND");
    scopeMock.mockResolvedValue({ kind: "carrera", carreraId: 4 });
    await expect(renderPage("abc")).rejects.toThrow("NOT_FOUND");
    getSessionMock.mockResolvedValue(sessionFor("secretaria"));
    await expect(renderPage()).rejects.toThrow(
      `REDIRECT:${ACCESS_DENIED_PATH}`,
    );

    expect(marksMock).not.toHaveBeenCalled();
  });

  it("adds no audit row: the only read is the existing one (No audit row)", async () => {
    await renderPage();

    expect(readMock).toHaveBeenCalledTimes(1);
    expect(readMock).toHaveBeenCalledWith(7, 41, "en_revision_coordinacion");
  });

  it("decides the block through the one access helper of the signals", async () => {
    const { readFileSync } = await import("node:fs");
    const text = readFileSync(
      "src/app/(dashboard)/coordination/[id]/page.tsx",
      "utf8",
    );

    expect(text.match(/signalsAccess\(/g)).toHaveLength(1);
    expect(text).toContain("listDocumentMarks(");
    expect(text).not.toMatch(/\.rol\s*[!=]==?|rolesUsuario|isCoordinacion/);
  });
});
