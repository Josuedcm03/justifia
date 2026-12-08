import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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
  getSessionMock,
  scopeMock,
  queueMock,
  coordinationMock,
  approvedMock,
  queueReadMock,
  signalsMock,
  parametersMock,
  state,
} = vi.hoisted(() => ({
  redirectMock: vi.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
  getSessionMock: vi.fn(),
  scopeMock: vi.fn(),
  queueMock: vi.fn(),
  coordinationMock: vi.fn(),
  approvedMock: vi.fn(),
  queueReadMock: vi.fn(),
  signalsMock: vi.fn(),
  parametersMock: vi.fn(),
  state: { locale: "en" as Locale },
}));

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("next/link", async () =>
  (await import("@/app/(dashboard)/review/test-support")).linkDouble(),
);
// The REAL dal runs on a mocked session source, so the guard order is the
// production one.
vi.mock("@/lib/auth/cookies", () => ({ getSession: getSessionMock }));
vi.mock("@/lib/data/request-scope", () => ({ resolveRequestScope: scopeMock }));
vi.mock("@/lib/data/revision-queue", () => ({
  listReviewQueue: queueMock,
  listCoordinationQueue: coordinationMock,
  listApprovedRequests: approvedMock,
}));
vi.mock("@/lib/data/request-reads", () => ({
  recordQueueRead: queueReadMock,
}));
vi.mock("@/lib/data/signals", () => ({ loadSignals: signalsMock }));
// The loader is the only source of the calendar and the RN-08 rules (A11).
vi.mock("@/lib/parameters/loader", () => ({
  getNormativeParameters: parametersMock,
}));
vi.mock("next-intl/server", async () =>
  (await import("@/app/(dashboard)/review/test-support")).serverIntl(state),
);

function row(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 12,
    estudianteNombre: "Ana Lopez",
    estudianteCif: "2021-0042",
    estudianteCarrera: "Ingenieria de Sistemas",
    asignaturas: 3,
    asignaturaNombres: ["Calculo I", "Fisica", "Quimica"],
    clockStart: new Date("2026-10-08T15:00:00Z"),
    reenviada: false,
    deadline: "2026-10-12",
    status: "en_plazo",
    ...overrides,
  };
}

let Page: (props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) => Promise<React.ReactNode>;

async function renderPage(
  params: Record<string, string | string[] | undefined> = {},
) {
  const ui = await Page({ searchParams: Promise.resolve(params) });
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

const en = messages.en.review.queue;
/** The alert badge text at the Reglamento alert of 1 business day. */
const DUE_SOON = "Due within 1 business day";

beforeAll(async () => {
  // The first dynamic import transforms the whole page tree.
  Page = (await import("@/app/(dashboard)/review/page")).default;
}, 60_000);

beforeEach(() => {
  state.locale = "en";
  redirectMock.mockClear();
  getSessionMock.mockReset();
  getSessionMock.mockResolvedValue(sessionFor("secretaria"));
  scopeMock.mockReset();
  scopeMock.mockResolvedValue({ kind: "facultad", facultadId: 4 });
  queueMock.mockReset();
  queueMock.mockResolvedValue({ rows: [row()], calendarLoaded: true });
  coordinationMock.mockReset();
  coordinationMock.mockResolvedValue({ rows: [] });
  approvedMock.mockReset();
  approvedMock.mockResolvedValue({ rows: [] });
  queueReadMock.mockReset();
  queueReadMock.mockResolvedValue(undefined);
  signalsMock.mockReset();
  signalsMock.mockRejectedValue(new Error("the queue must never read signals"));
  parametersMock.mockReset();
  parametersMock.mockResolvedValue({
    values: DEFAULT_PARAMETERS,
    fallback: [],
    degraded: false,
  });
});

describe("ReviewQueuePage access (RNF-01)", () => {
  it("renders the queue for secretaria and reads the scope for the session user", async () => {
    await renderPage();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      en.title,
    );
    expect(scopeMock).toHaveBeenCalledWith(7, "secretaria");
    expect(queueMock).toHaveBeenCalledTimes(1);
  });

  it.each(rolesUsuario.filter((r) => r !== "secretaria"))(
    "sends %s to /denied with no scope read, no data and no audit row",
    async (rol) => {
      getSessionMock.mockResolvedValue(sessionFor(rol));

      await expect(renderPage()).rejects.toThrow(
        `REDIRECT:${ACCESS_DENIED_PATH}`,
      );

      expect(scopeMock).not.toHaveBeenCalled();
      expect(queueMock).not.toHaveBeenCalled();
      expect(queueReadMock).not.toHaveBeenCalled();
      expect(parametersMock).not.toHaveBeenCalled();
    },
  );

  it("sends an anonymous caller to /login", async () => {
    getSessionMock.mockResolvedValue(null);

    await expect(renderPage()).rejects.toThrow("REDIRECT:/login");
    expect(queueMock).not.toHaveBeenCalled();
    expect(parametersMock).not.toHaveBeenCalled();
  });

  it("sends a flagged secretaria to the change screen first", async () => {
    getSessionMock.mockResolvedValue(sessionFor("secretaria", true));

    await expect(renderPage()).rejects.toThrow(
      `REDIRECT:${PASSWORD_CHANGE_PATH}`,
    );
    expect(queueMock).not.toHaveBeenCalled();
  });
});

describe("ReviewQueuePage without a faculty (fail closed)", () => {
  beforeEach(() => {
    scopeMock.mockResolvedValue({ kind: "none" });
  });

  it("shows the alert banner and no data, no query and no audit row", async () => {
    await renderPage();

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(en.noFaculty.title);
    expect(alert).toHaveTextContent(en.noFaculty.message);
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText("Ana Lopez")).toBeNull();
    expect(queueMock).not.toHaveBeenCalled();
    expect(queueReadMock).not.toHaveBeenCalled();
    expect(parametersMock).not.toHaveBeenCalled();
  });
});

