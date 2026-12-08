import { describe, expect, it } from "vitest";

import { DEFAULT_SIGNAL_PARAMS } from "./params";
import {
  countRecurrences,
  type RecurrenceDocumentRow,
  type RecurrencePeriodRow,
  type RecurrenceRequestRow,
} from "./recurrence-count";

// report-recurrence CR-REC-1: the batch counter rebuilds, in memory, what
// `readIssuerHistory` reads per request and calls the unchanged
// `evaluateRecurrence`. The scenario titles of the spec are the test names.

const NO_MANUAL = {
  studentName: null,
  issuer: null,
  issueDate: null,
  restFrom: null,
  restTo: null,
};

/** Request `id` of student `estudianteId`, presented on day `id` of March. */
function request(
  id: number,
  overrides: Partial<RecurrenceRequestRow> = {},
): RecurrenceRequestRow {
  return {
    id,
    estudianteId: 1,
    presentadaEn: new Date(Date.UTC(2026, 2, id, 15)),
    inFilter: true,
    ...overrides,
  };
}

/** One current student document of request `solicitudId`, OCR issuer only. */
function doc(
  solicitudId: number,
  issuer: string | null,
  overrides: Partial<RecurrenceDocumentRow> = {},
): RecurrenceDocumentRow {
  return {
    solicitudId,
    ocrState: "completada",
    ocrIssuer: issuer,
    manual: NO_MANUAL,
    formatoEspecial: false,
    ...overrides,
  };
}

const period = (solicitudId: number, periodo = "2026-S1") => ({
  solicitudId,
  periodo,
});

const ISSUER = "Clinica Central";

/** Requests 1..n of one student, one document and one period each. */
function sameIssuer(n: number) {
  const ids = Array.from({ length: n }, (_, at) => at + 1);
  return {
    requests: ids.map((id) => request(id)),
    documents: ids.map((id) => doc(id, ISSUER)),
    periods: ids.map((id) => period(id)),
  };
}

function count(
  input: {
    requests: RecurrenceRequestRow[];
    documents: RecurrenceDocumentRow[];
    periods: RecurrencePeriodRow[];
  },
  threshold = DEFAULT_SIGNAL_PARAMS.issuerRecurrenceThreshold,
) {
  return countRecurrences(input.requests, input.documents, input.periods, {
    ...DEFAULT_SIGNAL_PARAMS,
    issuerRecurrenceThreshold: threshold,
  });
}

describe("countRecurrences: the count of a student", () => {
  it("Four requests, threshold 3: the 3rd and the 4th make 2 on every row", () => {
    const result = count(sameIssuer(4));

    expect([...result]).toEqual([
      [1, 2],
      [2, 2],
      [3, 2],
      [4, 2],
    ]);
  });

  it("is per request, not per issuer group: two issuers at the threshold count one request once", () => {
    const input = sameIssuer(3);
    input.documents.push(
      doc(1, "Hospital Norte"),
      doc(2, "Hospital Norte"),
      doc(3, "Hospital Norte"),
    );

    expect(count(input).get(3)).toBe(1);
  });

  it("Full history outside the filter: 2 earlier requests outside it still make the 3rd present", () => {
    const input = sameIssuer(3);
    input.requests[0].inFilter = false;
    input.requests[1].inFilter = false;

    const result = count(input);

    expect([...result]).toEqual([[3, 1]]);
  });

  it("Explicit zero: a student with no signal holds 0, never a missing key", () => {
    const input = sameIssuer(2);

    const result = count(input);

    expect(result.get(1)).toBe(0);
    expect(result.get(2)).toBe(0);
    expect(result.has(1)).toBe(true);
  });

  it("a request outside the filter is not a key of the result", () => {
    const input = sameIssuer(4);
    input.requests[3].inFilter = false;

    expect([...count(input).keys()]).toEqual([1, 2, 3]);
  });

  it("an empty read gives an empty map", () => {
    expect(count({ requests: [], documents: [], periods: [] }).size).toBe(0);
  });

  it("never mixes two students: each history is the student's own", () => {
    const input = sameIssuer(3);
    input.requests[1].estudianteId = 2;
    input.requests[2].estudianteId = 2;

    const result = count(input);

    expect(result.get(1)).toBe(0);
    expect(result.get(2)).toBe(0);
    expect(result.get(3)).toBe(0);
  });

  it("two students keep their own counts", () => {
    const first = sameIssuer(3);
    const second = {
      requests: [10, 11, 12, 13].map((id) =>
        request(id, {
          estudianteId: 2,
          presentadaEn: new Date(Date.UTC(2026, 3, id)),
        }),
      ),
      documents: [10, 11, 12, 13].map((id) => doc(id, "Otra Clinica")),
      periods: [10, 11, 12, 13].map((id) => period(id)),
    };

    const result = count({
      requests: [...first.requests, ...second.requests],
      documents: [...first.documents, ...second.documents],
      periods: [...first.periods, ...second.periods],
    });

    expect(result.get(1)).toBe(1);
    expect(result.get(10)).toBe(2);
  });

  it("counts only the requests of the request's own period", () => {
    const input = sameIssuer(3);
    input.periods[1] = period(2, "2026-S2");

    expect(count(input).get(3)).toBe(0);
  });

  it("a request with two periods is not evaluable, so it is never present", () => {
    const input = sameIssuer(3);
    input.periods.push(period(3, "2026-S2"));

    const result = count(input);

    expect(result.get(3)).toBe(0);
  });

  it("a history request counts when ANY of its periods is the request's", () => {
    const input = sameIssuer(3);
    input.periods.push(period(1, "2026-S2"));

    expect(count(input).get(3)).toBe(1);
  });

  it("a request without a period row is not evaluable", () => {
    const input = sameIssuer(3);
    input.periods = input.periods.filter((row) => row.solicitudId !== 3);

    expect(count(input).get(3)).toBe(0);
  });

  it("a request without documents is not evaluable", () => {
    const input = sameIssuer(3);
    input.documents = input.documents.filter((row) => row.solicitudId !== 3);

    expect(count(input).get(3)).toBe(0);
  });
});

