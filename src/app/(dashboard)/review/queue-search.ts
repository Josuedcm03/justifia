import type { DeadlineStatus } from "@/lib/intake/business-days";

/** The fields of a queue row the search and the filters look at. */
type SearchableRow = {
  estudianteNombre: string | null;
  estudianteCif: string | null;
  estudianteCarrera: string | null;
  status: DeadlineStatus;
};

/** The deadline states the "Plazo" filter offers, most urgent first. */
export const DEADLINE_FILTERS = ["vencida", "por_vencer", "en_plazo"] as const;
/** A deadline filter, or `""` for no filter. */
export type DeadlineFilter = (typeof DEADLINE_FILTERS)[number] | "";

/** The raw `plazo` parameter: a known state, or no filter. Never throws. */
export function parseDeadlineFilter(
  raw: string | string[] | undefined,
): DeadlineFilter {
  return DEADLINE_FILTERS.find((state) => state === raw) ?? "";
}

/** Lowercase and without diacritics, so "maria" finds "María". */
function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/**
 * The careers present in the loaded rows, each once, in alphabetical order:
 * the options of the career filter. A career nobody in the queue has is never
 * offered, so the filter cannot lead to an empty list by construction.
 */
export function queueCareers(
  rows: readonly Pick<SearchableRow, "estudianteCarrera">[],
): string[] {
  const careers = new Set<string>();
  for (const row of rows) {
    if (row.estudianteCarrera) careers.add(row.estudianteCarrera);
  }
  return [...careers].sort((a, b) => a.localeCompare(b, "es"));
}

/**
 * The queue is bounded (every pending request of the facultad is loaded), so
 * the search and the filters narrow the loaded rows instead of querying again.
 * Every word of the term must appear in the student name or the CIF (the
 * career has its own filter); the career and the deadline state must equal the
 * chosen ones when set. The three combine, and the order is kept.
 */
export function filterQueueRows<T extends SearchableRow>(
  rows: readonly T[],
  filters: { q: string; carrera?: string; plazo?: DeadlineFilter },
): T[] {
  const words = normalize(filters.q).split(/\s+/).filter(Boolean);
  return rows.filter((row) => {
    if (filters.carrera && row.estudianteCarrera !== filters.carrera) {
      return false;
    }
    if (filters.plazo && row.status !== filters.plazo) return false;
    if (words.length === 0) return true;
    const haystack = normalize(
      [row.estudianteNombre, row.estudianteCif].filter(Boolean).join(" "),
    );
    return words.every((word) => haystack.includes(word));
  });
}
