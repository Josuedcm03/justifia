// @vitest-environment node
import { QueryBuilder } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createDbDouble, type Step } from "./test-support/db-double";

vi.mock("server-only", () => ({}));

const { holder } = vi.hoisted(() => ({ holder: { current: null as unknown } }));

vi.mock("@/db", () => ({
  db: new Proxy(
    {},
    {
      get: (_t, prop) =>
        (holder.current as Record<string | symbol, unknown>)[prop],
    },
  ),
}));

import type { RankingSource } from "@/lib/data/report-rankings";
import {
  listReportRecurrence,
  recurrenceDocumentsQuery,
  recurrencePeriodsQuery,
  recurrenceRequestsQuery,
} from "@/lib/data/report-recurrence";
import { VISIBLE_STATES } from "@/lib/intake/states";
import type { ReportScope } from "@/lib/reports/scope";

// report-recurrence CR-REC-1: three set queries, no id lists and no LIMIT. The
// scope is the first term of the student set S, so no other career can
// contribute to any count.

const source = new QueryBuilder() as unknown as RankingSource;
const CARRERA: ReportScope = { kind: "carrera", carreraId: 7 };
const ALL = { periodo: null } as const;

function toSql(query: { toSQL(): { sql: string; params: unknown[] } }) {
  return query.toSQL();
}

function use(script: Step[]) {
  const double = createDbDouble(script);
  holder.current = double.db;
  return double;
}

const QUERIES = [
  ["Q1 requests", recurrenceRequestsQuery],
  ["Q2 documents", recurrenceDocumentsQuery],
  ["Q3 periods", recurrencePeriodsQuery],
] as const;

/** The student set S: the subselect that carries the report where. */
const STUDENT_SET = 'select "EstudianteId" from "Solicitud" where ';