describe("ReviewQueuePage list (RF-06)", () => {
  it("shows the empty state, and still audits the open with a zero count", async () => {
    queueMock.mockResolvedValue({ rows: [], calendarLoaded: true });

    await renderPage();

    expect(screen.getByText(en.empty)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(queueReadMock).toHaveBeenCalledWith(7, 4, 0, "pendiente");
  });

  it("lists start date, student, CIF, career and subject count per row", async () => {
    queueMock.mockResolvedValue({
      rows: [
        row(),
        row({
          id: 13,
          estudianteNombre: "Luis Mora",
          estudianteCif: "2022-0100",
          estudianteCarrera: "Derecho",
          asignaturas: 1,
          asignaturaNombres: ["Quimica"],
        }),
      ],
      calendarLoaded: true,
    });

    await renderPage();

    const table = screen.getByRole("table");
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(headers).toEqual([
      en.columns.received,
      en.columns.student,
      en.columns.career,
      en.columns.subjects,
      en.columns.deadline,
      en.columns.action,
    ]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Oct 8, 2026");
    expect(rows[0]).toHaveTextContent("Ana Lopez");
    expect(rows[0]).toHaveTextContent("2021-0042");
    expect(rows[0]).toHaveTextContent("Ingenieria de Sistemas");
    // The first subject and the rest as "+N"; the full list is for screen
    // readers and the hover tooltip.
    expect(rows[0]).toHaveTextContent("Calculo I +2");
    expect(rows[0]).toHaveTextContent("Calculo I, Fisica, Quimica");
    expect(rows[1]).toHaveTextContent("Luis Mora");
    expect(rows[1]).toHaveTextContent("Quimica");
    expect(rows[1]).not.toHaveTextContent("+");
  });

  it("shows the number of subjects as 0 when the request has no class rows", async () => {
    queueMock.mockResolvedValue({
      rows: [row({ asignaturas: 0, asignaturaNombres: [] })],
      calendarLoaded: true,
    });

    await renderPage();

    expect(screen.getByRole("table")).toHaveTextContent("0 subjects");
  });

  it("repeats every row as a stacked card for narrow screens", async () => {
    await renderPage();

    const list = screen.getByRole("list", { name: en.caption });
    const card = within(list).getAllByRole("listitem")[0];
    expect(card).toHaveTextContent("Ana Lopez");
    expect(card).toHaveTextContent("2021-0042");
    // Cards have no hover, so they list every subject.
    expect(card).toHaveTextContent("Calculo I, Fisica, Quimica");
    expect(card).toHaveTextContent("Due Oct 12");
    expect(
      within(card).getByRole("link", { name: "Review request from Ana Lopez" }),
    ).toHaveAttribute("href", "/review/12");
  });

  it("marks a resubmitted request as such", async () => {
    queueMock.mockResolvedValue({
      rows: [row({ reenviada: true })],
      calendarLoaded: true,
    });

    await renderPage();

    expect(
      within(screen.getByRole("table")).getByText(en.resubmitted),
    ).toBeInTheDocument();
    expect(screen.getAllByText(en.resubmitted)).toHaveLength(2);
  });

  it("falls back to a label when the snapshot name is missing", async () => {
    queueMock.mockResolvedValue({
      rows: [row({ estudianteNombre: null, estudianteCif: null })],
      calendarLoaded: true,
    });

    await renderPage();

    expect(
      within(screen.getByRole("table")).getByText(en.unnamed),
    ).toBeInTheDocument();
  });

  it("never shows the absence cause (health data)", async () => {
    queueMock.mockResolvedValue({
      rows: [row({ causa: "medica", motivo: "Dengue" })],
      calendarLoaded: true,
    });

    await renderPage();

    expect(screen.queryByText(/medica/i)).toBeNull();
    expect(screen.queryByText(/dengue/i)).toBeNull();
    expect(screen.queryByText(/medical/i)).toBeNull();
  });

  it("renders in Spanish with the Spanish catalog", async () => {
    state.locale = "es";

    await renderPage();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      messages.es.review.queue.title,
    );
    expect(screen.getAllByText(/Calculo I/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Vence 12 oct/).length).toBeGreaterThan(0);
  });
});

describe("ReviewQueuePage search", () => {
  beforeEach(() => {
    queueMock.mockResolvedValue({
      rows: [
        row(),
        row({
          id: 13,
          estudianteNombre: "Luis Ruiz",
          estudianteCif: "2021-0099",
        }),
      ],
      calendarLoaded: true,
    });
  });

  it("lists only the rows that match the term in the URL", async () => {
    await renderPage({ q: "ruiz" });

    expect(screen.getByRole("search", { name: en.search.label })).toBeVisible();
    const table = screen.getByRole("table");
    expect(within(table).getByText("Luis Ruiz")).toBeInTheDocument();
    expect(within(table).queryByText("Ana Lopez")).toBeNull();
  });

  it("shows the no-results state with a clear link when nothing matches", async () => {
    await renderPage({ q: "zzz" });

    expect(screen.queryByRole("table")).toBeNull();
    expect(
      screen.getByRole("link", { name: en.noResults.clear }),
    ).toHaveAttribute("href", "/review");
  });

  it("searches the name and the CIF only, not the career", async () => {
    await renderPage({ q: "ingenieria" });

    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText("No results for “ingenieria”")).toBeInTheDocument();
  });

  it("keeps the toolbar inside the same frame as the table", async () => {
    await renderPage();

    const search = screen.getByRole("search", { name: en.search.label });
    const table = screen.getByRole("table");
    const frame = search.closest("div.md\\:overflow-hidden");
    expect(frame).not.toBeNull();
    expect(frame).toContainElement(table);
  });
});

