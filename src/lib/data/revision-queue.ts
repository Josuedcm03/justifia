import "server-only";

import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";

import { db } from "@/db";
import { effectiveClockStart } from "@/db/clock-start";
import {
  escalamiento,
  reporteInasistencia,
  solicitud,
  solicitudDecision,
} from "@/db/schema";
import { requestInScope } from "@/lib/data/request-scope-sql";
import { listRequestClasses } from "@/lib/data/solicitud-clases";
import {
  deadlineStatus,
  type DeadlineStatus,
} from "@/lib/intake/business-days";
import { managuaToday } from "@/lib/intake/dates";
import { clockStartOf } from "@/lib/intake/deadline-clock";
import {
  ESCALATION_REASONS,
  type EscalationReason,
  type EscalationNoticeReason,
  type EscalationNoticeState,
} from "@/lib/intake/escalation";
import type { NonWorkingDaysProvider } from "@/lib/intake/ports";
import type { RequestScope } from "@/lib/intake/request-scope";
import type { DeadlineRules } from "@/lib/parameters/derive";

// The three review tabs (RF-06, RF-10, RF-15, E14). Each one lists the in-scope
// requests of one state and nothing else, so `rechazada`, `devuelta` and
// `borrador` appear in none. Pendientes is oldest effective start first: the
// order equals the deadline order because adding business days is monotone, so
// SQL needs no calendar, and the stored start (ES-5) moves a request that spent
// time in coordination later than one that did not.

/** The student snapshot every tab lists, in the order the selects name it. */
const STUDENT = {
  estudianteNombre: solicitud.estudianteNombre,
  estudianteCif: solicitud.estudianteCif,
  estudianteCarrera: solicitud.estudianteCarrera,
};

export type QueueRow = {
  id: number;
  estudianteNombre: string | null;
  estudianteCif: string | null;
  estudianteCarrera: string | null;
  /** Number of classes of the request (the cause is never listed here). */
  asignaturas: number;
  /** The subject names of those classes, in subject-code order. */
  asignaturaNombres: string[];
  /** `ReenviadaEn` when resubmitted, else `PresentadaEn`: the receipt date. */
  clockStart: Date;
  reenviada: boolean;
  /** Managua `YYYY-MM-DD` of the remission deadline (RN-08), pause included. */
  deadline: string;
  status: DeadlineStatus;
};

/** The status of one pending row, from its effective clock start (RN-08). */
function statusOfRow(
  r: Pick<
    Awaited<ReturnType<typeof reviewQueueQuery>>[number],
    "id" | "presentadaEn" | "reenviadaEn" | "plazoInicioEn"
  >,
  today: string,
  calendar: NonWorkingDaysProvider,
  rules: DeadlineRules,
) {
  const clockStart = r.reenviadaEn ?? r.presentadaEn;
  if (clockStart === null) {
    throw new Error(`Pending request ${r.id} has no presentation date`);
  }
  return {
    clockStart,
    ...deadlineStatus(managuaToday(clockStartOf(r)), today, calendar, rules),
  };
}

export type ReviewQueue = {
  rows: QueueRow[];
  /** False when the calendar has no entries for the current year (muted note). */
  calendarLoaded: boolean;
};

/**
 * The Pendientes select. Exported so the real-Postgres proof of
 * `IX_Solicitud_Cola` plans this very statement and not a copy of it.
 */
export function reviewQueueQuery(scope: RequestScope) {
  return db
    .select({
      id: solicitud.id,
      presentadaEn: solicitud.presentadaEn,
      reenviadaEn: solicitud.reenviadaEn,
      plazoInicioEn: solicitud.plazoInicioEn,
      ...STUDENT,
    })
    .from(solicitud)
    .where(and(eq(solicitud.estado, "pendiente"), requestInScope(scope)))
    .orderBy(asc(effectiveClockStart(solicitud)), asc(solicitud.id));
}

/**
 * The remission deadline and the alert of each row are computed on read from
 * the calendar and the rules in force the caller loaded (RN-08, RNF-14): a
 * saved parameter reaches requests presented earlier, and the stored
 * `PlazoInicioEn` is only read, never recomputed.
 */
export async function listReviewQueue(
  scope: RequestScope,
  now: Date,
  calendar: NonWorkingDaysProvider,
  rules: DeadlineRules,
): Promise<ReviewQueue> {
  const today = managuaToday(now);
  const calendarLoaded = calendar.coversYear(Number(today.slice(0, 4)));

  const rows = await reviewQueueQuery(scope);

  const classes = await listRequestClasses(
    db,
    rows.map((r) => r.id),
  );

  return {
    calendarLoaded,
    rows: rows.map((r) => {
      const { clockStart, status, deadline } = statusOfRow(
        r,
        today,
        calendar,
        rules,
      );
      return {
        id: r.id,
        estudianteNombre: r.estudianteNombre,
        estudianteCif: r.estudianteCif,
        estudianteCarrera: r.estudianteCarrera,
        asignaturas: classes.get(r.id)?.length ?? 0,
        asignaturaNombres: (classes.get(r.id) ?? []).map((c) => c.nombre),
        clockStart,
        reenviada: r.reenviadaEn !== null,
        deadline,
        status,
      };
    }),
  };
}

