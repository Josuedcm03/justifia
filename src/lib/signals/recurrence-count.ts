import { toEffectiveRow } from "@/lib/document-data/effective";
import type { ManualFields } from "@/lib/document-data/types";
import type { ExtractionRowView } from "@/lib/extraction/display";
import type { ExtractionState } from "@/lib/extraction/states";

import { evaluateRecurrence } from "./issuer";
import type { SignalParams } from "./params";
import type { IssuerHistoryRow } from "./types";

// The batch counter of RN-14 for the coordination reports (CR-REC-1). Pure: the
// data layer reads every request, document and period of the filter's students
// in three set queries and hands the rows here. It rebuilds, in memory, what
// `readIssuerHistory` and `listExtractions` read for ONE request, then calls the
// unchanged `evaluateRecurrence`, so the report and the validation signals share
// the one rule. The filters of `readIssuerHistory` are mirrored below and pinned
// by the parity test (design: "History side").

/** A request of one of the filter's students (any state, any period). */
export type RecurrenceRequestRow = {
  id: number;
  estudianteId: number;
  /** Null for a draft: it is never history and has no history of its own. */
  presentadaEn: Date | null;
  /** True when the request matches the report filter and so is counted. */
  inFilter: boolean;
};

/**
 * One student-uploaded, valid, not retired document of such a request, with what
 * the issuer reads: the stored extraction and the manual values (RN-24).
 */
export type RecurrenceDocumentRow = {
  solicitudId: number;
  /** State of the stored extraction row; null when the document has none. */
  ocrState: ExtractionState | null;
  ocrIssuer: string | null;
  /** All null when the document has no manual row. */
  manual: ManualFields;
  formatoEspecial: boolean;
};

/** One distinct `Grupo.periodo` of a request's subjects. */
export type RecurrencePeriodRow = { solicitudId: number; periodo: string };

function group<T>(
  rows: readonly T[],
  keyOf: (row: T) => number,
): Map<number, T[]> {
  return Map.groupBy(rows, keyOf) as Map<number, T[]>;
}

/**
 * The effective row of a current document, as `listExtractions` builds it
 * (MD-21). Only the issuer matters to RN-14, so the other extracted values stay
 * null.
 */
function effectiveRow(document: RecurrenceDocumentRow) {
  const ocr: ExtractionRowView | null =
    document.ocrState === null || document.ocrState === "no_aplica"
      ? null
      : {
          state: document.ocrState,
          studentName: null,
          issuer: document.ocrIssuer,
          issueDate: null,
          restFrom: null,
          restTo: null,
          restDays: null,
        };
  const manual = Object.values(document.manual).some((v) => v !== null)
    ? document.manual
    : null;
  return { extraction: toEffectiveRow(ocr, manual) };
}

/**
 * The issuer a document gives its request as HISTORY: the manual one, else the
 * extracted one, whatever the row state (`coalesce(manual, ocr)`). A special
 * format document gives none (it counts on the current side only).
 */
function historyIssuer(document: RecurrenceDocumentRow): string | null {
  if (document.formatoEspecial) return null;
  return document.manual.issuer ?? document.ocrIssuer;
}

/** `(presentadaEn, id)` of `a` strictly before that of `b`, as the SQL row comparison. */
function presentedBefore(
  a: RecurrenceRequestRow,
  b: RecurrenceRequestRow,
): boolean {
  if (a.presentadaEn === null || b.presentadaEn === null) return false;
  const delta = a.presentadaEn.getTime() - b.presentadaEn.getTime();
  return delta < 0 || (delta === 0 && a.id < b.id);
}

/**
 * RN-14 for every request of the filter: the number of the student's in-filter
 * requests on which the signal is present, keyed by request id, so the same
 * count repeats on each of the student's rows (CR-REC-1). A student with no
 * signal holds an explicit 0. Requests outside the filter are history only and
 * never keys.
 */
export function countRecurrences(
  requests: readonly RecurrenceRequestRow[],
  documents: readonly RecurrenceDocumentRow[],
  periods: readonly RecurrencePeriodRow[],
  params: SignalParams,
): Map<number, number> {
  const periodsOf = group(periods, (row) => row.solicitudId);
  const documentsOf = group(documents, (row) => row.solicitudId);
  const requestsOf = group(requests, (row) => row.estudianteId);

  const historyRows = new Map<number, IssuerHistoryRow[]>();
  const issuersOf = (request: RecurrenceRequestRow): IssuerHistoryRow[] => {
    const known = historyRows.get(request.id);
    if (known) return known;
    const rows = (documentsOf.get(request.id) ?? []).flatMap((document) => {
      const issuer = historyIssuer(document);
      return issuer === null ? [] : [{ solicitudId: request.id, issuer }];
    });
    historyRows.set(request.id, rows);
    return rows;
  };

  const counts = new Map<number, number>();
  for (const siblings of requestsOf.values()) {
    const present = siblings.filter((request) => {
      if (!request.inFilter) return false;
      const own = (periodsOf.get(request.id) ?? []).map((row) => row.periodo);
      const history =
        own.length === 1
          ? siblings
              .filter(
                (earlier) =>
                  presentedBefore(earlier, request) &&
                  (periodsOf.get(earlier.id) ?? []).some(
                    (row) => row.periodo === own[0],
                  ),
              )
              .flatMap(issuersOf)
          : [];
      const result = evaluateRecurrence(
        {
          solicitudId: request.id,
          documents: (documentsOf.get(request.id) ?? [])
            .filter((document) => document.ocrState !== "no_aplica")
            .map(effectiveRow),
          periods: own,
          history,
        },
        params,
      );
      return result.outcome === "present";
    }).length;
    for (const request of siblings) {
      if (request.inFilter) counts.set(request.id, present);
    }
  }
  return counts;
}
