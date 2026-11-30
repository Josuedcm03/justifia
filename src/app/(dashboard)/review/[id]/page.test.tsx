import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  messages,
  sessionFor,
  type Locale,
} from "@/app/(dashboard)/review/test-support";
import { ACCESS_DENIED_PATH, PASSWORD_CHANGE_PATH } from "@/lib/auth/routes";
import { DEFAULT_PARAMETERS } from "@/lib/parameters/registry";
import { rolesUsuario } from "@/lib/validations/auth";

vi.mock("server-only", () => ({}));

const {
  redirectMock,
  notFoundMock,
  getSessionMock,
  scopeMock,
  detailMock,
  readMock,
  remissionsMock,
  accountsMock,
  extractionsMock,
  configuredMock,
  signalsMock,
  parametersMock,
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
  remissionsMock: vi.fn(),
  accountsMock: vi.fn(),
  extractionsMock: vi.fn(),
  configuredMock: vi.fn(),
  signalsMock: vi.fn(),
  parametersMock: vi.fn(),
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
vi.mock("@/lib/data/request-scope", () => ({ resolveRequestScope: scopeMock }));
vi.mock("@/lib/data/solicitud-detail", () => ({
  getRequestDetail: detailMock,
}));
vi.mock("@/lib/data/request-reads", () => ({ recordRequestRead: readMock }));
vi.mock("@/lib/data/remision", () => ({ listRemissions: remissionsMock }));
vi.mock("@/lib/data/solicitud-escalation", () => ({
  coordinationAccountsOf: accountsMock,
}));
vi.mock("@/app/(dashboard)/review/[id]/escalation-actions", () => ({
  escalateRequestAction: vi.fn(),
  recordExcessReportAction: vi.fn(),
  resendEscalationNoticeAction: vi.fn(),
}));
vi.mock("@/lib/data/extraction", () => ({ listExtractions: extractionsMock }));
vi.mock("@/lib/data/signals", () => ({ loadSignals: signalsMock }));
// The loader is the only source of the calendar and the RN-08 rules (A11).
vi.mock("@/lib/parameters/loader", () => ({
  getNormativeParameters: parametersMock,
}));
vi.mock("@/lib/extraction/configured", () => ({
  isExtractionConfigured: configuredMock,
}));
vi.mock("@/app/(dashboard)/review/[id]/remission-actions", () => ({
  resendRemissionAction: vi.fn(),
}));
vi.mock("@/app/(dashboard)/review/[id]/document-data-actions", () => ({
  saveDocumentDataAction: vi.fn(),
}));
vi.mock("@/app/(dashboard)/review/[id]/actions", () => ({
  decideAction: vi.fn(),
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

function detail(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 12,
    estado: "pendiente",
    causa: "medica",
    fechaInicio: "2026-10-05",
    fechaFin: "2026-10-07",
    presentadaEn: new Date("2026-10-08T15:00:00Z"),
    reenviadaEn: null,
    plazoInicioEn: null,
    estudiante: {
      nombre: "Ana Lopez",
      cif: "2021-0042",
      carrera: "Ingenieria de Sistemas",
      correo: "ana@uam.edu.ni",
    },
    // 14:05 on 8 October 2026 in America/Managua.
    consentimiento: {
      version: "2026-10-20",
      en: new Date("2026-10-08T20:05:00Z"),
    },
    clases: [
      CLASS,
      {
        ...CLASS,
        asignaturaId: 2,
        codigo: "FIS-200",
        nombre: "Fisica",
        docenteNombre: null,
      },
    ],
    documentos: [
      {
        id: 31,
        nombreOriginal: "constancia.pdf",
        tipoDetectado: "application/pdf",
        tamanoBytes: 2048,
        creadoEn: new Date("2026-10-08T14:00:00Z"),
      },
    ],
    documentosRetirados: [],
    formatoEspecial: false,
    formato: null,
    decisiones: [],
    revisiones: [],
    escalamientos: [],
    reportes: [],
    ...overrides,
  };
}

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
    { signal: "rn09", outcome: "not_evaluable", reason: "extraction_pending" },
    { signal: "rn10", outcome: "not_evaluable", reason: "extraction_pending" },
    {
      signal: "rn11",
      outcome: "present",
      evidence: { kind: "documents", documentIds: [31] },
    },
    { signal: "rn12", outcome: "not_evaluable", reason: "not_registered" },
    { signal: "rn13", outcome: "not_evaluable", reason: "not_registered" },
    { signal: "rn14", outcome: "not_evaluable", reason: "extraction_pending" },
    {
      signal: "rn26",
      outcome: "absent",
      evidence: { kind: "repeated", references: [] },
    },
  ],
  notEvaluable: [
    { signal: "rn09", reason: "extraction_pending" },
    { signal: "rn10", reason: "extraction_pending" },
    { signal: "rn12", reason: "not_registered" },
    { signal: "rn13", reason: "not_registered" },
    { signal: "rn14", reason: "extraction_pending" },
  ],
};

type Props = { params: Promise<{ id: string }> };
let Page: (props: Props) => Promise<React.ReactNode>;

async function renderPage(id = "12") {
  const ui = await Page({ params: Promise.resolve({ id }) });
  return render(
    <NextIntlClientProvider
      locale={state.locale}
      messages={messages[state.locale]}
      timeZone="America/Managua"
      onError={(error) => {
        throw error;
      }}
    >
      {ui}
    </NextIntlClientProvider>,
  );
}

const en = messages.en.review.detail;
const dec = messages.en.review.decision;

/** The "i" next to a title is a button too; the controls are the others. */
const controlsOf = (root: HTMLElement) =>
  within(root).queryAllByRole("button", {
    name: (name) => name !== messages.en.common.moreInfo,
  });

/** The line under the title: the request, its state and its deadline. */
const headerLine = () =>
  screen.getByText(/^Request 12, presented/).parentElement as HTMLElement;

/** Opens the "i" of a section so its explanation shows. */
async function openHint(root: HTMLElement) {
  await userEvent.click(
    within(root).getByRole("button", { name: messages.en.common.moreInfo }),
  );
}

beforeAll(async () => {
  Page = (await import("@/app/(dashboard)/review/[id]/page")).default;
}, 60_000);

beforeEach(() => {
  state.locale = "en";
  redirectMock.mockClear();
  notFoundMock.mockClear();
  getSessionMock.mockReset();
  getSessionMock.mockResolvedValue(sessionFor("secretaria"));
  scopeMock.mockReset();
  scopeMock.mockResolvedValue({ kind: "facultad", facultadId: 4 });
  detailMock.mockReset();
  detailMock.mockResolvedValue(detail());
  readMock.mockReset();
  readMock.mockResolvedValue(undefined);
  remissionsMock.mockReset();
  remissionsMock.mockResolvedValue([]);
  accountsMock.mockReset();
  accountsMock.mockResolvedValue({
    carreraNombre: "Ingenieria de Sistemas",
    cuentas: 1,
  });
  extractionsMock.mockReset();
  extractionsMock.mockResolvedValue({ data: [], degraded: false });
  configuredMock.mockReset();
  configuredMock.mockReturnValue(true);
  signalsMock.mockReset();
  signalsMock.mockResolvedValue({ data: SIGNAL_REPORT, degraded: false });
  parametersMock.mockReset();
  parametersMock.mockResolvedValue({
    values: DEFAULT_PARAMETERS,
    fallback: [],
    degraded: false,
  });
});

describe("ReviewDetailPage access (RNF-01)", () => {
  it.each(rolesUsuario.filter((r) => r !== "secretaria"))(
    "sends %s to /denied with no scope read, no data and no audit row",
    async (rol) => {
      getSessionMock.mockResolvedValue(sessionFor(rol));

      await expect(renderPage()).rejects.toThrow(
        `REDIRECT:${ACCESS_DENIED_PATH}`,
      );

      expect(scopeMock).not.toHaveBeenCalled();
      expect(detailMock).not.toHaveBeenCalled();
      expect(readMock).not.toHaveBeenCalled();
      expect(extractionsMock).not.toHaveBeenCalled();
      expect(signalsMock).not.toHaveBeenCalled();
      expect(parametersMock).not.toHaveBeenCalled();
    },
  );

  it("sends an anonymous caller to /login and a flagged one to the change screen", async () => {
    getSessionMock.mockResolvedValue(null);
    await expect(renderPage()).rejects.toThrow("REDIRECT:/login");

    getSessionMock.mockResolvedValue(sessionFor("secretaria", true));
    await expect(renderPage()).rejects.toThrow(
      `REDIRECT:${PASSWORD_CHANGE_PATH}`,
    );
    expect(detailMock).not.toHaveBeenCalled();
  });

  it("reads the scope for the session user and loads the id from the URL", async () => {
    await renderPage("12");

    expect(scopeMock).toHaveBeenCalledWith(7, "secretaria");
    expect(detailMock).toHaveBeenCalledWith(
      { kind: "facultad", facultadId: 4 },
      12,
    );
  });

  it("is not found, with no data call, for a secretaria without a faculty", async () => {
    scopeMock.mockResolvedValue({ kind: "none" });

    await expect(renderPage()).rejects.toThrow("NOT_FOUND");
    expect(detailMock).not.toHaveBeenCalled();
    expect(readMock).not.toHaveBeenCalled();
  });

  it.each(["abc", "0", "-4", "1.5", "12abc", "", "99999999999999999999"])(
    "is not found for the malformed id %j without touching the data layer",
    async (id) => {
      await expect(renderPage(id)).rejects.toThrow("NOT_FOUND");

      expect(detailMock).not.toHaveBeenCalled();
      expect(readMock).not.toHaveBeenCalled();
    },
  );

  it("is not found, and writes no audit row, when the request is out of scope, a draft or unknown", async () => {
    detailMock.mockResolvedValue(null);

    await expect(renderPage()).rejects.toThrow("NOT_FOUND");
    expect(readMock).not.toHaveBeenCalled();
    expect(signalsMock).not.toHaveBeenCalled();
  });
});

describe("ReviewDetailPage content (RF-06, RF-08 b)", () => {
  it("shows the cause, dates, student snapshot and state", async () => {
    await renderPage();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Request from Ana Lopez",
    );
    const request = screen.getByRole("region", { name: en.sections.request });
    expect(request).toHaveTextContent("Medical");
    expect(request).toHaveTextContent("Oct 5, 2026 to Oct 7, 2026");
    // The state moved to the header line; the card no longer repeats it.
    expect(request).not.toHaveTextContent(en.states.pendiente);
    expect(headerLine()).toHaveTextContent(en.states.pendiente);
    const student = screen.getByRole("region", { name: en.sections.student });
    expect(student).toHaveTextContent("Ana Lopez");
    expect(student).toHaveTextContent("2021-0042");
    expect(student).toHaveTextContent("Ingenieria de Sistemas");
    expect(student).toHaveTextContent("ana@uam.edu.ni");
  });

  it("shows the recorded consent in the student section, in Managua time", async () => {
    await renderPage();

    const student = screen.getByRole("region", { name: en.sections.student });
    expect(student).toHaveTextContent(
      "Consent: version 2026-10-20, Oct 8, 2026",
    );
    expect(student.textContent).toMatch(/2:05\s?PM/);
  });

  it("says no consent is recorded for a request presented before consent existed", async () => {
    detailMock.mockResolvedValue(detail({ consentimiento: null }));

    await renderPage();

    const student = screen.getByRole("region", { name: en.sections.student });
    expect(student).toHaveTextContent(
      "Consent: not recorded (presented before consent existed)",
    );
    expect(within(student).queryByRole("alert")).toBeNull();
  });

  it("keeps showing the original consent after a correction and resubmission", async () => {
    detailMock.mockResolvedValue(
      detail({ reenviadaEn: new Date("2026-10-12T15:00:00Z") }),
    );

    await renderPage();

    const student = screen.getByRole("region", { name: en.sections.student });
    expect(student).toHaveTextContent(
      "Consent: version 2026-10-20, Oct 8, 2026",
    );
    expect(student).not.toHaveTextContent("Oct 12, 2026");
  });

  it("adds no audit row for the consent: one read per opened detail", async () => {
    await renderPage();

    expect(readMock).toHaveBeenCalledTimes(1);
    expect(readMock).toHaveBeenCalledWith(7, 12, "pendiente");
  });

  it("shows a single absence day once", async () => {
    detailMock.mockResolvedValue(detail({ fechaFin: "2026-10-05" }));

    await renderPage();

    const request = screen.getByRole("region", { name: en.sections.request });
    expect(request).toHaveTextContent("Oct 5, 2026");
    expect(request).not.toHaveTextContent(" to ");
  });

  it("lists the subjects with group and teacher, or that no teacher is assigned", async () => {
    await renderPage();

    const subjects = screen.getByRole("region", { name: en.sections.subjects });
    const items = within(subjects).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("MAT-101");
    expect(items[0]).toHaveTextContent("Calculo");
    expect(items[0]).toHaveTextContent("Group 2");
    expect(items[0]).toHaveTextContent("Teacher: Pedro Ruiz");
    expect(items[1]).toHaveTextContent(en.subject.noTeacher);
  });

  it("offers an inline view and Download for each current document through the authenticated route", async () => {
    await renderPage();

    const docs = screen.getByRole("region", { name: en.sections.documents });
    expect(docs).toHaveTextContent("constancia.pdf");
    const view = within(docs).getByRole("button", {
      name: "View constancia.pdf here",
    });
    expect(view).toHaveAttribute("aria-expanded", "false");
    // Nothing requests the audited route before the click.
    expect(docs.querySelector("iframe, img")).toBeNull();
    await userEvent.click(view);
    expect(docs.querySelector("iframe")).toHaveAttribute(
      "src",
      "/api/intake/documents/31?modo=ver",
    );
    expect(
      within(docs).getByRole("link", { name: "Download constancia.pdf" }),
    ).toHaveAttribute("href", "/api/intake/documents/31?modo=descarga");
  });

  it("says so when there are no documents", async () => {
    detailMock.mockResolvedValue(detail({ documentos: [] }));

    await renderPage();

    expect(
      within(
        screen.getByRole("region", { name: en.sections.documents }),
      ).getByText(en.documents.empty),
    ).toBeInTheDocument();
  });

  it("shows the state and the deadline with its date in the header line of a pending request", async () => {
    await renderPage();

    expect(headerLine()).toHaveTextContent(
      /Pending.*(On time|Due soon|Overdue) \([A-Z][a-z]{2} \d{1,2}\)/,
    );
    // Not in the card any more.
    expect(
      screen.getByRole("region", { name: en.sections.request }),
    ).not.toHaveTextContent(/On time|Due soon|Overdue/);
  });

  it("starts the deadline at the start a coordination answer stored (RN-08)", async () => {
    // Wednesday 14 October 2026, 09:00 in Managua.
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-10-14T15:00:00Z"),
    });
    try {
      // Presented Monday 12th: the base deadline is Wednesday 14th, due today.
      detailMock.mockResolvedValue(
        detail({ presentadaEn: new Date("2026-10-12T16:00:00Z") }),
      );
      const { unmount } = await renderPage();
      expect(headerLine()).toHaveTextContent("(Oct 14)");
      unmount();

      // The answer stored Thursday 15th: the deadline moves to Monday 19th.
      detailMock.mockResolvedValue(
        detail({
          presentadaEn: new Date("2026-10-12T16:00:00Z"),
          plazoInicioEn: new Date("2026-10-15T06:00:00Z"),
        }),
      );
      await renderPage();
      expect(headerLine()).toHaveTextContent("(Oct 19)");
    } finally {
      vi.useRealTimers();
    }
  });

  describe("the parameters in force (RR-QUEUE, NP-10, NP-15)", () => {
    // Wednesday 14 October 2026, 09:00 in Managua; presented Monday 12th.
    const NOW = new Date("2026-10-14T15:00:00Z");
    const presentedMonday = () =>
      detail({ presentadaEn: new Date("2026-10-12T16:00:00Z") });

    function inForce(overrides: Partial<typeof DEFAULT_PARAMETERS>) {
      parametersMock.mockResolvedValue({
        values: { ...DEFAULT_PARAMETERS, ...overrides },
        fallback: [],
        degraded: false,
      });
    }

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"], now: NOW });
      detailMock.mockResolvedValue(presentedMonday());
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("loads the parameters once for a pending request", async () => {
      await renderPage();

      expect(parametersMock).toHaveBeenCalledTimes(1);
    });

    it("reads no parameters for a request that shows no deadline", async () => {
      detailMock.mockResolvedValue(detail({ estado: "aprobada" }));

      await renderPage();

      expect(parametersMock).not.toHaveBeenCalled();
    });

    it("shows the deadline of the queue when remission days are 3 (Thursday, alert)", async () => {
      inForce({ remissionBusinessDays: 3 });

      await renderPage();

      expect(headerLine()).toHaveTextContent("Due soon (Oct 15)");
      expect(screen.getByText("Due soon (Oct 15)")).toHaveAttribute(
        "title",
        "Due within 1 business day",
      );
    });

    it("moves the deadline from Wednesday to Thursday when Tuesday joins the calendar", async () => {
      inForce({
        nonWorkingDays: [
          ...DEFAULT_PARAMETERS.nonWorkingDays,
          { fecha: "2026-10-13", descripcion: null },
        ],
      });

      await renderPage();

      expect(headerLine()).toHaveTextContent("(Oct 15)");
    });

    it.each([
      ["en", 0, "Due today"],
      ["en", 2, "Due within 2 business days"],
      ["es", 1, "Vence en 1 d\u00eda h\u00e1bil o menos"],
      ["es", 2, "Vence en 2 d\u00edas h\u00e1biles o menos"],
    ] as const)(
      "words the alert badge in %s for %d alert days: %s",
      async (locale, alertBusinessDays, text) => {
        state.locale = locale;
        // Remission 3 from Monday is Thursday: with Wednesday as today one
        // business day is left, inside every alert of 1 or more, and 0 only
        // on Thursday itself.
        inForce({ remissionBusinessDays: 3, alertBusinessDays });
        if (alertBusinessDays === 0) {
          vi.setSystemTime(new Date("2026-10-15T15:00:00Z"));
        }

        await renderPage();

        // The alert window is the hover wording of the due-soon badge.
        expect(screen.getByTitle(text)).toBeInTheDocument();
      },
    );
  });

  it("marks a resubmitted request with its resubmission date", async () => {
    detailMock.mockResolvedValue(
      detail({ reenviadaEn: new Date("2026-10-10T15:00:00Z") }),
    );

    await renderPage();

    const request = screen.getByRole("region", { name: en.sections.request });
    expect(request).toHaveTextContent(en.fields.resubmitted);
    expect(request).toHaveTextContent("Oct 10, 2026");
  });

  it("links back to the queue without prefetching", async () => {
    await renderPage();

    const back = screen.getByRole("link", { name: en.back });
    expect(back).toHaveAttribute("href", "/review");
    expect(back).toHaveAttribute("data-prefetch", "false");
  });

  it("renders in Spanish", async () => {
    state.locale = "es";

    await renderPage();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Solicitud de Ana Lopez",
    );
    expect(
      screen.getByRole("region", {
        name: messages.es.review.detail.sections.request,
      }),
    ).toHaveTextContent("Causa médica");
  });
});