describe("ReviewQueuePage career and deadline filters", () => {
  const rows = () => [
    row({ id: 1, status: "vencida" }),
    row({
      id: 2,
      estudianteNombre: "Luis Ruiz",
      estudianteCif: "2021-0099",
      estudianteCarrera: "Derecho",
      status: "por_vencer",
    }),
    row({
      id: 3,
      estudianteNombre: "Rosa Mena",
      estudianteCif: "2021-0100",
      estudianteCarrera: "Derecho",
      status: "en_plazo",
    }),
  ];

  beforeEach(() => {
    queueMock.mockResolvedValue({ rows: rows(), calendarLoaded: true });
  });

  const tableRows = () =>
    within(screen.getByRole("table"))
      .getAllByRole("row")
      .slice(1)
      .map((tr) => tr.textContent ?? "");

  it("offers every career present once, plus All, and the four deadline choices", async () => {
    await renderPage();

    const career = screen.getByLabelText(en.filters.career.label);
    expect(
      within(career)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual([en.filters.career.all, "Derecho", "Ingenieria de Sistemas"]);
    const deadline = screen.getByLabelText(en.filters.deadline.label);
    expect(
      within(deadline)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual([
      en.filters.deadline.all,
      en.filters.deadline.vencida,
      en.filters.deadline.por_vencer,
      en.filters.deadline.en_plazo,
    ]);
  });

  it("filters by career and marks the choice in the select", async () => {
    await renderPage({ carrera: "Derecho" });

    expect(tableRows()).toHaveLength(2);
    expect(tableRows().join(" ")).not.toContain("Ana Lopez");
    expect(screen.getByLabelText(en.filters.career.label)).toHaveValue(
      "Derecho",
    );
  });

  it("ignores a career no row has", async () => {
    await renderPage({ carrera: "Astrologia" });

    expect(tableRows()).toHaveLength(3);
    expect(screen.getByLabelText(en.filters.career.label)).toHaveValue("");
  });

  it.each([
    ["vencida", "Ana Lopez"],
    ["por_vencer", "Luis Ruiz"],
    ["en_plazo", "Rosa Mena"],
  ] as const)("filters by the %s deadline", async (plazo, name) => {
    await renderPage({ plazo });

    expect(tableRows()).toHaveLength(1);
    expect(tableRows()[0]).toContain(name);
    expect(screen.getByLabelText(en.filters.deadline.label)).toHaveValue(plazo);
  });

  it("ignores an unknown deadline value", async () => {
    await renderPage({ plazo: "pronto" });

    expect(tableRows()).toHaveLength(3);
  });

  it("combines the search, the career and the deadline", async () => {
    await renderPage({ q: "rosa", carrera: "Derecho", plazo: "en_plazo" });

    expect(tableRows()).toHaveLength(1);
    expect(tableRows()[0]).toContain("Rosa Mena");
    expect(screen.getByRole("status")).toHaveTextContent("1 result");
  });

  it("shows a no-results state and keeps the toolbar when the filters match nothing", async () => {
    await renderPage({ carrera: "Derecho", plazo: "vencida" });

    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText(en.noResults.titleFiltered)).toBeInTheDocument();
    expect(screen.getByRole("search", { name: en.search.label })).toBeVisible();
  });

  it("keeps the first-due mark on the head of the whole queue, not of the filter", async () => {
    await renderPage({ plazo: "en_plazo" });

    expect(screen.queryByText("Due first")).toBeNull();
  });

  it("still audits the whole queue, whatever the filters hide", async () => {
    await renderPage({ plazo: "vencida", carrera: "Derecho" });

    expect(queueReadMock).toHaveBeenCalledTimes(1);
    expect(queueReadMock).toHaveBeenCalledWith(7, 4, 3, "pendiente");
  });
});

describe("ReviewQueuePage deadline badges (RN-08, RF-06 b)", () => {
  it.each([
    ["en_plazo", "Due Oct 12"],
    ["por_vencer", "Due soon · Oct 12"],
    ["vencida", "Overdue · Oct 12"],
  ] as const)("always writes the %s state as text", async (status, label) => {
    queueMock.mockResolvedValue({
      rows: [row({ status })],
      calendarLoaded: true,
    });

    await renderPage();

    const cell = within(screen.getByRole("table")).getAllByRole("row")[1];
    expect(cell).toHaveTextContent(label);
    for (const other of ["Due soon", "Overdue"].filter(
      (text) => !label.startsWith(text),
    )) {
      expect(cell).not.toHaveTextContent(other);
    }
  });

  it("puts the state and the date on one line, with no separate due line", async () => {
    await renderPage();

    const cells = within(
      within(screen.getByRole("table")).getAllByRole("row")[1],
    ).getAllByRole("cell");
    expect(cells[4]).toHaveTextContent("Due Oct 12");
    expect(cells[4].querySelectorAll(".rounded-full")).toHaveLength(1);
    expect(screen.queryByText(/Due Oct 12, 2026/)).toBeNull();
  });

  it("notes that the calendar is not loaded, muted, and only then", async () => {
    queueMock.mockResolvedValue({ rows: [row()], calendarLoaded: false });
    const { unmount } = await renderPage();
    expect(screen.getByText(en.calendarNotLoaded)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    unmount();

    queueMock.mockResolvedValue({ rows: [row()], calendarLoaded: true });
    await renderPage();
    expect(screen.queryByText(en.calendarNotLoaded)).toBeNull();
  });
});

describe("ReviewQueuePage reads the parameters in force (RR-QUEUE, NP-10, NP-15)", () => {
  const inForce = {
    ...DEFAULT_PARAMETERS,
    remissionBusinessDays: 3,
    alertBusinessDays: 2,
    nonWorkingDays: [{ fecha: "2030-06-15", descripcion: null }],
  };

  beforeEach(() => {
    parametersMock.mockResolvedValue({
      values: inForce,
      fallback: [],
      degraded: false,
    });
  });

  it("loads the parameters once and hands the queue the calendar and the rules", async () => {
    await renderPage();

    expect(parametersMock).toHaveBeenCalledTimes(1);
    expect(queueMock).toHaveBeenCalledTimes(1);
    const [scope, now, calendar, rules] = queueMock.mock.calls[0];
    expect(scope).toEqual({ kind: "facultad", facultadId: 4 });
    expect(now).toBeInstanceOf(Date);
    expect(calendar.isNonWorkingDay("2030-06-15")).toBe(true);
    expect(calendar.isNonWorkingDay("2026-12-25")).toBe(false);
    expect(calendar.coversYear(2030)).toBe(true);
    expect(calendar.coversYear(2026)).toBe(false);
    expect(rules).toEqual({ remissionBusinessDays: 3, alertBusinessDays: 2 });
  });

  it.each(["en_revision_coordinacion", "aprobada"])(
    "reads no parameters for the %s tab, which has no deadline",
    async (estado) => {
      await renderPage({ estado });

      expect(parametersMock).not.toHaveBeenCalled();
      expect(queueMock).not.toHaveBeenCalled();
    },
  );

  it("shows the coverage notice when the loaded calendar covers no year of the read, as text and with the rows listed", async () => {
    queueMock.mockImplementation(async (_scope, _now, calendar) => ({
      rows: [row()],
      calendarLoaded: calendar.coversYear(2026),
    }));

    await renderPage();

    expect(screen.getByText(en.calendarNotLoaded)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("table")).toHaveTextContent("Ana Lopez");
  });

  it("shows no coverage notice once the loaded calendar covers the year", async () => {
    parametersMock.mockResolvedValue({
      values: {
        ...inForce,
        nonWorkingDays: [{ fecha: "2026-12-25", descripcion: null }],
      },
      fallback: [],
      degraded: false,
    });
    queueMock.mockImplementation(async (_scope, _now, calendar) => ({
      rows: [row()],
      calendarLoaded: calendar.coversYear(2026),
    }));

    await renderPage();

    expect(screen.queryByText(en.calendarNotLoaded)).toBeNull();
  });

  it.each([
    ["en", 0, "Due today"],
    ["en", 1, "Due within 1 business day"],
    ["en", 2, "Due within 2 business days"],
    ["en", 5, "Due within 5 business days"],
    ["es", 0, "Vence hoy"],
    ["es", 1, "Vence en 1 d\u00eda h\u00e1bil o menos"],
    ["es", 3, "Vence en 3 d\u00edas h\u00e1biles o menos"],
  ] as const)(
    "words the alert badge in %s for %d alert days: %s",
    async (locale, days, text) => {
      state.locale = locale;
      parametersMock.mockResolvedValue({
        values: { ...inForce, alertBusinessDays: days },
        fallback: [],
        degraded: false,
      });
      queueMock.mockResolvedValue({
        rows: [row({ status: "por_vencer" })],
        calendarLoaded: true,
      });

      await renderPage();

      // The alert window moved to the hover wording of the badge; the visible
      // text is the state and the date.
      const cell = within(screen.getByRole("table")).getAllByRole("row")[1];
      expect(cell).toHaveTextContent(
        locale === "en" ? "Due soon" : "Por vencer",
      );
      expect(screen.getAllByTitle(text).length).toBeGreaterThan(0);
      // The rendered text never shows the raw placeholder.
      expect(cell).not.toHaveTextContent("{days");
    },
  );
});

describe("ReviewQueuePage audited read (SR-11)", () => {
  it("writes one queue-read row with the count, for the session user and scope", async () => {
    queueMock.mockResolvedValue({
      rows: [row(), row({ id: 13 })],
      calendarLoaded: true,
    });

    await renderPage();

    expect(queueReadMock).toHaveBeenCalledTimes(1);
    expect(queueReadMock).toHaveBeenCalledWith(7, 4, 2, "pendiente");
  });

  it("writes no row when the data load fails", async () => {
    queueMock.mockRejectedValue(new Error("db down"));

    await expect(renderPage()).rejects.toThrow("db down");
    expect(queueReadMock).not.toHaveBeenCalled();
  });

  it("shows no data when the audit write fails", async () => {
    queueReadMock.mockRejectedValue(new Error("audit down"));

    await expect(renderPage()).rejects.toThrow("audit down");
  });

  it("opts every review link out of prefetch", async () => {
    await renderPage();

    const links = screen.getAllByRole("link");
    expect(links.length).toBeGreaterThanOrEqual(2);
    for (const link of links) {
      expect(link).toHaveAttribute("data-prefetch", "false");
    }
  });
});

describe("ReviewQueuePage decision result banner", () => {
  it.each(["aprobada", "rechazada", "devuelta"] as const)(
    "confirms a %s decision in a status banner",
    async (resultado) => {
      await renderPage({ resultado });

      // The search count is a status region too; the banner is the other one.
      const banners = screen
        .getAllByRole("status")
        .filter((el) => el.textContent === en.result[resultado]);
      expect(banners).toHaveLength(1);
    },
  );

  it("confirms an escalation to coordination in a status banner", async () => {
    await renderPage({ resultado: "escalada" });

    // The search count is a status region too; the banner is the other one.
    expect(
      screen
        .getAllByRole("status")
        .filter((el) => el.textContent === en.result.escalada),
    ).toHaveLength(1);
  });

  it("shows the banner above the tabs on a coordination tab too", async () => {
    await renderPage({
      resultado: "escalada",
      estado: "en_revision_coordinacion",
    });

    expect(screen.getByRole("status")).toHaveTextContent(en.result.escalada);
  });

  it("ignores an unknown result value", async () => {
    await renderPage({ resultado: "<b>x</b>" });

    const results = Object.values(en.result) as string[];
    expect(
      screen
        .getAllByRole("status")
        .filter((el) => results.includes(el.textContent ?? "")),
    ).toHaveLength(0);
  });
});

function coordinationRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 21,
    estudianteNombre: "Luis Mora",
    estudianteCif: "2022-0100",
    estudianteCarrera: "Ingenieria Civil",
    asignaturas: 2,
    motivo: "sospecha_documento",
    escaladaEn: new Date("2026-10-13T15:00:00Z"),
    notificacionEstado: "pendiente",
    notificacionMotivo: null,
    enviadaEn: null,
    ...overrides,
  };
}

function approvedRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 31,
    estudianteNombre: "Rosa Mena",
    estudianteCif: "2020-0007",
    estudianteCarrera: "Arquitectura",
    aprobadaEn: new Date("2026-10-12T15:00:00Z"),
    reportes: 2,
    ...overrides,
  };
}

describe("ReviewQueuePage state tabs (RF-06, RF-10, RF-15, E14)", () => {
  it("defaults to Pendientes and marks it as the current tab", async () => {
    await renderPage();

    const nav = screen.getByRole("navigation", { name: en.tabs.label });
    expect(
      within(nav).getByRole("link", { name: en.tabs.pendiente }),
    ).toHaveAttribute("aria-current", "page");
    expect(
      within(nav).getByRole("link", { name: en.tabs.aprobada }),
    ).not.toHaveAttribute("aria-current");
    expect(queueMock).toHaveBeenCalledTimes(1);
    expect(coordinationMock).not.toHaveBeenCalled();
    expect(approvedMock).not.toHaveBeenCalled();
  });

  it("offers three bookmarkable tab links that opt out of prefetch", async () => {
    await renderPage();

    const nav = screen.getByRole("navigation", { name: en.tabs.label });
    const links = within(nav).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/review?estado=pendiente",
      "/review?estado=en_revision_coordinacion",
      "/review?estado=aprobada",
    ]);
    expect(links.map((l) => l.textContent)).toEqual([
      en.tabs.pendiente,
      en.tabs.en_revision_coordinacion,
      en.tabs.aprobada,
    ]);
    for (const link of links) {
      expect(link).toHaveAttribute("data-prefetch", "false");
    }
  });

  it.each(["rechazada", "borrador", "x", ""])(
    "falls back to Pendientes for the invalid value %j",
    async (estado) => {
      await renderPage({ estado });

      expect(queueMock).toHaveBeenCalledTimes(1);
      expect(coordinationMock).not.toHaveBeenCalled();
      expect(approvedMock).not.toHaveBeenCalled();
      expect(queueReadMock).toHaveBeenCalledWith(7, 4, 1, "pendiente");
    },
  );

  describe("En coordinacion", () => {
    beforeEach(() => {
      coordinationMock.mockResolvedValue({
        rows: [
          coordinationRow(),
          coordinationRow({
            id: 22,
            estudianteNombre: "Ana Lopez",
            motivo: "caso_especial",
            notificacionEstado: "bloqueada",
            notificacionMotivo: "sin_destinatarios",
          }),
          coordinationRow({
            id: 23,
            estudianteNombre: "Pedro Ruiz",
            notificacionEstado: "enviada",
            notificacionMotivo: null,
            enviadaEn: new Date("2026-10-14T15:05:00Z"),
          }),
          coordinationRow({
            id: 24,
            estudianteNombre: "Marta Gomez",
            notificacionMotivo: "error_envio",
          }),
        ],
      });
    });

    it("lists only that tab, in scope, and writes one audit row with the tab code", async () => {
      await renderPage({ estado: "en_revision_coordinacion" });

      expect(coordinationMock).toHaveBeenCalledWith({
        kind: "facultad",
        facultadId: 4,
      });
      expect(queueMock).not.toHaveBeenCalled();
      expect(approvedMock).not.toHaveBeenCalled();
      expect(queueReadMock).toHaveBeenCalledTimes(1);
      expect(queueReadMock).toHaveBeenCalledWith(
        7,
        4,
        4,
        "en_revision_coordinacion",
      );
      expect(
        screen.getByRole("navigation", { name: en.tabs.label }),
      ).toBeInTheDocument();
      expect(
        within(
          screen.getByRole("navigation", { name: en.tabs.label }),
        ).getByRole("link", { name: en.tabs.en_revision_coordinacion }),
      ).toHaveAttribute("aria-current", "page");
    });

    it("shows the reason, the escalation date, the paused deadline and the notification as text", async () => {
      await renderPage({ estado: "en_revision_coordinacion" });

      const table = screen.getByRole("table");
      expect(
        within(table)
          .getAllByRole("columnheader")
          .map((h) => h.textContent),
      ).toEqual([
        en.coordination.columns.escalated,
        en.columns.student,
        en.coordination.columns.reason,
        en.coordination.columns.notice,
        en.columns.action,
      ]);
      const rows = within(table).getAllByRole("row").slice(1);
      expect(rows).toHaveLength(4);
      expect(rows[0]).toHaveTextContent("Oct 13, 2026");
      expect(rows[0]).toHaveTextContent("Luis Mora");
      // The career sits under the student: the table has no column for it.
      expect(rows[0]).toHaveTextContent("Ingenieria Civil");
      expect(rows[0]).toHaveTextContent(
        messages.en.review.escalation.reasons.sospecha_documento,
      );
      expect(rows[1]).toHaveTextContent(
        messages.en.review.escalation.reasons.caso_especial,
      );
      expect(rows[0]).toHaveTextContent(en.deadline.paused);
      const notice = messages.en.review.escalation.notification;
      expect(rows[0]).toHaveTextContent(notice.pendiente);
      expect(rows[1]).toHaveTextContent(notice.bloqueada);
      expect(rows[2]).toHaveTextContent("Sent on Oct 14, 2026, 9:05 AM");
      expect(rows[3]).toHaveTextContent(notice.pendienteFallido);
    });

    it("shows the label of the motive otro in the reason column (FE-9)", async () => {
      coordinationMock.mockResolvedValue({
        rows: [coordinationRow({ id: 25, motivo: "otro" })],
      });

      await renderPage({ estado: "en_revision_coordinacion" });

      const rows = within(screen.getByRole("table"))
        .getAllByRole("row")
        .slice(1);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toHaveTextContent(
        messages.en.review.escalation.reasons.otro,
      );
      expect(messages.en.review.escalation.reasons.otro).toBe("Other");
      expect(rows[0]).not.toHaveTextContent(
        messages.en.review.escalation.reasons.sospecha_documento,
      );
    });

    it("marks no alert or overdue state and links each row to its detail without prefetch", async () => {
      await renderPage({ estado: "en_revision_coordinacion" });

      for (const text of [en.deadline.onTime, DUE_SOON, en.deadline.overdue]) {
        expect(screen.queryByText(text)).toBeNull();
      }
      expect(screen.queryByText(/^Due /)).toBeNull();
      const card = within(
        screen.getByRole("list", { name: en.coordination.caption }),
      ).getAllByRole("listitem")[0];
      expect(
        within(card).getByRole("link", {
          name: "Review request from Luis Mora",
        }),
      ).toHaveAttribute("href", "/review/21");
      for (const link of screen.getAllByRole("link")) {
        expect(link).toHaveAttribute("data-prefetch", "false");
      }
    });

    it("shows the empty state of the tab and still audits the open with a zero count", async () => {
      coordinationMock.mockResolvedValue({ rows: [] });

      await renderPage({ estado: "en_revision_coordinacion" });

      expect(screen.getByText(en.coordination.empty)).toBeInTheDocument();
      expect(screen.queryByRole("table")).toBeNull();
      expect(queueReadMock).toHaveBeenCalledWith(
        7,
        4,
        0,
        "en_revision_coordinacion",
      );
    });
  });

  describe("Aprobadas", () => {
    beforeEach(() => {
      approvedMock.mockResolvedValue({
        rows: [approvedRow(), approvedRow({ id: 32, reportes: 0 })],
      });
    });

    it("lists only that tab and writes one audit row with the tab code", async () => {
      await renderPage({ estado: "aprobada" });

      expect(approvedMock).toHaveBeenCalledWith({
        kind: "facultad",
        facultadId: 4,
      });
      expect(queueMock).not.toHaveBeenCalled();
      expect(coordinationMock).not.toHaveBeenCalled();
      expect(queueReadMock).toHaveBeenCalledTimes(1);
      expect(queueReadMock).toHaveBeenCalledWith(7, 4, 2, "aprobada");
    });

    it("shows the approval date and the number of recorded reports, and the latest-50 note", async () => {
      await renderPage({ estado: "aprobada" });

      expect(screen.getByText(en.approved.latest)).toBeInTheDocument();
      const table = screen.getByRole("table");
      expect(
        within(table)
          .getAllByRole("columnheader")
          .map((h) => h.textContent),
      ).toEqual([
        en.approved.columns.approved,
        en.columns.student,
        en.columns.career,
        en.approved.columns.reports,
        en.columns.action,
      ]);
      const rows = within(table).getAllByRole("row").slice(1);
      expect(rows[0]).toHaveTextContent("Oct 12, 2026");
      expect(rows[0]).toHaveTextContent("Rosa Mena");
      expect(rows[0]).toHaveTextContent("2 reports");
      expect(rows[1]).toHaveTextContent("No reports");
    });

    it("marks no deadline state on approved requests", async () => {
      await renderPage({ estado: "aprobada" });

      expect(screen.queryByText(en.deadline.overdue)).toBeNull();
      expect(screen.queryByText(DUE_SOON)).toBeNull();
      expect(screen.queryByText(/^Due /)).toBeNull();
    });

    it("renders the tab in Spanish", async () => {
      state.locale = "es";

      await renderPage({ estado: "aprobada" });

      expect(
        screen.getByText(messages.es.review.queue.approved.latest),
      ).toBeInTheDocument();
      expect(screen.getAllByText("2 reportes").length).toBeGreaterThan(0);
    });
  });

  it.each(["en_revision_coordinacion", "aprobada"])(
    "denies a coordinacion caller the %s tab with no scope read, no rows and no audit row",
    async (estado) => {
      getSessionMock.mockResolvedValue(sessionFor("coordinacion"));

      await expect(renderPage({ estado })).rejects.toThrow(
        `REDIRECT:${ACCESS_DENIED_PATH}`,
      );

      expect(scopeMock).not.toHaveBeenCalled();
      expect(coordinationMock).not.toHaveBeenCalled();
      expect(approvedMock).not.toHaveBeenCalled();
      expect(queueReadMock).not.toHaveBeenCalled();
    },
  );

  it.each(["en_revision_coordinacion", "aprobada"])(
    "shows the no-faculty alert and queries nothing on the %s tab without a faculty",
    async (estado) => {
      scopeMock.mockResolvedValue({ kind: "none" });

      await renderPage({ estado });

      expect(screen.getByRole("alert")).toHaveTextContent(en.noFaculty.title);
      expect(coordinationMock).not.toHaveBeenCalled();
      expect(approvedMock).not.toHaveBeenCalled();
      expect(queueReadMock).not.toHaveBeenCalled();
    },
  );

  it("writes no audit row and shows no data when a tab load fails", async () => {
    approvedMock.mockRejectedValue(new Error("db down"));

    await expect(renderPage({ estado: "aprobada" })).rejects.toThrow("db down");
    expect(queueReadMock).not.toHaveBeenCalled();
  });
});

