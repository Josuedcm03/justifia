import "server-only";

import { resolveRequestScope } from "@/lib/data/request-scope";
import { countReviewQueue, type QueueCounts } from "@/lib/data/revision-queue";
import { calendarOf, deadlineRulesOf } from "@/lib/parameters/derive";
import { getNormativeParameters } from "@/lib/parameters/loader";
import type { RolUsuario } from "@/lib/validations/auth";

export type QueueSummary =
  ({ degraded: false } & QueueCounts) | { degraded: true };

/**
 * The three figures of the secretary's home: how many requests are pending in
 * her scope, how many are overdue and how many are due soon. The scope, the
 * calendar and the rules in force are wired exactly as the review queue page
 * wires them, so a figure always matches the list it links to.
 *
 * This is a count, not the audited queue read (SR-11): it writes no
 * `solicitud.cola.consultada` row and returns no personal data. The page that
 * lists the requests still writes its own row when the secretary opens it. A
 * failed read is a degraded result, never a row of zeros (R10).
 */
export async function getQueueSummary(
  userId: number,
  rol: RolUsuario,
  now: Date = new Date(),
): Promise<QueueSummary> {
  try {
    const scope = await resolveRequestScope(userId, rol);
    const { values } = await getNormativeParameters();
    const counts = await countReviewQueue(
      scope,
      now,
      calendarOf(values),
      deadlineRulesOf(values),
    );
    return { degraded: false, ...counts };
  } catch {
    return { degraded: true };
  }
}
