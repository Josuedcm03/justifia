import "server-only";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { alias, QueryBuilder } from "drizzle-orm/pg-core";

import { db } from "@/db";
import {
  documentoDatoManual,
  documentoRespaldo,
  extraccionDocumento,
  grupo,
  solicitud,
  solicitudAsignatura,
} from "@/db/schema";
import type { RankingSource } from "@/lib/data/report-rankings";
import {
  buildReportWhere,
  type ReportFilters,
} from "@/lib/data/report-scope-sql";
import { VISIBLE_STATES } from "@/lib/intake/states";
import type { ReportScope } from "@/lib/reports/scope";
import { DEFAULT_SIGNAL_PARAMS, type SignalParams } from "@/lib/signals/params";
import {
  countRecurrences,
  type RecurrenceDocumentRow,
  type RecurrencePeriodRow,
  type RecurrenceRequestRow,
} from "@/lib/signals/recurrence-count";

// The recurrence count of the coordination reports (CR-REC-1, RN-14). Three set
// queries read every request, document and period of the filter's students; the
// pure `countRecurrences` rebuilds each request's issuer history in memory. Only
// `Map<solicitudId, count>` leaves this module, so a student id never reaches a
// row payload. There is no cross-career leak: the scope is the first term of
// the student set S, so S holds only students of the scope, and every history
// is that student's own. S and R are subqueries, never id lists, so there is no
// parameter-limit risk. This module only reads; a failure rejects, and its
// callers decide (the screen degrades, the workbook is not built).

// The outer `Solicitud` of Q1, aliased so the subqueries below (which read the
// plain table) never shadow it.
const outer = alias(solicitud, "rq");
// Built without a connection, so a subquery never consumes a statement.
const subquery = new QueryBuilder();

/** S: the students owning at least one request that matches the report filter. */
function studentSet(scope: ReportScope, filters: ReportFilters) {
  return subquery
    .select({ estudianteId: solicitud.estudianteId })
    .from(solicitud)
    .where(buildReportWhere(scope, filters, VISIBLE_STATES));
}

/** The requests that match the report filter: the ones that are counted. */
function filterSet(scope: ReportScope, filters: ReportFilters) {
  return subquery
    .select({ id: solicitud.id })
    .from(solicitud)
    .where(buildReportWhere(scope, filters, VISIBLE_STATES));
}

/** R: every request of the students of S, in any state and any period. */
function requestSet(scope: ReportScope, filters: ReportFilters) {
  return subquery
    .select({ id: solicitud.id })
    .from(solicitud)
    .where(inArray(solicitud.estudianteId, studentSet(scope, filters)));
}

/** Q1: every request of the students of S, flagged when it is in the filter. */
export function recurrenceRequestsQuery(
  source: RankingSource,
  scope: ReportScope,
  filters: ReportFilters,
) {
  return source
    .select({
      id: outer.id,
      estudianteId: outer.estudianteId,
      presentadaEn: outer.presentadaEn,
      inFilter: sql<boolean>`${inArray(outer.id, filterSet(scope, filters))}`,
    })
    .from(outer)
    .where(inArray(outer.estudianteId, studentSet(scope, filters)));
}

/**
 * Q2: the current student documents of R (valid, not retired, uploaded by the
 * student) with what the issuer reads. Neither the extraction state nor the
 * special format is filtered here: the history side drops a special format
 * document and the current side drops a `no_aplica` row, both in TypeScript.
 */
export function recurrenceDocumentsQuery(
  source: RankingSource,
  scope: ReportScope,
  filters: ReportFilters,
) {
  return source
    .select({
      solicitudId: documentoRespaldo.solicitudId,
      ocrState: extraccionDocumento.estado,
      ocrIssuer: extraccionDocumento.emisor,
      manualStudentName: documentoDatoManual.nombreEstudiante,
      manualIssuer: documentoDatoManual.emisor,
      manualIssueDate: documentoDatoManual.fechaEmision,
      manualRestFrom: documentoDatoManual.reposoDesde,
      manualRestTo: documentoDatoManual.reposoHasta,
      formatoEspecial: documentoRespaldo.formatoEspecial,
    })
    .from(documentoRespaldo)
    .leftJoin(
      extraccionDocumento,
      eq(extraccionDocumento.documentoId, documentoRespaldo.id),
    )
    .leftJoin(
      documentoDatoManual,
      eq(documentoDatoManual.documentoId, documentoRespaldo.id),
    )
    .where(
      and(
        inArray(documentoRespaldo.solicitudId, requestSet(scope, filters)),
        eq(documentoRespaldo.estado, "valido"),
        isNull(documentoRespaldo.retiradoEn),
        isNull(documentoRespaldo.subidoPorId),
      ),
    );
}

/** Q3: the distinct academic periods of the subjects of every request of R. */
export function recurrencePeriodsQuery(
  source: RankingSource,
  scope: ReportScope,
  filters: ReportFilters,
) {
  return source
    .selectDistinct({
      solicitudId: solicitudAsignatura.solicitudId,
      periodo: grupo.periodo,
    })
    .from(solicitudAsignatura)
    .innerJoin(grupo, eq(grupo.id, solicitudAsignatura.grupoId))
    .where(
      inArray(solicitudAsignatura.solicitudId, requestSet(scope, filters)),
    );
}

/**
 * RN-14 recurrence count per request of the report filter: the number of that
 * student's in-filter requests on which the signal is present, keyed by request
 * id (the student's count repeats on each of their rows). The count covers the
 * whole filter, never a page, and uses the student's full history even when it
 * lies outside the filter. A failed read rejects: no partial count is returned.
 */
export async function listReportRecurrence(
  scope: ReportScope,
  filters: ReportFilters,
  params: SignalParams = DEFAULT_SIGNAL_PARAMS,
): Promise<ReadonlyMap<number, number>> {
  const [requests, documents, periods] = await Promise.all([
    recurrenceRequestsQuery(db, scope, filters),
    recurrenceDocumentsQuery(db, scope, filters),
    recurrencePeriodsQuery(db, scope, filters),
  ]);
  return countRecurrences(
    requests satisfies RecurrenceRequestRow[],
    documents.map((row): RecurrenceDocumentRow => ({
      solicitudId: row.solicitudId,
      ocrState: row.ocrState as RecurrenceDocumentRow["ocrState"],
      ocrIssuer: row.ocrIssuer,
      manual: {
        studentName: row.manualStudentName,
        issuer: row.manualIssuer,
        issueDate: row.manualIssueDate,
        restFrom: row.manualRestFrom,
        restTo: row.manualRestTo,
      },
      formatoEspecial: row.formatoEspecial,
    })),
    periods satisfies RecurrencePeriodRow[],
    params,
  );
}
