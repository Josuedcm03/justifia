import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { messages, renderIntl } from "@/app/(dashboard)/review/test-support";
import {
  HistorySection,
  RequestSection,
  RequestSubtitle,
  StudentSection,
} from "@/app/(dashboard)/review/[id]/request-sections";
import type { RequestDetail } from "@/lib/data/solicitud-detail";

// RC-9, request-review "Consent shown on the staff detail": the consent state is
// one text fact of the student section, in the business time zone, and a request
// presented before consent existed reads as a neutral fact, never as an error.

const STUDENT = {
  nombre: "Ana Lopez",
  cif: "2021-0042",
  carrera: "Ingenieria de Sistemas",
  correo: "ana@uam.edu.ni",
};
// 14:05 on 21 October 2026 in America/Managua (UTC-6, no daylight saving).
const RECORDED = {
  version: "2026-10-20",
  en: new Date("2026-10-21T20:05:00Z"),
};

const en = messages.en.review.detail;
const es = messages.es.review.detail;

function fact(label: string) {
  const term = screen.getByText(label, { selector: "dt" });
  return term.nextElementSibling as HTMLElement;
}

describe("StudentSection consent line (RF-01 d, RN-25)", () => {
  /** The consent is one small muted line, not a labelled fact. */
  function line(pattern: RegExp) {
    return screen.getByText(pattern, { selector: "p" });
  }

  it("shows the version and the Managua date and time of a recorded consent", () => {
    renderIntl(<StudentSection student={STUDENT} consent={RECORDED} />);

    const text = line(/^Consent: version/);
    expect(text).toHaveTextContent("Consent: version 2026-10-20, Oct 21, 2026");
    expect(text.textContent).toMatch(/2:05\s?PM/);
    expect(
      within(
        screen.getByRole("region", { name: en.sections.student }),
      ).getByText(/^Consent: version/),
    ).toBeInTheDocument();
  });

  it("is a single small muted line at the bottom of the card, not a fact", () => {
    renderIntl(<StudentSection student={STUDENT} consent={RECORDED} />);

    const text = line(/^Consent: version/);
    expect(text).toHaveClass("text-muted-foreground", "text-xs");
    expect(text.closest("dl")).toBeNull();
    expect(screen.queryByText("Consent", { selector: "dt" })).toBeNull();
    const card = screen.getByRole("region", { name: en.sections.student });
    expect(card.lastElementChild).toBe(text);
  });

  it("converts an instant that is already the next day in UTC to Managua time", () => {
    renderIntl(
      <StudentSection
        student={STUDENT}
        consent={{
          version: "2026-10-20",
          en: new Date("2026-10-22T03:30:00Z"),
        }}
      />,
    );

    const text = line(/^Consent: version/);
    expect(text).toHaveTextContent("Oct 21, 2026");
    expect(text.textContent).toMatch(/9:30\s?PM/);
  });

  it("speaks Spanish", () => {
    renderIntl(<StudentSection student={STUDENT} consent={RECORDED} />, "es");

    const text = line(/^Consentimiento: versión/);
    expect(text).toHaveTextContent(
      "Consentimiento: versión 2026-10-20, 21 oct 2026",
    );
    expect(text.textContent).toContain("14:05");
  });

  it("says that no consent is recorded for a request presented before consent existed", () => {
    renderIntl(<StudentSection student={STUDENT} consent={null} />);

    expect(line(/^Consent: not recorded/)).toHaveTextContent(
      "Consent: not recorded (presented before consent existed)",
    );
    expect(screen.queryByText(/version 2026/)).toBeNull();
  });

  it("words the legacy line in Spanish", () => {
    renderIntl(<StudentSection student={STUDENT} consent={null} />, "es");

    expect(line(/^Consentimiento: no registrado/)).toHaveTextContent(
      "Consentimiento: no registrado (presentada antes de que existiera el consentimiento)",
    );
  });

  it.each([
    ["recorded", RECORDED, /^Consent: version/],
    ["legacy", null, /^Consent: not recorded/],
  ] as const)(
    "carries text only for a %s consent: no alert and no error styling",
    (_name, consent, pattern) => {
      renderIntl(<StudentSection student={STUDENT} consent={consent} />);

      const text = line(pattern);
      expect(text).toHaveTextContent(/\S/);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(text.className).not.toMatch(/destructive|warning/);
    },
  );

  it("keeps the other student facts", () => {
    renderIntl(<StudentSection student={STUDENT} consent={RECORDED} />);

    expect(fact(en.fields.name)).toHaveTextContent("Ana Lopez");
    expect(fact(en.fields.cif)).toHaveTextContent("2021-0042");
    expect(fact(en.fields.career)).toHaveTextContent("Ingenieria de Sistemas");
    expect(fact(en.fields.email)).toHaveTextContent("ana@uam.edu.ni");
  });
});

