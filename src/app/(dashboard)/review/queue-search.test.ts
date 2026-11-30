import { describe, expect, it } from "vitest";

import {
  filterQueueRows,
  parseDeadlineFilter,
  queueCareers,
  type DeadlineFilter,
} from "@/app/(dashboard)/review/queue-search";
import type { DeadlineStatus } from "@/lib/intake/business-days";

const rows: {
  id: number;
  estudianteNombre: string | null;
  estudianteCif: string | null;
  estudianteCarrera: string | null;
  status: DeadlineStatus;
}[] = [
  {
    id: 1,
    estudianteNombre: "María López",
    estudianteCif: "21-0001",
    estudianteCarrera: "Medicina",
    status: "vencida",
  },
  {
    id: 2,
    estudianteNombre: "Juan Pérez",
    estudianteCif: "21-0002",
    estudianteCarrera: "Derecho",
    status: "por_vencer",
  },
  {
    id: 3,
    estudianteNombre: null,
    estudianteCif: null,
    estudianteCarrera: null,
    status: "en_plazo",
  },
  {
    id: 4,
    estudianteNombre: "Ana Medina",
    estudianteCif: "21-0004",
    estudianteCarrera: "Derecho",
    status: "en_plazo",
  },
];

const ids = (
  q: string,
  extra: { carrera?: string; plazo?: DeadlineFilter } = {},
) => filterQueueRows(rows, { q, ...extra }).map((row) => row.id);

describe("filterQueueRows", () => {
  it("returns every row, in order, for an empty term", () => {
    expect(ids("")).toEqual([1, 2, 3, 4]);
  });

  it("matches the name ignoring case and accents", () => {
    expect(ids("maria")).toEqual([1]);
    expect(ids("PÉREZ")).toEqual([2]);
  });

  it("matches the CIF", () => {
    expect(ids("21-0002")).toEqual([2]);
  });

  it("does not match the career: only the name and the CIF are searched", () => {
    // "Medicina" and "Derecho" are careers, not part of any name or CIF.
    expect(ids("medic")).toEqual([]);
    expect(ids("derecho")).toEqual([]);
    expect(ids("medina")).toEqual([4]);
  });

  it("requires every word of the term to match", () => {
    expect(ids("juan perez")).toEqual([2]);
    expect(ids("juan lopez")).toEqual([]);
  });

  it("filters by career, keeping the order", () => {
    expect(ids("", { carrera: "Derecho" })).toEqual([2, 4]);
    expect(ids("", { carrera: "Nadie" })).toEqual([]);
  });

  it("filters by deadline state", () => {
    expect(ids("", { plazo: "vencida" })).toEqual([1]);
    expect(ids("", { plazo: "por_vencer" })).toEqual([2]);
    expect(ids("", { plazo: "en_plazo" })).toEqual([3, 4]);
  });

  it("combines the term, the career and the deadline", () => {
    expect(ids("ana", { carrera: "Derecho", plazo: "en_plazo" })).toEqual([4]);
    expect(ids("ana", { carrera: "Derecho", plazo: "vencida" })).toEqual([]);
    expect(ids("", { carrera: "Derecho", plazo: "en_plazo" })).toEqual([4]);
  });
});

describe("queueCareers", () => {
  it("lists each career present once, alphabetically, without blanks", () => {
    expect(queueCareers(rows)).toEqual(["Derecho", "Medicina"]);
  });

  it("is empty for an empty queue", () => {
    expect(queueCareers([])).toEqual([]);
  });
});

describe("parseDeadlineFilter", () => {
  it.each(["vencida", "por_vencer", "en_plazo"] as const)(
    "accepts %s",
    (state) => {
      expect(parseDeadlineFilter(state)).toBe(state);
    },
  );

  it.each([undefined, "", "todos", "VENCIDA", ["vencida"]])(
    "falls back to no filter for %j",
    (raw) => {
      expect(parseDeadlineFilter(raw)).toBe("");
    },
  );
});
