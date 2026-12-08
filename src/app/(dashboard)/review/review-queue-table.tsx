"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useTranslations } from "next-intl";
import { useMemo } from "react";

import {
  DeadlineBadge,
  FIRST_DUE_ROW,
  FirstDueMark,
} from "@/app/(dashboard)/review/deadline-badge";
import {
  WRAP,
  actionColumn,
  studentColumns,
  type QueueRowBase,
} from "@/app/(dashboard)/review/queue-parts";
import { SubjectsCell } from "@/app/(dashboard)/review/subjects-cell";
import { DataTable } from "@/components/tables/data-table";
import type { DeadlineStatus } from "@/lib/intake/business-days";

/**
 * One queue row as the page delivers it: plain, serializable display values
 * only, already formatted on the server. Nothing private rides along; the
 * absence cause is health data and is never part of a row (RNF-06).
 */
export type ReviewQueueTableRow = QueueRowBase & {
  receivedText: string;
  /** The "resubmitted" note, or `null` for a first submission. */
  resubmittedNote: string | null;
  /** The subject names of the request, in subject-code order. */
  subjectNames: string[];
  /** What the subjects cell says for a request with no class rows. */
  subjectsEmpty: string;
  deadlineStatus: DeadlineStatus;
  /** The state and the date on one line, e.g. "Overdue · Nov 2". */
  deadlineLabel: string;
  /** Longer wording on hover for the due-soon state, else `null`. */
  deadlineHint: string | null;
  /**
   * "Due first" for the first request of the whole queue, else `null`. The row
   * is highlighted and the words reach screen readers (FE-2).
   */
  firstDueLabel: string | null;
};

/**
 * The staff queue in bounded mode (DT-MODE-1): rows in the order delivered,
 * no sort control or paging; the search and filters sit in the card toolbar the
 * page draws above it. Columns are built here, inside the
 * client, because function-valued cell renderers never cross a server
 * boundary (design decision 5). Zero rows render nothing.
 */
export function ReviewQueueTable({
  rows,
  caption,
}: {
  rows: readonly ReviewQueueTableRow[];
  caption: string;
}) {
  const t = useTranslations("review.queue.columns");
  const columns = useMemo<ColumnDef<ReviewQueueTableRow>[]>(
    () => [
      {
        id: "received",
        header: t("received"),
        cell: ({ row }) => (
          <div className="flex flex-col">
            <span>{row.original.receivedText}</span>
            {row.original.resubmittedNote ? (
              <span className="text-muted-foreground text-xs">
                {row.original.resubmittedNote}
              </span>
            ) : null}
          </div>
        ),
        meta: { className: "tabular-nums" },
      },
      ...studentColumns<ReviewQueueTableRow>({
        student: t("student"),
        career: t("career"),
      }),
      {
        id: "subjects",
        header: t("subjects"),
        cell: ({ row }) => (
          <SubjectsCell
            names={row.original.subjectNames}
            empty={row.original.subjectsEmpty}
          />
        ),
        meta: { className: WRAP },
      },
      {
        id: "deadline",
        header: t("deadline"),
        cell: ({ row }) => (
          <>
            <DeadlineBadge
              status={row.original.deadlineStatus}
              label={row.original.deadlineLabel}
              title={row.original.deadlineHint ?? undefined}
            />
            {row.original.firstDueLabel ? (
              <FirstDueMark label={row.original.firstDueLabel} />
            ) : null}
          </>
        ),
      },
      actionColumn<ReviewQueueTableRow>(t("action")),
    ],
    [t],
  );

  return (
    <DataTable
      columns={columns}
      rows={rows}
      getRowId={(row) => String(row.id)}
      caption={caption}
      rowClassName={(row) => (row.firstDueLabel ? FIRST_DUE_ROW : undefined)}
    />
  );
}