// validation-signals: "Not in the queue or the tabs" and "Queue unchanged"
// (RN-15). A characterization: it passes at write and fails the day a queue
// row, a tab or the order starts to depend on a signal.
describe("ReviewQueuePage carries no signal (RN-15)", () => {
  const TABS = [
    {},
    { estado: "en_revision_coordinacion" },
    { estado: "aprobada" },
  ];

  /** Every user-facing signal text of both locales. */
  function signalTexts(): string[] {
    return (["en", "es"] as const).flatMap((locale) => {
      const x = messages[locale].review.signals;
      return [
        x.title,
        x.note,
        x.verdict.review_carefully,
        x.verdict.no_alerts,
        x.verdict.inconclusive,
        ...Object.values(x.names),
        ...Object.values(x.outcomes),
        ...Object.values(x.reasons),
      ];
    });
  }

  beforeEach(() => {
    coordinationMock.mockResolvedValue({
      rows: [coordinationRow(), coordinationRow({ id: 22 })],
    });
    approvedMock.mockResolvedValue({
      rows: [approvedRow(), approvedRow({ id: 32, reportes: 0 })],
    });
    queueMock.mockResolvedValue({
      rows: [
        row({ id: 12, status: "vencida" }),
        row({ id: 13, status: "por_vencer", reenviada: true }),
        row({ id: 14 }),
      ],
      calendarLoaded: true,
    });
  });

  it.each(TABS)(
    "shows no signal, outcome or verdict on the tab %j",
    async (params) => {
      const { container } = await renderPage(params);

      for (const text of signalTexts()) {
        expect(container.textContent, text).not.toContain(text);
      }
      expect(signalsMock).not.toHaveBeenCalled();
    },
  );

  it.each(TABS)(
    "renders the same order and alert marks whatever the signals would say, on the tab %j",
    async (params) => {
      // The search field id comes from `useId` and differs per render.
      const stable = (html: string) =>
        html.replace(/(id|for)="[^"]*"/g, '$1=""');
      const first = await renderPage(params);
      const withoutSignals = stable(first.container.innerHTML);
      first.unmount();

      // Every request would be "review carefully": the queue cannot know.
      signalsMock.mockReset();
      signalsMock.mockResolvedValue({
        data: { verdict: "review_carefully", results: [], notEvaluable: [] },
        degraded: false,
      });
      const second = await renderPage(params);

      expect(stable(second.container.innerHTML)).toBe(withoutSignals);
      expect(signalsMock).not.toHaveBeenCalled();
    },
  );

  it("keeps the order the queue read gave, whatever the documents show", async () => {
    await renderPage();

    const hrefs = within(screen.getByRole("table"))
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"))
      .filter((href) => /^\/review\/\d+$/.test(href ?? ""));
    expect(hrefs).toEqual(["/review/12", "/review/13", "/review/14"]);
    expect(signalsMock).not.toHaveBeenCalled();
  });
});