export type QueueCounts = {
  pendientes: number;
  vencidas: number;
  porVencer: number;
};

/**
 * How many pending requests of the scope there are, and how many of them are
 * overdue or due soon: the three figures of the secretary's home. It runs the
 * same query, calendar and rules as the queue, so the figures match the list
 * a click on them opens, but it reads no classes and returns no row, so no
 * personal data leaves the data layer. It is not the audited queue read: the
 * page that lists the requests writes that row, this count never does.
 */
export async function countReviewQueue(
  scope: RequestScope,
  now: Date,
  calendar: NonWorkingDaysProvider,
  rules: DeadlineRules,
): Promise<QueueCounts> {
  const today = managuaToday(now);
  const counts: QueueCounts = { pendientes: 0, vencidas: 0, porVencer: 0 };
  for (const r of await reviewQueueQuery(scope)) {
    const { status } = statusOfRow(r, today, calendar, rules);
    counts.pendientes += 1;
    if (status === "vencida") counts.vencidas += 1;
    if (status === "por_vencer") counts.porVencer += 1;
  }
  return counts;
}

export type CoordinationQueueRow = {
  id: number;
  estudianteNombre: string | null;
  estudianteCif: string | null;
  estudianteCarrera: string | null;
  asignaturas: number;
  /** The reason label code of the open escalation. */
  motivo: EscalationReason;
  /** When the secretary escalated it (oldest first). */
  escaladaEn: Date;
  notificacionEstado: EscalationNoticeState;
  notificacionMotivo: EscalationNoticeReason | null;
  /** When the notice was sent; set only for an `enviada` notification. */
  enviadaEn: Date | null;
};

/**
 * Requests in `en_revision_coordinacion` with their open escalation, oldest
 * escalation first. The deadline is paused here, so the row carries no deadline;
 * the page shows the `en_pausa` display status.
 */
export async function listCoordinationQueue(
  scope: RequestScope,
): Promise<{ rows: CoordinationQueueRow[] }> {
  const rows = await db
    .select({
      id: solicitud.id,
      ...STUDENT,
      motivo: escalamiento.tipo,
      escaladaEn: escalamiento.creadoEn,
      notificacionEstado: escalamiento.notificacionEstado,
      notificacionMotivo: escalamiento.notificacionMotivo,
      enviadaEn: escalamiento.enviadaEn,
    })
    .from(solicitud)
    .innerJoin(escalamiento, eq(escalamiento.solicitudId, solicitud.id))
    .where(
      and(
        eq(solicitud.estado, "en_revision_coordinacion"),
        inArray(escalamiento.tipo, [...ESCALATION_REASONS]),
        isNull(escalamiento.respondidaEn),
        requestInScope(scope),
      ),
    )
    .orderBy(asc(escalamiento.creadoEn), asc(solicitud.id));

  const classes = await listRequestClasses(
    db,
    rows.map((r) => r.id),
  );

  return {
    rows: rows.map((r) => ({
      id: r.id,
      estudianteNombre: r.estudianteNombre,
      estudianteCif: r.estudianteCif,
      estudianteCarrera: r.estudianteCarrera,
      asignaturas: classes.get(r.id)?.length ?? 0,
      motivo: r.motivo as EscalationReason,
      escaladaEn: r.escaladaEn,
      notificacionEstado: r.notificacionEstado,
      notificacionMotivo: r.notificacionMotivo,
      enviadaEn: r.enviadaEn,
    })),
  };
}

/** The Aprobadas tab lists at most this many, newest approval first (E14). */
export const APPROVED_TAB_LIMIT = 50;

export type ApprovedRow = {
  id: number;
  estudianteNombre: string | null;
  estudianteCif: string | null;
  estudianteCarrera: string | null;
  aprobadaEn: Date;
  /** RF-15 reports recorded on the request. */
  reportes: number;
};

/** Approved requests by approval time, newest first, with the report count. */
export async function listApprovedRequests(
  scope: RequestScope,
): Promise<{ rows: ApprovedRow[] }> {
  const rows = await db
    .select({
      id: solicitud.id,
      ...STUDENT,
      aprobadaEn: solicitudDecision.decididaEn,
      reportes:
        sql<number>`(select count(*) from ${reporteInasistencia} where ${reporteInasistencia.solicitudId} = ${solicitud.id})`.mapWith(
          Number,
        ),
    })
    .from(solicitud)
    .innerJoin(
      solicitudDecision,
      eq(solicitudDecision.solicitudId, solicitud.id),
    )
    .where(
      and(
        eq(solicitud.estado, "aprobada"),
        eq(solicitudDecision.tipo, "aprobada"),
        requestInScope(scope),
      ),
    )
    .orderBy(desc(solicitudDecision.decididaEn), desc(solicitud.id))
    .limit(APPROVED_TAB_LIMIT);

  return { rows };
}