describe("RequestSection facts and RequestSubtitle (final UI audit)", () => {
  const detail = {
    estado: "pendiente",
    causa: "medica",
    fechaInicio: "2026-10-01",
    fechaFin: "2026-10-03",
    presentadaEn: new Date("2026-10-03T15:00:00Z"),
    reenviadaEn: new Date("2026-10-05T15:00:00Z"),
  } as RequestDetail;

  it("keeps cause, dates, presented and resubmitted, and no state or deadline field", () => {
    renderIntl(<RequestSection detail={detail} />);

    const labels = [...document.querySelectorAll("dt")].map(
      (term) => term.textContent,
    );
    expect(labels).toEqual([
      en.fields.cause,
      en.fields.period,
      en.fields.presented,
      en.fields.resubmitted,
    ]);
    expect(screen.queryByText(en.states.pendiente)).toBeNull();
  });

  it("puts the state and the deadline with its date on the subtitle line", () => {
    renderIntl(
      <RequestSubtitle
        text="Request 6, presented Oct 29, 2026"
        estado="pendiente"
        deadline={{
          status: "vencida",
          label: "Overdue (Nov 2)",
        }}
      />,
    );

    const line = screen.getByText("Request 6, presented Oct 29, 2026")
      .parentElement as HTMLElement;
    expect(line).toHaveTextContent(
      "Request 6, presented Oct 29, 2026·Pending·Overdue (Nov 2)",
    );
    expect(within(line).getByText("Overdue (Nov 2)")).toHaveClass(
      "bg-destructive/10",
    );
    expect(within(line).getByText("Pending")).toHaveClass("rounded-full");
  });

  it("shows no deadline for a request that is not pending", () => {
    renderIntl(
      <RequestSubtitle text="Request 6" estado="aprobada" deadline={null} />,
    );

    expect(screen.getByText("Approved")).toBeInTheDocument();
    expect(screen.queryByText(/Overdue|Due/)).toBeNull();
  });

  it("carries the alert window of a due-soon state as its hover wording", () => {
    renderIntl(
      <RequestSubtitle
        text="Request 6"
        estado="pendiente"
        deadline={{
          status: "por_vencer",
          label: "Due soon (Dec 1)",
          hint: "Due within 1 business day",
        }}
      />,
    );

    expect(screen.getByText("Due soon (Dec 1)")).toHaveAttribute(
      "title",
      "Due within 1 business day",
    );
  });
});

describe("HistorySection escalation pointer (FE-5, RF-16 c)", () => {
  const history = (escalations: number, lang: "en" | "es" = "en") =>
    renderIntl(
      <HistorySection
        decisions={[]}
        revisions={[]}
        retired={[]}
        escalations={escalations}
      />,
      lang,
    );

  it("points to the escalations section with the number of records", () => {
    history(2);

    const section = screen.getByRole("region", { name: en.sections.history });
    expect(section).toHaveTextContent(
      "This request has 2 escalations to coordination. The details and answers are in the “Escalations to coordination” section.",
    );
    expect(
      within(section).getByRole("link", { name: en.history.escalationsLink }),
    ).toHaveAttribute("href", "#escalation-title");
  });

  it("uses the singular for one record", () => {
    history(1);

    expect(
      screen.getByRole("region", { name: en.sections.history }),
    ).toHaveTextContent("This request has 1 escalation to coordination.");
  });

  it("shows no pointer when the request was never escalated", () => {
    history(0);

    const section = screen.getByRole("region", { name: en.sections.history });
    expect(within(section).queryByRole("link")).toBeNull();
    expect(section).not.toHaveTextContent("escalation");
    expect(section).toHaveTextContent(en.history.empty);
  });

  it("carries no note or answer text, only the count and the link", () => {
    history(2);

    const section = screen.getByRole("region", { name: en.sections.history });
    expect(section.textContent).toBe(
      [
        en.sections.history,
        en.history.empty,
        "This request has 2 escalations to coordination. The details and answers are in the “Escalations to coordination” section.",
        en.history.escalationsLink,
      ].join(""),
    );
  });

  it("speaks Spanish with the name of the section", () => {
    history(2, "es");

    expect(
      screen.getByRole("region", { name: es.sections.history }),
    ).toHaveTextContent(
      "Esta solicitud tiene 2 escalamientos a coordinación. Los detalles y las respuestas están en la sección «Escalamientos a coordinación».",
    );
    expect(
      screen.getByRole("link", { name: "Ir a los escalamientos" }),
    ).toHaveAttribute("href", "#escalation-title");
  });
});

describe("RequestSection cause label (NP-11)", () => {
  // The section reads no parameter: a request keeps its cause label whether or
  // not the cause is still active.
  const detail = {
    estado: "pendiente",
    causa: "medica",
    fechaInicio: "2026-10-01",
    fechaFin: "2026-10-03",
    presentadaEn: null,
    reenviadaEn: null,
  } as RequestDetail;

  it("shows the label of the cause of an existing request", () => {
    renderIntl(<RequestSection detail={detail} />);

    expect(fact(en.fields.cause)).toHaveTextContent("Medical");
  });
});