describe("recurrence SQL: no leak across careers (CR-REC-1, CR-SCOPE-1)", () => {
  it.each(QUERIES)(
    "%s: the scope is the first term of the student set",
    (_name, build) => {
      const { sql, params } = toSql(build(source, CARRERA, ALL));
      const at = sql.indexOf(STUDENT_SET);

      expect(at).toBeGreaterThan(-1);
      // `exists (... "CarreraId" = $1)` opens the where of S: nothing precedes it.
      expect(sql.slice(at + STUDENT_SET.length)).toMatch(
        /^\(exists \(select 1 from "Usuario" "e" where /,
      );
      expect(params[0]).toBe(7);
    },
  );

  it.each(QUERIES)(
    "%s: S holds the visible states only, so a borrador never selects a student",
    (_name, build) => {
      const { params } = toSql(build(source, CARRERA, ALL));

      expect(params).toEqual(expect.arrayContaining([...VISIBLE_STATES]));
      expect(params).not.toContain("borrador");
    },
  );

  it("carries the period, teacher, cause and search filters into S", () => {
    const { params } = toSql(
      recurrenceRequestsQuery(source, CARRERA, {
        periodo: "2026-S1",
        docenteId: 4,
        q: "Ana",
        causa: "medica",
      }),
    );

    expect(params).toEqual(
      expect.arrayContaining([7, "2026-S1", 4, "%Ana%", "medica"]),
    );
  });

  it("a scope with no career matches nothing (a literal false)", () => {
    const { sql } = toSql(
      recurrenceRequestsQuery(source, { kind: "none" }, ALL),
    );

    expect(sql).toContain("(false and ");
  });
});

describe("recurrence SQL: set queries, no id lists, no LIMIT (RNF-01)", () => {
  it.each(QUERIES)("%s has no LIMIT and no OFFSET", (_name, build) => {
    const { sql } = toSql(build(source, CARRERA, ALL));

    expect(sql).not.toMatch(/\blimit\b|\boffset\b/);
  });

  it("Q1 reads every request of the students of S, flagging the ones in the filter", () => {
    const { sql } = toSql(recurrenceRequestsQuery(source, CARRERA, ALL));

    expect(sql).toContain('"EstudianteId" in (select "EstudianteId"');
    // A real IN-subquery: one pair of parentheses, never a scalar `in ((select`.
    expect(sql).toContain('"Id" in (select "Id" from "Solicitud" where ');
    expect(sql).not.toContain("in ((select");
    for (const column of ["Id", "EstudianteId", "PresentadaEn"]) {
      expect(sql.slice(0, sql.indexOf(" from "))).toContain(`"${column}"`);
    }
  });

  it("Q2 reads the current student documents of the requests of S, with both extraction and manual values", () => {
    const { sql } = toSql(recurrenceDocumentsQuery(source, CARRERA, ALL));

    expect(sql).toContain('left join "ExtraccionDocumento"');
    expect(sql).toContain('left join "DocumentoDatoManual"');
    expect(sql).toContain('"DocumentoRespaldo"."SolicitudId" in (select "Id"');
    expect(sql).toContain('"DocumentoRespaldo"."Estado" = $');
    expect(sql).toContain('"DocumentoRespaldo"."RetiradoEn" is null');
    expect(sql).toContain('"DocumentoRespaldo"."SubidoPorId" is null');
    for (const column of [
      "Emisor",
      "NombreEstudiante",
      "FechaEmision",
      "ReposoDesde",
      "ReposoHasta",
      "FormatoEspecial",
    ]) {
      expect(sql, column).toContain(`"${column}"`);
    }
  });

  it("Q2 filters nothing by extraction state or special format: the history and the current side differ in TypeScript", () => {
    const { sql } = toSql(recurrenceDocumentsQuery(source, CARRERA, ALL));

    expect(sql).not.toMatch(/"ExtraccionDocumento"\."Estado" (<>|!=|=) /);
    expect(sql).not.toMatch(/"FormatoEspecial" = /);
  });

  it("Q3 reads the distinct periods of the requests of S", () => {
    const { sql } = toSql(recurrencePeriodsQuery(source, CARRERA, ALL));

    expect(sql.startsWith("select distinct ")).toBe(true);
    expect(sql).toContain('inner join "Grupo"');
    expect(sql).toContain(
      '"SolicitudAsignatura"."SolicitudId" in (select "Id"',
    );
  });
});

describe("listReportRecurrence", () => {
  beforeEach(() => (holder.current = null));

  const requestRow = (id: number, overrides: Record<string, unknown> = {}) => ({
    id,
    estudianteId: 1,
    presentadaEn: new Date(Date.UTC(2026, 2, id, 15)),
    inFilter: true,
    ...overrides,
  });
  const documentRow = (solicitudId: number) => ({
    solicitudId,
    ocrState: "completada",
    ocrIssuer: "Clinica Central",
    manualStudentName: null,
    manualIssuer: null,
    manualIssueDate: null,
    manualRestFrom: null,
    manualRestTo: null,
    formatoEspecial: false,
  });
  const periodRow = (solicitudId: number) => ({
    solicitudId,
    periodo: "2026-S1",
  });

  const script = (): Step[] => [
    {
      kind: "select",
      rows: [requestRow(1), requestRow(2), requestRow(3), requestRow(4)],
    },
    { kind: "select", rows: [1, 2, 3, 4].map(documentRow) },
    { kind: "select", rows: [1, 2, 3, 4].map(periodRow) },
  ];

  it("maps every in-filter request to its student's count, from three statements", async () => {
    const double = use(script());

    const result = await listReportRecurrence(CARRERA, ALL);

    expect([...result]).toEqual([
      [1, 2],
      [2, 2],
      [3, 2],
      [4, 2],
    ]);
    expect(double.log).toHaveLength(3);
    expect(double.exhausted).toBe(true);
  });

  it("takes the threshold from the params", async () => {
    use(script());

    const result = await listReportRecurrence(CARRERA, ALL, {
      issuerRecurrenceThreshold: 4,
      documentTypeCauses: {},
    } as never);

    expect([...result]).toEqual([
      [1, 1],
      [2, 1],
      [3, 1],
      [4, 1],
    ]);
  });

  it("Export fails on a failed read: any of the three statements rejects", async () => {
    for (const at of [0, 1, 2]) {
      const steps = script();
      steps[at] = { kind: "select", error: new Error("down") };
      use(steps);

      await expect(listReportRecurrence(CARRERA, ALL)).rejects.toThrow("down");
    }
  });

  it("returns an empty map when the filter selects no student", async () => {
    use([
      { kind: "select", rows: [] },
      { kind: "select", rows: [] },
      { kind: "select", rows: [] },
    ]);

    expect((await listReportRecurrence(CARRERA, ALL)).size).toBe(0);
  });
});
