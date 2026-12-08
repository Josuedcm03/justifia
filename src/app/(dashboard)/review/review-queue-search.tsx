"use client";

import { ListNavigationProvider } from "@/components/tables/list-navigation";
import { TableToolbar } from "@/components/tables/table-toolbar";
import type { ToolbarSelectOption } from "@/components/tables/toolbar-select";
import { listHref } from "@/lib/list-params";

const BASE = "/review";

/**
 * The toolbar of the staff queue: the search of name or CIF and the career and
 * deadline filters, all plain GET fields of one form. The href is built here,
 * in the client, because a function prop never crosses the server boundary;
 * empty filters are left out of the URL.
 */
export function ReviewQueueSearch({
  q,
  total,
  label,
  placeholder,
  career,
  deadline,
}: {
  q: string;
  total: number;
  label: string;
  placeholder: string;
  career: {
    label: string;
    value: string;
    options: readonly ToolbarSelectOption[];
  };
  deadline: {
    label: string;
    value: string;
    options: readonly ToolbarSelectOption[];
  };
}) {
  return (
    <ListNavigationProvider>
      <TableToolbar
        q={q}
        searchLabel={label}
        searchPlaceholder={placeholder}
        action={BASE}
        hrefFor={(term, fields) =>
          listHref(BASE, {
            q: term,
            extra: Object.fromEntries(
              Object.entries({
                carrera: fields.carrera ?? "",
                plazo: fields.plazo ?? "",
              }).filter(([, value]) => value !== ""),
            ),
          })
        }
        selects={[
          { name: "carrera", ...career },
          { name: "plazo", ...deadline },
        ]}
        total={total}
      />
    </ListNavigationProvider>
  );
}
