import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";

import { ApprovedTab } from "@/app/(dashboard)/review/approved-tab";
import { CoordinationTab } from "@/app/(dashboard)/review/coordination-tab";
import {
  DeadlineBadge,
  FIRST_DUE_ROW,
  FirstDueMark,
} from "@/app/(dashboard)/review/deadline-badge";
import {
  BUSINESS_TIME_ZONE,
  QueueCard,
  QueueEmpty,
  QueueStudent,
} from "@/app/(dashboard)/review/queue-parts";
import {
  DEADLINE_FILTERS,
  filterQueueRows,
  parseDeadlineFilter,
  queueCareers,
} from "@/app/(dashboard)/review/queue-search";
import { ReviewQueueSearch } from "@/app/(dashboard)/review/review-queue-search";
import {
  ReviewQueueTable,
  type ReviewQueueTableRow,
} from "@/app/(dashboard)/review/review-queue-table";
import { ReviewTabs } from "@/app/(dashboard)/review/review-tabs";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { requireRole } from "@/lib/auth/dal";
import { rolesRevisores } from "@/lib/auth/permissions";
import { recordQueueRead } from "@/lib/data/request-reads";
import { resolveRequestScope } from "@/lib/data/request-scope";
import {
  listApprovedRequests,
  listCoordinationQueue,
  listReviewQueue,
  type ApprovedRow,
  type CoordinationQueueRow,
  type QueueRow,
  type ReviewQueue,
} from "@/lib/data/revision-queue";
import { DECISION_KINDS } from "@/lib/intake/decision-templates";
import { reviewTabOf, type ReviewTab } from "@/lib/intake/review-tabs";
import type { RequestScope } from "@/lib/intake/request-scope";
import { parseQ } from "@/lib/list-params";
import { calendarOf, deadlineRulesOf } from "@/lib/parameters/derive";
import { getNormativeParameters } from "@/lib/parameters/loader";

const BASE = "/review";
/** The cap every list applies to `q` (the data-table URL contract). */
const SEARCH_MAX = 100;
const ALERT =
  "border-destructive/30 border-l-destructive bg-destructive/8 text-destructive-ink rounded-lg border border-l-4 px-3 py-2 text-sm";
/** The outcomes a redirect back to the queue can confirm. */
const RESULT_CODES = [...DECISION_KINDS, "escalada"] as const;
const NOTICE =
  "border-success/30 border-l-success bg-success/8 text-success-ink rounded-lg border border-l-4 px-3 py-2 text-sm";

type TabData =
  | { tab: "pendiente"; queue: ReviewQueue; alertDays: number }
  | { tab: "en_revision_coordinacion"; rows: CoordinationQueueRow[] }
  | { tab: "aprobada"; rows: ApprovedRow[] };

/**
 * Reads only the selected tab; the other two are never queried. The pending
 * tab is the only one with a deadline, so it alone loads the parameters in
 * force (once per render): the calendar and the RN-08 rules reach the queue as
 * arguments (RR-QUEUE, NP-15).
 */
async function loadTab(
  tab: ReviewTab,
  scope: RequestScope,
  now: Date,
): Promise<TabData> {
  switch (tab) {
    case "pendiente": {
      const { values } = await getNormativeParameters();
      const rules = deadlineRulesOf(values);
      return {
        tab,
        queue: await listReviewQueue(scope, now, calendarOf(values), rules),
        alertDays: rules.alertBusinessDays,
      };
    }
    case "en_revision_coordinacion":
      return { tab, ...(await listCoordinationQueue(scope)) };
    case "aprobada":
      return { tab, ...(await listApprovedRequests(scope)) };
  }
}

/**
 * The staff queue with its state tabs (RF-06, RF-10, RF-15, SR-10). The audited read happens here, in the page
 * body, after authorisation and after the data loaded (SR-11): never in a
 * layout or a loading file, and every link to this route opts out of prefetch.
 * The absence cause is health data and is never listed (RNF-06). One tab is
 * read and one `solicitud.cola.consultada` row is written per render, with the
 * tab code.
 */