// flow-experience S2 (RF-06 a, b; FE-1, FE-2): the queue states how it is
// ordered and marks the request that is due first. The literals are on purpose:
// they pin the copy, not just the catalog key.
describe("ReviewQueuePage order and first-due mark (FE-1, FE-2, RF-06)", () => {
  const FIRST_DUE = { en: "Due first", es: "Vence primero" } as const;

  function layouts() {
    return {
      table: screen.queryByRole("table"),
      cards: screen.queryByRole("list", { name: en.caption }),
    };
  }

  function marksIn(root: HTMLElement | null) {
    return root ? within(root).queryAllByText(FIRST_DUE[state.locale]) : [];
  }

  function threeRows() {
    return [
      row({ id: 12 }),
      row({
        id: 13,
        estudianteNombre: "Luis Ruiz",
        estudianteCif: "2021-0099",
      }),
      row({
        id: 14,
        estudianteNombre: "Rosa Mena",
        estudianteCif: "2021-0100",
      }),
    ];
  }

  describe("the description of the tab", () => {
    it("names the deadline, soonest first, and no presentation age (en)", async () => {
      await renderPage();

      expect(
        screen.getByText(
          "Pending requests of your faculty, ordered by deadline: the one due first comes first.",
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText(/oldest|newest/i)).toBeNull();
    });

    it("names the deadline, soonest first, and no presentation age (es)", async () => {
      state.locale = "es";

      await renderPage();

      expect(
        screen.getByText(
          "Solicitudes pendientes de su facultad, ordenadas por vencimiento del plazo: primero la que vence antes.",
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText(/más antigua|más reciente/i)).toBeNull();
    });

    it("keeps the descriptions of the other two tabs", async () => {
      queueMock.mockResolvedValue({ rows: [], calendarLoaded: true });
      coordinationMock.mockResolvedValue({ rows: [coordinationRow()] });
      approvedMock.mockResolvedValue({ rows: [approvedRow()] });

      const first = await renderPage({ estado: "en_revision_coordinacion" });
      expect(
        screen.getByText(
          "Requests escalated to the career coordination, oldest first.",
        ),
      ).toBeInTheDocument();
      first.unmount();

      await renderPage({ estado: "aprobada" });
      expect(
        screen.getByText("Approved requests from your faculty, newest first."),
      ).toBeInTheDocument();
    });
  });

  describe("the mark", () => {
    it("is on row 1 only, once in the table and once in the cards", async () => {
      queueMock.mockResolvedValue({ rows: threeRows(), calendarLoaded: true });

      await renderPage();

      const { table, cards } = layouts();
      expect(marksIn(table)).toHaveLength(1);
      expect(marksIn(cards)).toHaveLength(1);
      const tableRows = within(table as HTMLElement)
        .getAllByRole("row")
        .slice(1);
      expect(tableRows[0]).toHaveTextContent(FIRST_DUE.en);
      expect(tableRows[1]).not.toHaveTextContent(FIRST_DUE.en);
      expect(tableRows[2]).not.toHaveTextContent(FIRST_DUE.en);
      const items = within(cards as HTMLElement).getAllByRole("listitem");
      expect(items[0]).toHaveTextContent(FIRST_DUE.en);
      expect(items[1]).not.toHaveTextContent(FIRST_DUE.en);
      expect(items[2]).not.toHaveTextContent(FIRST_DUE.en);
    });

    it("is text in the accessible name of the row of the table", async () => {
      queueMock.mockResolvedValue({ rows: threeRows(), calendarLoaded: true });

      await renderPage();

      const marked = within(screen.getByRole("table")).getAllByRole("row", {
        name: /Due first/,
      });
      expect(marked).toHaveLength(1);
      expect(marked[0]).toHaveTextContent("Ana Lopez");
    });

    it("keeps the overdue and due-soon marks next to it", async () => {
      queueMock.mockResolvedValue({
        rows: [
          row({ status: "vencida" }),
          row({ id: 13, status: "por_vencer" }),
        ],
        calendarLoaded: true,
      });

      await renderPage();

      const rows = within(screen.getByRole("table")).getAllByRole("row");
      expect(rows[1]).toHaveTextContent(FIRST_DUE.en);
      expect(rows[1]).toHaveTextContent("Overdue · Oct 12");
      expect(rows[2]).toHaveTextContent("Due soon · Oct 12");
      expect(rows[2]).not.toHaveTextContent(FIRST_DUE.en);
    });

    it("goes to id 4 alone when two overdue requests share the deadline (4.9 RF-06)", async () => {
      const same = { deadline: "2026-10-09", status: "vencida" };
      queueMock.mockResolvedValue({
        rows: [row({ id: 4, ...same }), row({ id: 7, ...same })],
        calendarLoaded: true,
      });

      await renderPage();

      const { table, cards } = layouts();
      const tableRows = within(table as HTMLElement)
        .getAllByRole("row")
        .slice(1);
      expect(within(tableRows[0]).getByRole("link")).toHaveAttribute(
        "href",
        "/review/4",
      );
      expect(tableRows[0]).toHaveTextContent(FIRST_DUE.en);
      expect(tableRows[1]).not.toHaveTextContent(FIRST_DUE.en);
      expect(tableRows[0]).toHaveTextContent(en.deadline.overdue);
      expect(tableRows[1]).toHaveTextContent(en.deadline.overdue);
      expect(marksIn(cards)).toHaveLength(1);
      expect(marksIn(table)).toHaveLength(1);
    });

    it("follows the position the queue gave, not the date of presentation", async () => {
      // A was presented first but its paused days push the deadline later; the
      // queue read already lists B first, so B is the one due first.
      queueMock.mockResolvedValue({
        rows: [
          row({
            id: 2,
            clockStart: new Date("2026-10-13T15:00:00Z"),
            deadline: "2026-10-16",
          }),
          row({
            id: 1,
            clockStart: new Date("2026-10-12T15:00:00Z"),
            deadline: "2026-10-19",
          }),
        ],
        calendarLoaded: true,
      });

      await renderPage();

      const tableRows = within(screen.getByRole("table"))
        .getAllByRole("row")
        .slice(1);
      expect(within(tableRows[0]).getByRole("link")).toHaveAttribute(
        "href",
        "/review/2",
      );
      expect(tableRows[0]).toHaveTextContent(FIRST_DUE.en);
      expect(tableRows[1]).not.toHaveTextContent(FIRST_DUE.en);
    });

    it("is written in Spanish with the Spanish catalog", async () => {
      state.locale = "es";
      queueMock.mockResolvedValue({ rows: threeRows(), calendarLoaded: true });

      await renderPage();

      expect(screen.getAllByText("Vence primero")).toHaveLength(2);
      expect(screen.queryByText(FIRST_DUE.en)).toBeNull();
    });
  });

  describe("search", () => {
    it("shows no mark and does not move it when the term hides row 1", async () => {
      queueMock.mockResolvedValue({ rows: threeRows(), calendarLoaded: true });

      await renderPage({ q: "ruiz" });

      const { table, cards } = layouts();
      expect(within(table as HTMLElement).getByText("Luis Ruiz")).toBeVisible();
      expect(marksIn(table)).toHaveLength(0);
      expect(marksIn(cards)).toHaveLength(0);
      expect(screen.queryByText(FIRST_DUE.en)).toBeNull();
    });

    it("shows the mark when the term matches row 1", async () => {
      queueMock.mockResolvedValue({ rows: threeRows(), calendarLoaded: true });

      await renderPage({ q: "lopez" });

      const { table, cards } = layouts();
      expect(marksIn(table)).toHaveLength(1);
      expect(marksIn(cards)).toHaveLength(1);
      expect(
        within(table as HTMLElement).getAllByRole("row", { name: /Due first/ }),
      ).toHaveLength(1);
    });

    it("keeps the mark on row 1 when a term matches several rows", async () => {
      queueMock.mockResolvedValue({ rows: threeRows(), calendarLoaded: true });

      await renderPage({ q: "2021-" });

      const tableRows = within(screen.getByRole("table"))
        .getAllByRole("row")
        .slice(1);
      expect(tableRows).toHaveLength(3);
      expect(tableRows[0]).toHaveTextContent(FIRST_DUE.en);
      expect(marksIn(layouts().table)).toHaveLength(1);
    });

    it("shows no mark when nothing matches", async () => {
      queueMock.mockResolvedValue({ rows: threeRows(), calendarLoaded: true });

      await renderPage({ q: "zzz" });

      expect(screen.queryByText(FIRST_DUE.en)).toBeNull();
    });
  });

  describe("where it does not appear", () => {
    it("is absent from an empty queue", async () => {
      queueMock.mockResolvedValue({ rows: [], calendarLoaded: true });

      await renderPage();

      expect(screen.queryByText(FIRST_DUE.en)).toBeNull();
    });

    it("is absent from the En coordinacion and Aprobadas tabs", async () => {
      coordinationMock.mockResolvedValue({
        rows: [coordinationRow(), coordinationRow({ id: 22 })],
      });
      approvedMock.mockResolvedValue({
        rows: [approvedRow(), approvedRow({ id: 32 })],
      });

      const first = await renderPage({ estado: "en_revision_coordinacion" });
      expect(screen.queryByText(FIRST_DUE.en)).toBeNull();
      first.unmount();

      await renderPage({ estado: "aprobada" });
      expect(screen.queryByText(FIRST_DUE.en)).toBeNull();
    });
  });

  describe("audit", () => {
    it("writes one queue-read row with the whole count and nothing else, whatever the search hides", async () => {
      queueMock.mockResolvedValue({ rows: threeRows(), calendarLoaded: true });

      await renderPage({ q: "ruiz" });

      expect(queueReadMock).toHaveBeenCalledTimes(1);
      expect(queueReadMock).toHaveBeenCalledWith(7, 4, 3, "pendiente");
      expect(queueMock).toHaveBeenCalledTimes(1);
      expect(coordinationMock).not.toHaveBeenCalled();
      expect(approvedMock).not.toHaveBeenCalled();
    });
  });
});