describe("countRecurrences: order of presentation", () => {
  it("only strictly earlier requests are history: a later one never changes an earlier result", () => {
    const input = sameIssuer(3);

    const result = count(input, 2);

    // Threshold 2: the 2nd and the 3rd are present, the 1st never is.
    expect(result.get(1)).toBe(2);
    const first = count({ ...input, requests: input.requests.slice(0, 1) });
    expect(first.get(1)).toBe(0);
  });

  it("breaks a tie of the presentation time by id, like the SQL row comparison", () => {
    const at = new Date(Date.UTC(2026, 2, 5, 12));
    const input = sameIssuer(3);
    for (const row of input.requests) row.presentadaEn = at;

    // Request 3 sees 1 and 2; request 1 sees nothing: one present request.
    expect(count(input).get(3)).toBe(1);
  });

  it("null presentadaEn: the request is never history for the others", () => {
    const input = sameIssuer(3);
    input.requests[0].presentadaEn = null;

    expect(count(input).get(3)).toBe(0);
  });

  it("null presentadaEn: the request itself has no history", () => {
    const input = sameIssuer(3);
    input.requests[2].presentadaEn = null;

    expect(count(input).get(3)).toBe(0);
  });
});

describe("countRecurrences: the issuer", () => {
  it("matches issuers across accents, case and punctuation", () => {
    const input = sameIssuer(3);
    input.documents = [
      doc(1, "CLÍNICA CENTRAL."),
      doc(2, " clinica   central "),
      doc(3, ISSUER),
    ];

    expect(count(input).get(3)).toBe(1);
  });

  it("matches issuers that differ only by a doubled letter", () => {
    const input = sameIssuer(3);
    input.documents = [
      doc(1, "CLÍNICA ODONTOOLÓGICA DENTALIA"),
      doc(2, "Clinica Odontologica Dentalia"),
      doc(3, "Clínica Odontológica Dentalia"),
    ];

    expect(count(input).get(3)).toBe(1);
  });

  it("a manual issuer wins over the extracted one, on both sides", () => {
    const input = sameIssuer(3);
    const manual = { ...NO_MANUAL, issuer: ISSUER };
    input.documents = [
      doc(1, "Hospital Norte", { manual }),
      doc(2, "Hospital Sur", { manual }),
      doc(3, "Hospital Este", { manual }),
    ];

    expect(count(input).get(3)).toBe(1);
  });

  it("a manual issuer counts whatever the extraction state is", () => {
    const input = sameIssuer(3);
    const manual = { ...NO_MANUAL, issuer: ISSUER };
    input.documents = [
      doc(1, null, { ocrState: "fallida", manual }),
      doc(2, null, { ocrState: null, manual }),
      doc(3, null, { ocrState: "procesando", manual }),
    ];

    expect(count(input).get(3)).toBe(1);
  });

  it("a history document whose extraction is not completada gives no issuer", () => {
    const input = sameIssuer(3);
    input.documents[0] = doc(1, null, { ocrState: "fallida" });
    input.documents[1] = doc(2, null, { ocrState: "pendiente" });

    expect(count(input).get(3)).toBe(0);
  });

  it("a current document whose extraction is not completada is not evaluable", () => {
    const input = sameIssuer(3);
    input.documents[2] = doc(3, null, { ocrState: "pendiente" });

    expect(count(input).get(3)).toBe(0);
  });

  it("a current document with no extraction row is not evaluable", () => {
    const input = sameIssuer(3);
    input.documents[2] = doc(3, null, { ocrState: null });

    expect(count(input).get(3)).toBe(0);
  });

  it("a no_aplica document is not a current document, so it never gives an issuer", () => {
    const input = sameIssuer(3);
    input.documents[2] = doc(3, ISSUER, { ocrState: "no_aplica" });

    expect(count(input).get(3)).toBe(0);
  });

  it("formatoEspecial counts only on the current side", () => {
    const history = sameIssuer(3);
    history.documents[0] = doc(1, ISSUER, { formatoEspecial: true });
    history.documents[1] = doc(2, ISSUER, { formatoEspecial: true });
    expect(count(history).get(3)).toBe(0);

    const current = sameIssuer(3);
    current.documents[2] = doc(3, ISSUER, { formatoEspecial: true });
    expect(count(current).get(3)).toBe(1);
  });

  it("a request counts once however many of its documents share the issuer", () => {
    const input = sameIssuer(3);
    input.documents.push(doc(1, ISSUER), doc(1, ISSUER), doc(2, ISSUER));

    // Threshold 4: three distinct requests never reach it.
    expect(count(input, 4).get(3)).toBe(0);
  });
});

describe("countRecurrences: the threshold is an input", () => {
  it("uses the threshold of the params, not a constant", () => {
    const input = sameIssuer(3);

    expect(count(input, 2).get(3)).toBe(2);
    expect(count(input, 4).get(3)).toBe(0);
  });
});