export default async function ReviewQueuePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireRole(...rolesRevisores);
  const t = await getTranslations("review.queue");
  const format = await getFormatter();
  const actorId = Number(user.sub);
  const {
    resultado,
    estado,
    q: rawQ,
    carrera: rawCareer,
    plazo: rawDeadline,
  } = await searchParams;
  const tab = reviewTabOf(estado);

  const header = (
    <PageHeader
      title={t("title")}
      description={t(
        {
          pendiente: "description",
          en_revision_coordinacion: "coordination.description",
          aprobada: "approved.description",
        }[tab],
      )}
    />
  );

  const scope = await resolveRequestScope(actorId, user.rol);
  if (scope.kind === "none") {
    return (
      <div className="flex flex-col gap-8">
        {header}
        <div role="alert" className={`${ALERT} flex flex-col gap-1`}>
          <p className="font-medium">{t("noFaculty.title")}</p>
          <p>{t("noFaculty.message")}</p>
        </div>
      </div>
    );
  }

  const data = await loadTab(tab, scope, new Date());
  await recordQueueRead(
    actorId,
    scope.facultadId,
    data.tab === "pendiente" ? data.queue.rows.length : data.rows.length,
    tab,
  );

  const decided = RESULT_CODES.find((code) => code === resultado);
  const banner = decided ? (
    <p role="status" className={NOTICE}>
      {t(`result.${decided}`)}
    </p>
  ) : null;

  if (data.tab !== "pendiente") {
    return (
      <div className="flex flex-col gap-8">
        {header}
        {banner}
        <ReviewTabs current={tab} />
        {data.tab === "en_revision_coordinacion" ? (
          <CoordinationTab rows={data.rows} />
        ) : (
          <ApprovedTab rows={data.rows} />
        )}
      </div>
    );
  }
  const { queue, alertDays } = data;
  // The search and the filters apply to the pending tab only; the audit counts
  // the whole queue. A career that no row has (a stale link) is no filter.
  const q = parseQ(rawQ, SEARCH_MAX);
  const careers = queueCareers(queue.rows);
  const career =
    typeof rawCareer === "string" && careers.includes(rawCareer)
      ? rawCareer
      : "";
  const deadlineFilter = parseDeadlineFilter(rawDeadline);
  const visibleRows = filterQueueRows(queue.rows, {
    q,
    carrera: career,
    plazo: deadlineFilter,
  });
  // The first request of the whole queue, found before the search narrows the
  // list: a search that hides it leaves no mark on the rows it does show (FE-2).
  const firstDueId = queue.rows[0]?.id ?? null;

  const received = (row: QueueRow) =>
    format.dateTime(row.clockStart, {
      dateStyle: "medium",
      timeZone: BUSINESS_TIME_ZONE,
    });
  // The state and the date on one line: "Overdue · Nov 2". The date is the
  // remission deadline, a calendar day, so it is formatted in UTC.
  const deadlineLabel = (row: QueueRow) =>
    t(
      {
        en_plazo: "deadline.onTimeOn",
        por_vencer: "deadline.dueSoonOn",
        vencida: "deadline.overdueOn",
      }[row.status],
      {
        date: format.dateTime(new Date(`${row.deadline}T00:00:00Z`), {
          day: "numeric",
          month: "short",
          timeZone: "UTC",
        }),
      },
    );
  const deadlineHint = (row: QueueRow) =>
    row.status === "por_vencer"
      ? t("deadline.dueSoon", { days: alertDays })
      : null;
  const name = (row: QueueRow) => row.estudianteNombre ?? t("unnamed");
  const resubmitted = (row: QueueRow) =>
    row.reenviada ? (
      <span className="text-muted-foreground text-xs">{t("resubmitted")}</span>
    ) : null;
  const subjectsEmpty = t("subjectsCount", { count: 0 });
  const reviewLink = (row: QueueRow) => (
    <Link
      href={`${BASE}/${row.id}`}
      prefetch={false}
      aria-label={t("reviewNamed", { name: name(row) })}
      className={`${buttonVariants({ variant: "outline", size: "lg" })} w-full sm:w-auto`}
    >
      {t("review")}
    </Link>
  );
  const firstDue = (row: QueueRow) =>
    row.id === firstDueId ? t("firstDue") : null;
  const deadline = (row: QueueRow) => {
    const firstDueLabel = firstDue(row);
    return (
      <>
        <DeadlineBadge
          status={row.status}
          label={deadlineLabel(row)}
          title={deadlineHint(row) ?? undefined}
        />
        {firstDueLabel ? <FirstDueMark label={firstDueLabel} /> : null}
      </>
    );
  };

  // The desktop table is a client module: it receives plain display values,
  // picked field by field, never the data-layer row and never a function.
  const tableRows: ReviewQueueTableRow[] = visibleRows.map((row) => ({
    id: row.id,
    receivedText: received(row),
    resubmittedNote: row.reenviada ? t("resubmitted") : null,
    name: name(row),
    cif: row.estudianteCif,
    career: row.estudianteCarrera ?? "",
    subjectNames: row.asignaturaNombres,
    subjectsEmpty,
    deadlineStatus: row.status,
    deadlineLabel: deadlineLabel(row),
    deadlineHint: deadlineHint(row),
    firstDueLabel: firstDue(row),
    reviewLabel: t("review"),
    reviewAriaLabel: t("reviewNamed", { name: name(row) }),
  }));

  return (
    <div className="flex flex-col gap-8">
      {header}

      {banner}

      <ReviewTabs current={tab} />

      {queue.calendarLoaded ? null : (
        <p className="text-muted-foreground max-w-prose text-sm">
          {t("calendarNotLoaded")}
        </p>
      )}

      {queue.rows.length === 0 ? (
        <QueueEmpty message={t("empty")} />
      ) : (
        <>
          {/* One frame: from md the toolbar sits inside the table card, like
              the toolbar of the catalog lists; below md it stays above the
              stacked cards. */}
          <div className="md:border-border md:bg-card md:shadow-soft flex flex-col gap-4 md:gap-0 md:overflow-hidden md:rounded-xl md:border">
            <div className="md:border-border md:border-b md:px-6 md:py-4">
              <ReviewQueueSearch
                q={q}
                total={visibleRows.length}
                label={t("search.label")}
                placeholder={t("search.placeholder")}
                career={{
                  label: t("filters.career.label"),
                  value: career,
                  options: [
                    { value: "", label: t("filters.career.all") },
                    ...careers.map((value) => ({ value, label: value })),
                  ],
                }}
                deadline={{
                  label: t("filters.deadline.label"),
                  value: deadlineFilter,
                  options: [
                    { value: "", label: t("filters.deadline.all") },
                    ...DEADLINE_FILTERS.map((value) => ({
                      value,
                      label: t(`filters.deadline.${value}`),
                    })),
                  ],
                }}
              />
            </div>

            {visibleRows.length === 0 ? null : (
              <>
                <ul
                  aria-label={t("caption")}
                  className="flex flex-col gap-4 md:hidden"
                >
                  {visibleRows.map((row) => (
                    <QueueCard
                      key={row.id}
                      className={
                        row.id === firstDueId ? FIRST_DUE_ROW : undefined
                      }
                    >
                      <QueueStudent name={name(row)} cif={row.estudianteCif} />
                      <p className="text-muted-foreground text-sm break-words">
                        {row.estudianteCarrera} ·{" "}
                        {row.asignaturaNombres.length > 0
                          ? row.asignaturaNombres.join(", ")
                          : subjectsEmpty}
                      </p>
                      <p className="text-sm">
                        {received(row)} {resubmitted(row)}
                      </p>
                      <div className="flex flex-col">{deadline(row)}</div>
                      {reviewLink(row)}
                    </QueueCard>
                  ))}
                </ul>

                <div className="hidden md:block">
                  <ReviewQueueTable rows={tableRows} caption={t("caption")} />
                </div>
              </>
            )}
          </div>

          {visibleRows.length === 0 ? (
            <EmptyState
              variant="no-results"
              title={
                q === ""
                  ? t("noResults.titleFiltered")
                  : t("noResults.title", { q })
              }
              hint={t("noResults.hint")}
              clear={{
                href: BASE,
                label: t("noResults.clear"),
                prefetch: false,
              }}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