describe("ReviewDetailPage decision panel (RF-07, RN-16)", () => {
  it("offers the three decisions only while the request is pending", async () => {
    await renderPage();

    const panel = screen.getByRole("region", { name: en.sections.decision });
    for (const name of [
      dec.approve.trigger,
      dec.return.trigger,
      dec.reject.trigger,
    ]) {
      expect(within(panel).getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it.each(["aprobada", "rechazada", "devuelta", "en_revision_coordinacion"])(
    "offers no decision control for a %s request",
    async (estado) => {
      detailMock.mockResolvedValue(detail({ estado }));

      await renderPage();

      expect(
        screen.queryByRole("region", { name: en.sections.decision }),
      ).toBeNull();
      for (const name of [
        dec.approve.trigger,
        dec.return.trigger,
        dec.reject.trigger,
      ]) {
        expect(screen.queryByRole("button", { name })).toBeNull();
      }
      expect(headerLine()).toHaveTextContent(
        en.states[estado as keyof typeof en.states],
      );
      // Only a pending request carries a deadline.
      expect(headerLine()).not.toHaveTextContent(/On time|Due soon|Overdue/);
    },
  );

  it("links from the header to the decision panel only while pending", async () => {
    await renderPage();

    const jump = screen.getByRole("link", { name: en.goToDecision });
    expect(jump).toHaveAttribute("href", "#decision-title");
    expect(document.getElementById("decision-title")).toHaveTextContent(
      en.sections.decision,
    );
  });

  it.each(["aprobada", "rechazada", "devuelta", "en_revision_coordinacion"])(
    "shows the status note and no jump link for a %s request (UX-05)",
    async (estado) => {
      detailMock.mockResolvedValue(detail({ estado }));

      await renderPage();

      expect(screen.queryByRole("link", { name: en.goToDecision })).toBeNull();
      expect(
        screen.getByText(en.statusNote[estado as keyof typeof en.statusNote]),
      ).toBeInTheDocument();
    },
  );

  it("shows no status note for a pending request", async () => {
    await renderPage();

    for (const note of Object.values(en.statusNote)) {
      expect(screen.queryByText(note)).toBeNull();
    }
  });

  it("prefills each dialog with the template rendered for this request", async () => {
    await renderPage();

    await userEvent.click(
      screen.getByRole("button", { name: dec.approve.trigger }),
    );
    const text = await screen.findByRole("textbox", { name: dec.textLabel });
    expect((text as HTMLTextAreaElement).value).toContain("Ana Lopez");
    expect((text as HTMLTextAreaElement).value).toContain("médicos");
    expect((text as HTMLTextAreaElement).value).toContain(
      "del 5 al 7 de octubre de 2026",
    );
  });
});

describe("ReviewDetailPage history (RF-06, RF-08 b)", () => {
  it("shows a clear note when there is no history", async () => {
    await renderPage();

    expect(
      within(
        screen.getByRole("region", { name: en.sections.history }),
      ).getByText(en.history.empty),
    ).toBeInTheDocument();
  });

  it("shows earlier decisions with template, reason, text, author and time", async () => {
    detailMock.mockResolvedValue(
      detail({
        decisiones: [
          {
            id: 1,
            tipo: "devuelta",
            plantillaCodigo: "devolucion.documento_ilegible",
            motivoCodigo: "documento_ilegible",
            texto: "Adjunte una copia legible.",
            revisionId: 5,
            secretariaNombre: "Rosa Mena",
            decididaEn: new Date("2026-10-09T15:00:00Z"),
          },
        ],
      }),
    );

    await renderPage();

    const history = screen.getByRole("region", { name: en.sections.history });
    expect(history).toHaveTextContent(en.states.devuelta);
    expect(history).toHaveTextContent(
      dec.templates.devolucion_documento_ilegible,
    );
    expect(history).toHaveTextContent(dec.reasons.documento_ilegible);
    expect(history).toHaveTextContent("Adjunte una copia legible.");
    expect(history).toHaveTextContent("Rosa Mena, Oct 9, 2026");
    expect(history).not.toHaveTextContent(en.history.empty);
  });

  it("shows an approval without text as such, and an unknown template code as is", async () => {
    detailMock.mockResolvedValue(
      detail({
        estado: "aprobada",
        decisiones: [
          {
            id: 2,
            tipo: "aprobada",
            plantillaCodigo: "plantilla.retirada",
            motivoCodigo: null,
            texto: null,
            revisionId: null,
            secretariaNombre: "Rosa Mena",
            decididaEn: new Date("2026-10-09T15:00:00Z"),
          },
        ],
      }),
    );

    await renderPage();

    const history = screen.getByRole("region", { name: en.sections.history });
    expect(history).toHaveTextContent(en.history.noText);
    expect(history).toHaveTextContent("plantilla.retirada");
  });

  it("shows the earlier versions with their classes and document count", async () => {
    detailMock.mockResolvedValue(
      detail({
        revisiones: [
          {
            id: 5,
            numero: 1,
            causa: "fuerza_mayor",
            fechaInicio: "2026-09-30",
            fechaFin: "2026-10-01",
            clases: [
              {
                asignaturaId: 9,
                codigo: "QUI-300",
                nombre: "Quimica",
                numeroGrupo: "1",
              },
            ],
            documentoIds: [30, 31],
            creadaEn: new Date("2026-10-09T15:00:00Z"),
          },
        ],
      }),
    );

    await renderPage();

    const history = screen.getByRole("region", { name: en.sections.history });
    expect(history).toHaveTextContent("Version 1");
    expect(history).toHaveTextContent("Other force majeure");
    expect(history).toHaveTextContent("Sep 30, 2026 to Oct 1, 2026");
    expect(history).toHaveTextContent("QUI-300");
    expect(history).toHaveTextContent("2 documents");
  });

  it("shows replaced documents as replaced, still viewable by staff", async () => {
    detailMock.mockResolvedValue(
      detail({
        documentosRetirados: [
          {
            id: 30,
            nombreOriginal: "borroso.jpg",
            tipoDetectado: "image/jpeg",
            tamanoBytes: 900,
            creadoEn: new Date("2026-10-07T14:00:00Z"),
            retiradoEn: new Date("2026-10-10T14:00:00Z"),
          },
        ],
      }),
    );

    await renderPage();

    const history = screen.getByRole("region", { name: en.sections.history });
    expect(history).toHaveTextContent("borroso.jpg");
    expect(history).toHaveTextContent("Replaced Oct 10, 2026");
    expect(
      within(history).getByRole("button", { name: "View borroso.jpg here" }),
    ).toHaveAttribute("aria-expanded", "false");
    const current = screen.getByRole("region", { name: en.sections.documents });
    expect(current).not.toHaveTextContent("borroso.jpg");
  });
});

const SNAPSHOT_CLASSES = [
  { asignaturaId: 1, codigo: "MAT-101", nombre: "Calculo", numeroGrupo: "2" },
  { asignaturaId: 2, codigo: "FIS-200", nombre: "Fisica", numeroGrupo: "2" },
];

function revision(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 5,
    numero: 1,
    causa: "medica",
    fechaInicio: "2026-10-05",
    fechaFin: "2026-10-07",
    clases: SNAPSHOT_CLASSES,
    documentoIds: [31],
    creadaEn: new Date("2026-10-09T15:00:00Z"),
    ...overrides,
  };
}

/** A request resubmitted after a return whose snapshot equals it. */
function resubmitted(overrides: Partial<Record<string, unknown>> = {}) {
  return detail({
    reenviadaEn: new Date("2026-10-12T15:00:00Z"),
    revisiones: [revision()],
    ...overrides,
  });
}

const changes = () => screen.getByRole("region", { name: en.changes.title });
const row = (label: string) =>
  within(changes()).getByText(label).closest("li") as HTMLElement;

describe("ReviewDetailPage changes since the return (RF-06, RF-08 b, SR-17)", () => {
  it("marks every section unchanged when the request equals the returned version", async () => {
    detailMock.mockResolvedValue(resubmitted());

    await renderPage();

    expect(row(en.changes.sections.causeDates)).toHaveTextContent(
      en.changes.marks.unchanged,
    );
    expect(row(en.changes.sections.subjects)).toHaveTextContent(
      en.changes.marks.unchanged,
    );
    expect(row(en.changes.sections.documents)).toHaveTextContent(
      en.changes.marks.unchanged,
    );
    expect(within(changes()).queryByText(en.changes.marks.changed)).toBeNull();
  });

  it("marks a replaced subject group as changed and keeps the other marks", async () => {
    detailMock.mockResolvedValue(
      resubmitted({
        revisiones: [
          revision({
            clases: [
              { ...SNAPSHOT_CLASSES[0], numeroGrupo: "1" },
              SNAPSHOT_CLASSES[1],
            ],
          }),
        ],
      }),
    );

    await renderPage();

    expect(row(en.changes.sections.subjects)).toHaveTextContent(
      en.changes.marks.changed,
    );
    expect(row(en.changes.sections.causeDates)).toHaveTextContent(
      en.changes.marks.unchanged,
    );
    expect(row(en.changes.sections.documents)).toHaveTextContent(
      en.changes.marks.unchanged,
    );
  });

  it("marks a changed cause or date as changed", async () => {
    detailMock.mockResolvedValue(
      resubmitted({ revisiones: [revision({ fechaFin: "2026-10-06" })] }),
    );

    await renderPage();

    expect(row(en.changes.sections.causeDates)).toHaveTextContent(
      en.changes.marks.changed,
    );
    expect(row(en.changes.sections.subjects)).toHaveTextContent(
      en.changes.marks.unchanged,
    );
  });

  it("lists the retired and the added documents by name, and not the kept one", async () => {
    detailMock.mockResolvedValue(
      resubmitted({
        revisiones: [revision({ documentoIds: [30, 31] })],
        documentos: [
          ...detail().documentos,
          {
            id: 32,
            nombreOriginal: "nuevo.pdf",
            tipoDetectado: "application/pdf",
            tamanoBytes: 900,
            creadoEn: new Date("2026-10-11T14:00:00Z"),
          },
        ],
        documentosRetirados: [
          {
            id: 30,
            nombreOriginal: "borroso.jpg",
            tipoDetectado: "image/jpeg",
            tamanoBytes: 900,
            creadoEn: new Date("2026-10-07T14:00:00Z"),
            retiradoEn: new Date("2026-10-11T14:00:00Z"),
          },
        ],
      }),
    );

    await renderPage();

    const section = changes();
    expect(row(en.changes.sections.documents)).toHaveTextContent(
      en.changes.marks.changed,
    );
    expect(
      within(section).getByRole("list", { name: en.changes.retired }),
    ).toHaveTextContent("borroso.jpg");
    expect(
      within(section).getByRole("list", { name: en.changes.added }),
    ).toHaveTextContent("nuevo.pdf");
    expect(section).not.toHaveTextContent("constancia.pdf");
  });

  it("names a document it cannot resolve with a fallback label", async () => {
    detailMock.mockResolvedValue(
      resubmitted({ revisiones: [revision({ documentoIds: [99, 31] })] }),
    );

    await renderPage();

    expect(
      within(changes()).getByRole("list", { name: en.changes.retired }),
    ).toHaveTextContent("Document 99");
  });

  it.each([
    ["ascending", [5, 6]],
    ["descending", [6, 5]],
  ])("compares with the latest version only (%s input)", async (_o, order) => {
    const first = revision({ id: 5, numero: 1, causa: "fuerza_mayor" });
    const second = revision({ id: 6, numero: 2 });
    detailMock.mockResolvedValue(
      resubmitted({
        revisiones: order.map((id) => (id === 5 ? first : second)),
      }),
    );

    await renderPage();

    expect(row(en.changes.sections.causeDates)).toHaveTextContent(
      en.changes.marks.unchanged,
    );
  });

  it("is the first section of the stack", async () => {
    detailMock.mockResolvedValue(resubmitted());

    await renderPage();

    expect(screen.getAllByRole("region")[0]).toBe(changes());
  });

  it("shows no flags for a first-time pending request", async () => {
    await renderPage();

    expect(screen.queryByRole("region", { name: en.changes.title })).toBeNull();
  });

  it.each([
    ["a revision without a resubmission", { revisiones: [revision()] }],
    ["a resubmission without a revision", { reenviadaEn: new Date() }],
    [
      "a request returned again",
      {
        estado: "devuelta",
        reenviadaEn: new Date("2026-10-12T15:00:00Z"),
        revisiones: [revision()],
      },
    ],
  ])("shows no flags for %s", async (_name, overrides) => {
    detailMock.mockResolvedValue(detail(overrides));

    await renderPage();

    expect(screen.queryByRole("region", { name: en.changes.title })).toBeNull();
  });

  it("is worded in Spanish with the same structure", async () => {
    state.locale = "es";
    detailMock.mockResolvedValue(
      resubmitted({ revisiones: [revision({ causa: "fuerza_mayor" })] }),
    );

    await renderPage();

    const es = messages.es.review.detail.changes;
    const section = screen.getByRole("region", { name: es.title });
    expect(section).toHaveTextContent(es.marks.changed);
    expect(section).toHaveTextContent(es.marks.unchanged);
  });

  it("writes exactly one audit row, and none when the comparison cannot be built", async () => {
    detailMock.mockResolvedValue(resubmitted());
    await renderPage();
    expect(readMock).toHaveBeenCalledTimes(1);
    expect(readMock).toHaveBeenCalledWith(7, 12, "pendiente");

    readMock.mockClear();
    detailMock.mockResolvedValue(
      resubmitted({ revisiones: [revision({ clases: null })] }),
    );
    await expect(renderPage()).rejects.toThrow();
    expect(readMock).not.toHaveBeenCalled();
  });
});

describe("ReviewDetailPage audited read (SR-11)", () => {
  it("writes exactly one read row for the session user, request and state", async () => {
    await renderPage();

    expect(readMock).toHaveBeenCalledTimes(1);
    expect(readMock).toHaveBeenCalledWith(7, 12, "pendiente");
  });

  it("audits a decided request with its own state", async () => {
    detailMock.mockResolvedValue(detail({ estado: "rechazada" }));

    await renderPage();

    expect(readMock).toHaveBeenCalledWith(7, 12, "rechazada");
  });

  it("writes no row when the data load throws", async () => {
    detailMock.mockRejectedValue(new Error("db down"));

    await expect(renderPage()).rejects.toThrow("db down");
    expect(readMock).not.toHaveBeenCalled();
  });

  it("writes no row when a derived value throws before the page is built", async () => {
    detailMock.mockResolvedValue(detail({ causa: null }));

    await expect(renderPage()).rejects.toThrow();
    expect(readMock).not.toHaveBeenCalled();
  });

  it("shows no data when the audit write fails", async () => {
    readMock.mockRejectedValue(new Error("audit down"));

    await expect(renderPage()).rejects.toThrow("audit down");
  });
});

describe("ReviewDetailPage remission section (RF-09 c)", () => {
  const REMISSION = {
    id: 31,
    docenteNombre: "Pedro Ruiz",
    correo: "pedro@uam.edu.ni",
    clases: [
      {
        asignaturaId: 1,
        codigo: "MAT-101",
        nombre: "Calculo",
        numeroGrupo: "2",
      },
    ],
    estado: "bloqueada",
    motivoCodigo: "formato_especial_faltante",
    enviadaEn: null,
    intentos: 0,
  };

  it("lists the remissions of an approved request, with the unassigned groups", async () => {
    detailMock.mockResolvedValue(detail({ estado: "aprobada" }));
    remissionsMock.mockResolvedValue([REMISSION]);

    await renderPage();

    expect(remissionsMock).toHaveBeenCalledWith(12);
    const section = screen.getByRole("region", {
      name: messages.en.review.remission.title,
    });
    expect(within(section).getByText("Pedro Ruiz")).toBeInTheDocument();
    expect(within(section).getByText("pedro@uam.edu.ni")).toBeInTheDocument();
    expect(
      within(section).getByText(/No teacher is identified for: FIS-200/),
    ).toBeInTheDocument();
  });

  it("offers the signed-format upload on a marked approval that has no format", async () => {
    detailMock.mockResolvedValue(
      detail({ estado: "aprobada", formatoEspecial: true }),
    );
    remissionsMock.mockResolvedValue([REMISSION]);

    await renderPage();

    const section = screen.getByRole("region", {
      name: messages.en.review.remission.title,
    });
    expect(
      within(section).getByRole("button", {
        name: messages.en.review.remission.upload.action,
      }),
    ).toBeInTheDocument();
  });

  it("hands the upload the maximum size in force, so its hint and pre-check state it (SD-LIMIT)", async () => {
    parametersMock.mockResolvedValue({
      values: { ...DEFAULT_PARAMETERS, maxDocumentMib: 5 },
      fallback: [],
      degraded: false,
    });
    detailMock.mockResolvedValue(
      detail({ estado: "aprobada", formatoEspecial: true }),
    );
    remissionsMock.mockResolvedValue([REMISSION]);

    await renderPage();

    expect(screen.getByText(/up to 5 MB/)).toBeInTheDocument();
  });

  it("shows the uploaded format by name, apart from the student's documents", async () => {
    detailMock.mockResolvedValue(
      detail({
        estado: "aprobada",
        formatoEspecial: true,
        formato: { id: 30, nombreOriginal: "firmado.pdf" },
      }),
    );
    remissionsMock.mockResolvedValue([REMISSION]);

    await renderPage();

    const section = screen.getByRole("region", {
      name: messages.en.review.remission.title,
    });
    expect(
      within(section).getByRole("link", { name: "firmado.pdf" }),
    ).toHaveAttribute("href", "/api/intake/documents/30");
    expect(
      within(section).queryByRole("button", {
        name: messages.en.review.remission.upload.action,
      }),
    ).not.toBeInTheDocument();
  });

  it("offers no upload for an approval that was not marked", async () => {
    detailMock.mockResolvedValue(detail({ estado: "aprobada" }));
    remissionsMock.mockResolvedValue([REMISSION]);

    await renderPage();

    expect(
      screen.queryByRole("button", {
        name: messages.en.review.remission.upload.action,
      }),
    ).not.toBeInTheDocument();
  });

  it("loads the remissions before the audited read and adds no audit row of its own", async () => {
    detailMock.mockResolvedValue(detail({ estado: "aprobada" }));

    await renderPage();

    expect(remissionsMock.mock.invocationCallOrder[0]).toBeLessThan(
      readMock.mock.invocationCallOrder[0],
    );
    expect(readMock).toHaveBeenCalledTimes(1);
  });

  it.each(["devuelta", "pendiente", "rechazada"])(
    "shows no section and reads no remission for a %s request",
    async (estado) => {
      detailMock.mockResolvedValue(detail({ estado }));

      await renderPage();

      expect(remissionsMock).not.toHaveBeenCalled();
      expect(
        screen.queryByRole("region", {
          name: messages.en.review.remission.title,
        }),
      ).not.toBeInTheDocument();
    },
  );
});

describe("ReviewDetailPage special-format mark (RN-19)", () => {
  const mark = messages.en.review.decision.approve.specialFormat;

  async function openApprove() {
    await userEvent.click(
      screen.getByRole("button", {
        name: messages.en.review.decision.approve.trigger,
      }),
    );
    return screen.findByRole("alertdialog");
  }

  it("offers the mark in the approve dialog of a fuerza_mayor request", async () => {
    detailMock.mockResolvedValue(detail({ causa: "fuerza_mayor" }));

    await renderPage();
    const dialog = await openApprove();

    expect(
      within(dialog).getByRole("checkbox", { name: mark.label }),
    ).toBeInTheDocument();
  });

  it("does not offer the mark for another cause", async () => {
    await renderPage();
    const dialog = await openApprove();

    expect(within(dialog).queryByRole("checkbox")).toBeNull();
  });
});

const esc = messages.en.review.escalation;
const rep = messages.en.review.report;

function escalationRecord(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 61,
    motivo: "sospecha_documento",
    nota: "El sello parece alterado.",
    autorNombre: "Rosa Lopez",
    creadoEn: new Date("2026-10-08T15:00:00Z"),
    respuesta: null,
    respondidaPorNombre: null,
    respondidaEn: null,
    notificacionEstado: "pendiente",
    notificacionMotivo: null,
    enviadaEn: null,
    ...overrides,
  };
}

function reportRecord(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 71,
    docenteNombre: "Luis Mora",
    comunicadoEl: "2026-10-09",
    nota: "Supera el limite de faltas.",
    registradoPorNombre: "Rosa Lopez",
    registradoEn: new Date("2026-10-10T16:00:00Z"),
    notificacionEstado: "pendiente",
    notificacionMotivo: null,
    enviadaEn: null,
    ...overrides,
  };
}

function remission(id: number, docenteNombre: string, estado = "enviada") {
  return {
    id,
    docenteNombre,
    correo: "docente@uam.edu.ni",
    clases: [],
    estado,
    motivoCodigo: null,
    enviadaEn: estado === "enviada" ? new Date("2026-10-09T15:00:00Z") : null,
    intentos: 0,
  };
}

describe("ReviewDetailPage escalate action (RF-10 a, E17)", () => {
  it("offers the escalation beside approve, return and reject while pendiente", async () => {
    await renderPage();

    const panel = screen.getByRole("region", { name: en.sections.decision });
    expect(
      within(panel).getByRole("button", { name: esc.dialog.trigger }),
    ).toBeInTheDocument();
    expect(controlsOf(panel)).toHaveLength(4);
    expect(accountsMock).toHaveBeenCalledWith(12);
  });

  it.each([1, 2])(
    "still offers it when the career has %i active coordination account(s), email or not",
    async (cuentas) => {
      accountsMock.mockResolvedValue({
        carreraNombre: "Ingenieria de Sistemas",
        cuentas,
      });

      await renderPage();

      expect(
        screen.getByRole("button", { name: esc.dialog.trigger }),
      ).toBeInTheDocument();
    },
  );

  it("shows it unavailable, naming the career, when there is no coordination account", async () => {
    accountsMock.mockResolvedValue({
      carreraNombre: "Ingenieria Civil",
      cuentas: 0,
    });

    await renderPage();

    const panel = screen.getByRole("region", { name: en.sections.decision });
    expect(
      within(panel).queryByRole("button", { name: esc.dialog.trigger }),
    ).toBeNull();
    expect(within(panel).getByRole("note")).toHaveTextContent(
      "Ingenieria Civil has no registered coordination; ask the administrator to create the account.",
    );
    // The three decisions stay available.
    expect(controlsOf(panel)).toHaveLength(3);
  });

  it("falls back to the snapshot career name when the student has no live career", async () => {
    accountsMock.mockResolvedValue(null);

    await renderPage();

    expect(screen.getByRole("note")).toHaveTextContent(
      "Ingenieria de Sistemas has no registered coordination",
    );
  });

  it.each(["aprobada", "rechazada", "devuelta", "en_revision_coordinacion"])(
    "offers no escalation and reads no account count for a %s request",
    async (estado) => {
      detailMock.mockResolvedValue(detail({ estado }));

      await renderPage();

      expect(
        screen.queryByRole("button", { name: esc.dialog.trigger }),
      ).toBeNull();
      expect(accountsMock).not.toHaveBeenCalled();
    },
  );
});

/** Every button but the inline document viewers, which decide nothing. */
function controlsOutsideDocuments() {
  const docs = screen.getByRole("region", { name: en.sections.documents });
  return screen
    .queryAllByRole("button")
    .filter(
      (button) =>
        !docs.contains(button) &&
        button.getAttribute("aria-label") !== messages.en.common.moreInfo,
    );
}

describe("ReviewDetailPage escalation history (RF-10, RN-16)", () => {
  it("shows the open escalation, its note and the notification status in coordination, with no decision control", async () => {
    detailMock.mockResolvedValue(
      detail({
        estado: "en_revision_coordinacion",
        escalamientos: [escalationRecord()],
      }),
    );

    await renderPage();

    const region = screen.getByRole("region", { name: esc.section.title });
    expect(region).toHaveTextContent("El sello parece alterado.");
    expect(region).toHaveTextContent(esc.notification.pendiente);
    expect(region).toHaveTextContent(esc.section.waiting);
    // Approve, reject, return and escalate are gone; the only control left,
    // besides the document viewers, is the resend of the notice that is still
    // pending (RF-10 b).
    expect(
      controlsOutsideDocuments().map((button) => button.textContent),
    ).toEqual([esc.resend.action]);
  });

  it("offers no control at all once the notice to coordination was sent", async () => {
    detailMock.mockResolvedValue(
      detail({
        estado: "en_revision_coordinacion",
        escalamientos: [
          escalationRecord({
            notificacionEstado: "enviada",
            enviadaEn: new Date("2026-10-08T15:05:00Z"),
          }),
        ],
      }),
    );

    await renderPage();

    expect(controlsOutsideDocuments()).toEqual([]);
  });

  it("shows the earlier escalation with its answer once the request is pendiente again", async () => {
    detailMock.mockResolvedValue(
      detail({
        escalamientos: [
          escalationRecord({
            respuesta: "El documento es autentico.",
            respondidaPorNombre: "Marta Gomez",
            respondidaEn: new Date("2026-10-09T21:00:00Z"),
          }),
        ],
      }),
    );

    await renderPage();

    const region = screen.getByRole("region", { name: esc.section.title });
    expect(region).toHaveTextContent("El documento es autentico.");
    expect(region).toHaveTextContent("Marta Gomez, Oct 9, 2026, 3:00 PM");
    // The decision panel is offered again.
    expect(
      screen.getByRole("region", { name: en.sections.decision }),
    ).toBeInTheDocument();
  });

  it("has no escalation section for a request that was never escalated", async () => {
    await renderPage();

    expect(
      screen.queryByRole("region", { name: esc.section.title }),
    ).toBeNull();
  });

  it("writes exactly one audited read however many escalations it lists", async () => {
    detailMock.mockResolvedValue(
      detail({
        escalamientos: [escalationRecord(), escalationRecord({ id: 62 })],
      }),
    );

    await renderPage();

    expect(readMock).toHaveBeenCalledTimes(1);
  });
});

describe("ReviewDetailPage coordination answer banner (FE-3, FE-4, RF-16 c)", () => {
  const ANSWER = {
    respuesta: "Verified with the teacher; the document is valid.",
    respondidaPorNombre: "Marta Gomez",
    // 15:00 on 9 October 2026 in America/Managua.
    respondidaEn: new Date("2026-10-09T21:00:00Z"),
  };
  const banner = () =>
    screen.queryByRole("region", { name: en.answerBanner.title });

  it.each([
    ["pendiente", "an answered escalation", true, [escalationRecord(ANSWER)]],
    ["pendiente", "no escalation", false, []],
    [
      "en_revision_coordinacion",
      "an answered one and an open one",
      false,
      [escalationRecord(ANSWER), escalationRecord({ id: 62 })],
    ],
    ["aprobada", "an answered escalation", false, [escalationRecord(ANSWER)]],
    ["rechazada", "an answered escalation", false, [escalationRecord(ANSWER)]],
    ["devuelta", "an answered escalation", false, [escalationRecord(ANSWER)]],
  ])(
    "for a %s request with %s the banner is shown: %s",
    async (estado, _records, shown, escalamientos) => {
      detailMock.mockResolvedValue(detail({ estado, escalamientos }));

      await renderPage();

      expect(banner() !== null).toBe(shown);
    },
  );

  it("shows the answer, its author and its date and time in Managua", async () => {
    detailMock.mockResolvedValue(
      detail({ escalamientos: [escalationRecord(ANSWER)] }),
    );

    await renderPage();

    expect(banner()).toHaveTextContent(ANSWER.respuesta);
    expect(banner()).toHaveTextContent("Marta Gomez, Oct 9, 2026, 3:00 PM");
  });

  it("comes before the request, the escalations and the decision panel", async () => {
    detailMock.mockResolvedValue(
      detail({ escalamientos: [escalationRecord(ANSWER)] }),
    );

    await renderPage();

    for (const name of [
      en.sections.request,
      esc.section.title,
      en.sections.decision,
    ]) {
      const later = screen.getByRole("region", { name });
      expect(
        banner()!.compareDocumentPosition(later) &
          Node.DOCUMENT_POSITION_FOLLOWING,
        name,
      ).toBeTruthy();
    }
  });

  it("quotes the later answer when two escalations were answered", async () => {
    detailMock.mockResolvedValue(
      detail({
        escalamientos: [
          escalationRecord({ ...ANSWER, respuesta: "First answer." }),
          escalationRecord({
            ...ANSWER,
            id: 62,
            respuesta: "Second answer.",
            respondidaPorNombre: "Pablo Cruz",
            respondidaEn: new Date("2026-10-12T16:30:00Z"),
          }),
        ],
      }),
    );

    await renderPage();

    expect(banner()).toHaveTextContent("Second answer.");
    expect(banner()).toHaveTextContent("Pablo Cruz");
    expect(banner()).not.toHaveTextContent("First answer.");
  });

  it("words the decision panel after the answer and no longer sends the secretary to escalate for an opinion", async () => {
    detailMock.mockResolvedValue(
      detail({ escalamientos: [escalationRecord(ANSWER)] }),
    );

    await renderPage();

    // The panel text is behind the "i" next to the title.
    await openHint(screen.getByRole("region", { name: en.sections.decision }));
    const description = await screen.findByText(
      en.decisionPanel.descriptionAnswered,
    );
    expect(description).toHaveTextContent("Coordination has already answered");
    expect(description.textContent).not.toMatch(/escalat/i);
    expect(screen.queryByText(en.decisionPanel.description)).toBeNull();
  });

  it.each([
    ["never escalated", []],
    ["escalated with no answer yet", [escalationRecord()]],
  ])("keeps today's decision copy for a request %s", async (_name, records) => {
    detailMock.mockResolvedValue(detail({ escalamientos: records }));

    await renderPage();

    await openHint(screen.getByRole("region", { name: en.sections.decision }));
    const description = await screen.findByText(en.decisionPanel.description);
    expect(description.textContent).toContain(esc.dialog.trigger);
    expect(screen.queryByText(en.decisionPanel.descriptionAnswered)).toBeNull();
  });

  it("offers approve, return, reject and escalate unchanged", async () => {
    detailMock.mockResolvedValue(
      detail({ escalamientos: [escalationRecord(ANSWER)] }),
    );

    await renderPage();

    const panel = screen.getByRole("region", { name: en.sections.decision });
    expect(controlsOf(panel).map((button) => button.textContent)).toEqual([
      dec.approve.trigger,
      dec.return.trigger,
      dec.reject.trigger,
      esc.dialog.trigger,
    ]);
  });

  it("shows the earlier answer in the escalate dialog, with its author and date", async () => {
    detailMock.mockResolvedValue(
      detail({ escalamientos: [escalationRecord(ANSWER)] }),
    );

    await renderPage();
    await userEvent.click(
      screen.getByRole("button", { name: esc.dialog.trigger }),
    );

    const note = within(await screen.findByRole("alertdialog")).getByRole(
      "note",
    );
    expect(note).toHaveTextContent(ANSWER.respuesta);
    expect(note).toHaveTextContent("Marta Gomez, Oct 9, 2026, 3:00 PM");
  });

  it("points the history to the escalations with the number of records", async () => {
    detailMock.mockResolvedValue(
      detail({
        escalamientos: [
          escalationRecord({ ...ANSWER }),
          escalationRecord({ ...ANSWER, id: 62 }),
        ],
      }),
    );

    await renderPage();

    const history = screen.getByRole("region", { name: en.sections.history });
    expect(history).toHaveTextContent("This request has 2 escalations");
    expect(
      within(history).getByRole("link", { name: en.history.escalationsLink }),
    ).toHaveAttribute("href", "#escalation-title");
  });

  it("writes exactly one audited read and no other row", async () => {
    detailMock.mockResolvedValue(
      detail({ escalamientos: [escalationRecord(ANSWER)] }),
    );

    await renderPage();

    expect(readMock).toHaveBeenCalledTimes(1);
    expect(readMock).toHaveBeenCalledWith(7, 12, "pendiente");
  });
});

describe("ReviewDetailPage absence reports (RF-15)", () => {
  const approved = (overrides: Partial<Record<string, unknown>> = {}) =>
    detail({ estado: "aprobada", ...overrides });

  it("offers the report action for the remitted teachers only and lists earlier reports", async () => {
    detailMock.mockResolvedValue(approved({ reportes: [reportRecord()] }));
    remissionsMock.mockResolvedValue([
      remission(31, "Luis Mora"),
      remission(32, "Pedro Ruiz", "pendiente"),
    ]);

    await renderPage();
    const region = screen.getByRole("region", { name: rep.section.title });
    expect(region).toHaveTextContent("Supera el limite de faltas.");
    await userEvent.click(
      within(region).getByRole("button", { name: rep.dialog.trigger }),
    );
    const dialog = await screen.findByRole("alertdialog");

    expect(
      within(
        within(dialog).getByRole("combobox", { name: rep.dialog.teacherLabel }),
      )
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual([rep.dialog.teacherPlaceholder, "Luis Mora", "Pedro Ruiz"]);
  });

  it("limits the report date to today in Managua", async () => {
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-10-15T03:00:00Z"),
    });
    try {
      detailMock.mockResolvedValue(approved());
      remissionsMock.mockResolvedValue([remission(31, "Luis Mora")]);

      await renderPage();
      await userEvent.click(
        screen.getByRole("button", { name: rep.dialog.trigger }),
      );
      const dialog = await screen.findByRole("alertdialog");

      // 03:00 UTC on the 15th is still the 14th at 21:00 in Managua.
      expect(
        within(dialog).getByLabelText(rep.dialog.dateLabel),
      ).toHaveAttribute("max", "2026-10-14");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the report list apart from the remission section, which a report does not change", async () => {
    remissionsMock.mockResolvedValue([remission(31, "Luis Mora")]);
    detailMock.mockResolvedValue(approved());
    const { unmount } = await renderPage();
    const before = screen.getByRole("region", {
      name: messages.en.review.remission.title,
    }).textContent;
    unmount();

    detailMock.mockResolvedValue(approved({ reportes: [reportRecord()] }));
    await renderPage();

    const remissionSection = screen.getByRole("region", {
      name: messages.en.review.remission.title,
    });
    expect(remissionSection.textContent).toBe(before);
    expect(remissionSection).not.toContainElement(
      screen.getByRole("region", { name: rep.section.title }),
    );
    expect(remissionSection).not.toHaveTextContent("Supera el limite");
  });

  it("offers no action, and says why, when no teacher has a remission", async () => {
    detailMock.mockResolvedValue(approved());

    await renderPage();

    expect(
      screen.queryByRole("button", { name: rep.dialog.trigger }),
    ).toBeNull();
    expect(screen.getByRole("note")).toHaveTextContent(rep.section.noTeachers);
  });

  it.each(["pendiente", "devuelta", "rechazada", "en_revision_coordinacion"])(
    "shows no report action or section for a %s request without reports",
    async (estado) => {
      detailMock.mockResolvedValue(detail({ estado }));

      await renderPage();

      expect(
        screen.queryByRole("region", { name: rep.section.title }),
      ).toBeNull();
      expect(
        screen.queryByRole("button", { name: rep.dialog.trigger }),
      ).toBeNull();
    },
  );
});

const COMPLETED_ROW = {
  state: "completada",
  studentName: "Maria Perez",
  issuer: "Clinica Central",
  issueDate: "2026-10-02",
  restFrom: "2026-10-05",
  restTo: "2026-10-07",
  restDays: 3,
};

function extractions(
  ...rows: (typeof COMPLETED_ROW | { state: string } | null)[]
) {
  return {
    degraded: false,
    data: rows.map((row, i) => ({
      documentoId: 31 + i,
      nombreOriginal: i === 0 ? "constancia.pdf" : `otro-${i}.pdf`,
      row,
      ocr: row,
      manual: null,
      marks: { type: null, hasSignature: null, hasSeal: null },
    })),
  };
}

const extractionRegion = () =>
  screen.getByRole("region", { name: en.sections.extraction });

describe("ReviewDetailPage extracted data (RF-11, RN-02, RNF-06)", () => {
  it("renders the section after the documents section", async () => {
    extractionsMock.mockResolvedValue(extractions(COMPLETED_ROW));

    await renderPage();

    const documents = screen.getByRole("region", {
      name: en.sections.documents,
    });
    const section = extractionRegion();
    expect(
      documents.compareDocumentPosition(section) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(section).toHaveTextContent("Clinica Central");
    expect(section).toHaveTextContent("Oct 5, 2026 to Oct 7, 2026 (3 days)");
  });

  it("loads the extractions for the opened request, before the audited read", async () => {
    extractionsMock.mockResolvedValue(extractions(COMPLETED_ROW));

    await renderPage();

    expect(extractionsMock).toHaveBeenCalledTimes(1);
    expect(extractionsMock).toHaveBeenCalledWith(12);
    expect(extractionsMock.mock.invocationCallOrder[0]).toBeLessThan(
      readMock.mock.invocationCallOrder[0],
    );
  });

  it("shows the snapshot name in the student section and the document name in this one", async () => {
    extractionsMock.mockResolvedValue(extractions(COMPLETED_ROW));

    await renderPage();

    const student = screen.getByRole("region", { name: en.sections.student });
    expect(student).toHaveTextContent("Ana Lopez");
    expect(student).not.toHaveTextContent("Maria Perez");
    expect(extractionRegion()).toHaveTextContent("Maria Perez");
    expect(extractionRegion()).not.toHaveTextContent("Ana Lopez");
  });

  it("passes the request state: a decided request never reads 'extracting'", async () => {
    detailMock.mockResolvedValue(detail({ estado: "aprobada" }));
    extractionsMock.mockResolvedValue(
      extractions({ state: "pendiente" }, null),
    );

    await renderPage();

    const text = messages.en.review.extraction.states;
    expect(extractionRegion()).not.toHaveTextContent(text.extracting);
    expect(
      within(extractionRegion()).getAllByText(text.unavailable),
    ).toHaveLength(2);
  });

  it("passes the configuration flag: one message, no extracting state", async () => {
    configuredMock.mockReturnValue(false);
    extractionsMock.mockResolvedValue(
      extractions(null, { state: "pendiente" }),
    );

    await renderPage();

    const text = messages.en.review.extraction.states;
    expect(
      within(extractionRegion()).getAllByText(text.notConfigured),
    ).toHaveLength(1);
    expect(extractionRegion()).not.toHaveTextContent(text.extracting);
  });

  it("renders the rest of the detail with the degraded notice when the read is degraded", async () => {
    extractionsMock.mockResolvedValue({ data: [], degraded: true });

    await renderPage();

    expect(
      within(extractionRegion()).getByText(
        messages.en.review.extraction.degraded,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: en.sections.student }),
    ).toHaveTextContent("Ana Lopez");
    expect(
      screen.getByRole("region", { name: en.sections.documents }),
    ).toHaveTextContent("constancia.pdf");
    expect(readMock).toHaveBeenCalledTimes(1);
  });

  it("renders the rest of the detail with the degraded notice when the read throws", async () => {
    extractionsMock.mockRejectedValue(new Error("connection lost"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await renderPage();

    expect(
      within(extractionRegion()).getByText(
        messages.en.review.extraction.degraded,
      ),
    ).toBeInTheDocument();
    expect(extractionRegion()).not.toHaveTextContent("connection lost");
    expect(
      screen.getByRole("region", { name: en.sections.student }),
    ).toHaveTextContent("Ana Lopez");
    expect(readMock).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  it("writes exactly one audit row, with the same arguments as before", async () => {
    extractionsMock.mockResolvedValue(extractions(COMPLETED_ROW));

    await renderPage();

    expect(readMock).toHaveBeenCalledTimes(1);
    expect(readMock).toHaveBeenCalledWith(7, 12, "pendiente");
  });

  it("renders in Spanish", async () => {
    state.locale = "es";
    extractionsMock.mockResolvedValue(extractions(COMPLETED_ROW));

    await renderPage();

    const region = screen.getByRole("region", {
      name: messages.es.review.detail.sections.extraction,
    });
    expect(region).toHaveTextContent("Clinica Central");
    expect(region).toHaveTextContent("3 días");
  });
});

describe("ReviewDetailPage manual data form (RF-14, MD-23, MD-26)", () => {
  const form = messages.en.review.extraction.form;
  const open = () =>
    within(extractionRegion()).queryAllByRole("button", { name: form.open });

  it("offers one form per document on a pendiente request, for the request that was opened", async () => {
    extractionsMock.mockResolvedValue(
      extractions(COMPLETED_ROW, { state: "pendiente" }),
    );

    await renderPage();

    expect(open()).toHaveLength(2);
    const user = userEvent.setup();
    await user.click(open()[1]);
    const opened = await within(extractionRegion()).findByRole("form");
    expect(
      (opened.querySelector('input[name="solicitudId"]') as HTMLInputElement)
        .value,
    ).toBe("12");
    expect(
      (opened.querySelector('input[name="documentoId"]') as HTMLInputElement)
        .value,
    ).toBe("32");
  });

  it.each(["aprobada", "rechazada", "devuelta", "en_revision_coordinacion"])(
    "offers no form on a %s request, and still shows the values",
    async (estado) => {
      detailMock.mockResolvedValue(detail({ estado }));
      extractionsMock.mockResolvedValue(extractions(COMPLETED_ROW));

      await renderPage();

      expect(open()).toHaveLength(0);
      expect(extractionRegion()).toHaveTextContent("Clinica Central");
      expect(within(extractionRegion()).queryAllByRole("textbox")).toHaveLength(
        0,
      );
    },
  );

  it("offers the form while extraction is not configured (RF-14 c)", async () => {
    configuredMock.mockReturnValue(false);
    extractionsMock.mockResolvedValue(extractions(null));

    await renderPage();

    expect(open()).toHaveLength(1);
    expect(
      within(extractionRegion()).getAllByText(
        messages.en.review.extraction.states.notConfigured,
      ),
    ).toHaveLength(1);
  });

  it("offers no form when the extraction read is degraded", async () => {
    extractionsMock.mockResolvedValue({ data: [], degraded: true });

    await renderPage();

    expect(open()).toHaveLength(0);
  });
});

describe("extracted data access (RNF-01)", () => {
  async function source(path: string) {
    const { readFileSync } = await import("node:fs");
    return readFileSync(path, "utf8");
  }

  it("keeps the access gate unchanged: one requireRole over rolesRevisores, no role check of its own", async () => {
    const text = await source("src/app/(dashboard)/review/[id]/page.tsx");

    expect(text.match(/requireRole\(/g)).toHaveLength(1);
    expect(text).toContain("requireRole(...rolesRevisores)");
    expect(text).not.toMatch(/\.rol\s*[!=]==?|rolesUsuario|isCoordinacion/);
  });

  it("gives the student detail no extraction read, section or type", async () => {
    const { readdirSync } = await import("node:fs");
    const dir = "src/app/(dashboard)/requests/[id]";
    const files = readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && /\.(ts|tsx)$/.test(e.name))
      .map((e) => `${dir}/${e.name}`);

    expect(files.length).toBeGreaterThan(1);
    for (const file of files) {
      expect(await source(file), file).not.toMatch(
        /listExtractions|extraction-section|lib\/data\/extraction|lib\/extraction/,
      );
    }
  });

  it("gives the student side no manual value, mark, type, form or action (MD-7)", async () => {
    const { readdirSync } = await import("node:fs");
    const dir = "src/app/(dashboard)/requests";
    const files = readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile() && /\.(ts|tsx)$/.test(e.name))
      .filter((e) => !/\.test\.(ts|tsx)$/.test(e.name))
      .map((e) => `${e.parentPath}/${e.name}`);

    expect(files.length).toBeGreaterThan(5);
    for (const file of files) {
      expect(await source(file), file).not.toMatch(
        /document-data|DocumentData|documentoDatoManual|tipoDocumento|tieneFirma|tieneSello|hasSignature|hasSeal/,
      );
    }
  });
});

describe("ReviewDetailPage validation signals (RF-05, RN-15, RNF-01)", () => {
  const signalsRegion = () =>
    screen.getByRole("region", { name: messages.en.review.signals.title });

  it.each([
    "pendiente",
    "aprobada",
    "devuelta",
    "rechazada",
    "en_revision_coordinacion",
  ])(
    "renders the section after the Extracted data section for a %s request",
    async (estado) => {
      detailMock.mockResolvedValue(detail({ estado }));
      extractionsMock.mockResolvedValue(extractions(COMPLETED_ROW));

      await renderPage();

      expect(
        extractionRegion().compareDocumentPosition(signalsRegion()) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(signalsRegion()).toHaveTextContent("Suggestion: Review carefully");
    },
  );

  it("shows the section even when the request has no extracted data section", async () => {
    await renderPage();

    expect(
      screen.queryByRole("region", { name: en.sections.extraction }),
    ).toBeNull();
    expect(signalsRegion()).toBeInTheDocument();
  });

  it("shows the eight entries and names the raising document by the label of the documents section", async () => {
    await renderPage();

    const region = signalsRegion();
    const sig = messages.en.review.signals;
    expect(region.querySelectorAll("dt")).toHaveLength(8);
    const rn11 = within(region).getByText(sig.names.rn11, {
      selector: "dt",
    }).nextElementSibling;
    expect(rn11).toHaveTextContent(sig.outcomes.present);
    expect(rn11).toHaveTextContent("constancia.pdf");
    for (const code of ["rn12", "rn13"] as const) {
      expect(
        within(region).getByText(sig.names[code], { selector: "dt" })
          .nextElementSibling,
      ).toHaveTextContent(sig.outcomes.not_evaluable);
    }
    expect(region).toHaveTextContent(sig.reasons.not_registered);
  });

  it("loads the signals for the opened request with the resolved scope, before the audited read", async () => {
    await renderPage();

    expect(signalsMock).toHaveBeenCalledTimes(1);
    expect(signalsMock).toHaveBeenCalledWith({
      solicitudId: 12,
      referenceScope: { kind: "facultad", facultadId: 4 },
    });
    expect(signalsMock.mock.invocationCallOrder[0]).toBeLessThan(
      readMock.mock.invocationCallOrder[0],
    );
  });

  it("offers the decision controls exactly as without the section", async () => {
    await renderPage();

    const panel = screen.getByRole("region", { name: en.sections.decision });
    expect(controlsOf(panel)).toHaveLength(4);
    expect(controlsOf(signalsRegion())).toHaveLength(0);
    expect(within(signalsRegion()).queryAllByRole("link")).toHaveLength(0);
  });

  it.each(["no_alerts", "inconclusive"])(
    "keeps the decision controls for the %s verdict",
    async (verdict) => {
      signalsMock.mockResolvedValue({
        data: { ...SIGNAL_REPORT, verdict },
        degraded: false,
      });

      await renderPage();

      expect(
        controlsOf(screen.getByRole("region", { name: en.sections.decision })),
      ).toHaveLength(4);
    },
  );

  it("renders the rest and the decision panel with the degraded notice when the read is degraded", async () => {
    signalsMock.mockResolvedValue({ data: null, degraded: true });

    await renderPage();

    expect(
      within(signalsRegion()).getByText(messages.en.review.signals.degraded),
    ).toBeInTheDocument();
    expect(signalsRegion()).not.toHaveTextContent("Suggestion");
    expect(
      screen.getByRole("region", { name: en.sections.student }),
    ).toHaveTextContent("Ana Lopez");
    expect(
      screen.getByRole("region", { name: en.sections.decision }),
    ).toBeInTheDocument();
    expect(readMock).toHaveBeenCalledTimes(1);
  });

  it("renders the rest and the decision panel with the degraded notice when the read throws", async () => {
    signalsMock.mockRejectedValue(new Error("connection lost"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await renderPage();

    expect(
      within(signalsRegion()).getByText(messages.en.review.signals.degraded),
    ).toBeInTheDocument();
    expect(signalsRegion()).not.toHaveTextContent("connection lost");
    expect(
      screen.getByRole("region", { name: en.sections.decision }),
    ).toBeInTheDocument();
    expect(readMock).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith("signals_read_failed", {
      solicitudId: 12,
      code: "Error",
    });
    vi.restoreAllMocks();
  });

  it("writes exactly one audit row, the existing one", async () => {
    await renderPage();

    expect(readMock).toHaveBeenCalledTimes(1);
    expect(readMock).toHaveBeenCalledWith(7, 12, "pendiente");
  });

  it("renders in Spanish", async () => {
    state.locale = "es";

    await renderPage();

    expect(
      screen.getByRole("region", {
        name: messages.es.review.signals.title,
      }),
    ).toHaveTextContent("Sugerencia: Revisar con cuidado");
  });

  it("decides access through the shared helper, with no role check of its own", async () => {
    const { readFileSync } = await import("node:fs");
    const text = readFileSync(
      "src/app/(dashboard)/review/[id]/page.tsx",
      "utf8",
    );

    expect(text).toContain("signalsAccess(");
    expect(text).not.toMatch(/\.rol\s*[!=]==?|rolesUsuario|isCoordinacion/);
  });
});
