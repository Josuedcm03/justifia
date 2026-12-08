import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db } from "@/db";
import {
  documentoDatoManual,
  documentoRespaldo,
  extraccionDocumento,
  solicitud,
  solicitudAsignatura,
} from "@/db/schema";
import { createFixtures, PDF_BYTES } from "@/lib/data/integration/fixtures";
import { listReportRecurrence } from "@/lib/data/report-recurrence";
import { loadSignals } from "@/lib/data/signals";
import type { Causa } from "@/lib/intake/causes";
import { buildPathname } from "@/lib/intake/pathnames";
import type { EstadoSolicitud } from "@/lib/intake/states";
import type { ReportScope } from "@/lib/reports/scope";

// Real-Postgres parity proof of the report recurrence count (report-recurrence,
// task 2.5, CR-REC-1, RN-14). The unit tests prove the pure counter and the
// generated SQL; this suite proves they agree with the validation signals on
// real rows: for every in-filter request, the count the report holds for its
// student equals the number of that student's in-filter requests on which
// `loadSignals` reports RN-14 as `present`, and a student of another career
// never appears in the map.
//
// Rows are committed (the reads run on the pool), so every case owns fresh
// students and `cleanup()` removes them at the end.
//
// HOW TO RUN (owner-run, needs the explicit yes of the owner for this command;
// a disposable Neon branch only, with the migrations applied):
//   INTEGRATION_DATABASE_URL=<disposable branch url> \
//   INTEGRATION_ALLOW_WRITES=1 npm run test:integration -- \
//     src/lib/data/integration/report-recurrence.integration.test.ts
// Without INTEGRATION_DATABASE_URL the suite is skipped; `npm test` never
// collects it.

// Decided by vitest.integration.setup.ts before it replaced DATABASE_URL.
const gate = { mode: process.env.INTEGRATION_GATE_MODE ?? "skip" };
if (gate.mode === "refuse") {
  throw new Error(
    `Refusing to run the integration suite: ${process.env.INTEGRATION_GATE_REASON}`,
  );
}

describe.skipIf(gate.mode !== "run")(
  "report recurrence count vs loadSignals RN-14 (real Postgres)",
  () => {
    const fixtures = createFixtures();
    const ISSUER = "Clinica Santa Fe";
    const BASE_TIME = Date.UTC(2026, 8, 1, 15, 0, 0);
    /** An instant `hours` after the base; the request id is the only other order. */
    const at = (hours: number) => new Date(BASE_TIME + hours * 3_600_000);

    type PresentedState = Exclude<EstadoSolicitud, "borrador">;

    let groupA: number;
    let groupB: number;
    let secretariaId: number;
    let scope: ReportScope;

    beforeAll(async () => {
      // Fail fast and readable when the branch is unreachable or unmigrated.
      await db
        .select({ id: documentoRespaldo.id })
        .from(documentoRespaldo)
        .limit(1);
      groupA = await fixtures.addGroup({ periodo: "RR-A" });
      groupB = await fixtures.addGroup({ periodo: "RR-B" });
      secretariaId = (await fixtures.addSecretaria()).id;
      const coordinator = await fixtures.addCoordinator();
      scope = { kind: "carrera", carreraId: coordinator.carreraId };
    });

    afterAll(async () => {
      await fixtures.cleanup();
    });

    async function addPresented(
      studentId: number,
      presentadaEn: Date,
      options: {
        estado?: PresentedState;
        causa?: Causa;
        groups?: number[];
      } = {},
    ): Promise<number> {
      const [row] = await db
        .insert(solicitud)
        .values({
          estudianteId: studentId,
          estado: options.estado ?? "pendiente",
          causa: options.causa ?? "medica",
          fechaInicio: "2026-08-24",
          fechaFin: "2026-08-26",
          presentadaEn,
          estudianteNombre: "IT Estudiante",
          estudianteCif: "IT0001",
          estudianteCarrera: "IT carrera",
          estudianteCorreo: "it@integration.invalid",
        })
        .returning({ id: solicitud.id });
      for (const grupoId of options.groups ?? [groupA]) {
        await db
          .insert(solicitudAsignatura)
          .values({ solicitudId: row.id, grupoId });
      }
      return row.id;
    }

    /** A current student document with a completed extraction. */
    async function addDocument(
      solicitudId: number,
      options: {
        issuer?: string | null;
        manualIssuer?: string;
        staff?: boolean;
        extraction?: "completada" | "fallida";
      } = {},
    ): Promise<void> {
      const [row] = await db
        .insert(documentoRespaldo)
        .values({
          solicitudId,
          pathname: buildPathname(solicitudId, randomUUID(), "pdf"),
          nombreOriginal: "constancia.pdf",
          tipoDetectado: "pdf",
          tamanoBytes: PDF_BYTES.length,
          estado: "valido",
          // The CHECK ties both columns together: a staff upload is a special
          // format document.
          subidoPorId: options.staff ? secretariaId : null,
          formatoEspecial: options.staff === true,
        })
        .returning({ id: documentoRespaldo.id });
      if (options.extraction === "fallida") {
        await db.insert(extraccionDocumento).values({
          documentoId: row.id,
          estado: "fallida",
          errorCodigo: "timeout",
          procesadoEn: at(1),
        });
      } else {
        await db.insert(extraccionDocumento).values({
          documentoId: row.id,
          estado: "completada",
          emisor: options.issuer === undefined ? ISSUER : options.issuer,
          motor: "it",
          procesadoEn: at(1),
        });
      }
      if (options.manualIssuer !== undefined) {
        await db.insert(documentoDatoManual).values({
          documentoId: row.id,
          emisor: options.manualIssuer,
          registradoPorId: secretariaId,
        });
      }
    }

    /** `n` requests of a fresh student, hour 1..n, each with one document. */
    async function addStudentRequests(
      student: { id: number },
      n: number,
      per: (index: number) => {
        estado?: PresentedState;
        causa?: Causa;
        groups?: number[];
        document?: Parameters<typeof addDocument>[1];
      } = () => ({}),
    ): Promise<number[]> {
      const ids: number[] = [];
      for (let index = 0; index < n; index++) {
        const spec = per(index);
        const id = await addPresented(student.id, at(index + 1), spec);
        await addDocument(id, spec.document);
        ids.push(id);
      }
      return ids;
    }

    /** The number of requests of `ids` where `loadSignals` says RN-14 is present. */
    async function presentCount(ids: readonly number[]): Promise<number> {
      let present = 0;
      for (const solicitudId of ids) {
        const read = await loadSignals({
          solicitudId,
          referenceScope: { kind: "none" },
        });
        expect(read.degraded).toBe(false);
        const result = read.data?.results.find((r) => r.signal === "rn14");
        if (result?.outcome === "present") present += 1;
      }
      return present;
    }

    it("matches the in-filter loadSignals count for every case, and leaks no other career", async () => {
      // Four same-issuer requests, threshold 3: the 3rd and the 4th are present.
      const four = await addStudentRequests(await fixtures.addStudent(), 4);
      // No signal: an explicit zero.
      const zero = await addStudentRequests(await fixtures.addStudent(), 2);
      // The rest of the history is a `rechazada` and a `devuelta` request.
      const states = await addStudentRequests(
        await fixtures.addStudent(),
        3,
        (index) => ({
          estado: ["rechazada", "devuelta", "pendiente"][
            index
          ] as PresentedState,
        }),
      );
      // Two periods on the last request: not evaluable, so never present.
      const multi = await addStudentRequests(
        await fixtures.addStudent(),
        3,
        (index) => (index === 2 ? { groups: [groupA, groupB] } : {}),
      );
      // A manual issuer wins over the extracted one, whatever its state.
      const manual = await addStudentRequests(
        await fixtures.addStudent(),
        3,
        (index) => ({
          document: {
            issuer: `Other ${index}`,
            manualIssuer: ISSUER,
            extraction: index === 1 ? "fallida" : "completada",
          },
        }),
      );
      // Staff uploads are special format documents: never history.
      const staff = await addStudentRequests(
        await fixtures.addStudent(),
        3,
        (index) => ({ document: index < 2 ? { staff: true } : {} }),
      );
      // A student of ANOTHER career, with four same-issuer requests.
      const stranger = await fixtures.addStudentInOtherFacultad();
      const foreign = await addStudentRequests(stranger, 4);

      const groups = [four, zero, states, multi, manual, staff];
      const counts = await listReportRecurrence(scope, { periodo: null });

      for (const ids of groups) {
        const expected = await presentCount(ids);
        for (const id of ids)
          expect(counts.get(id), `request ${id}`).toBe(expected);
      }
      expect(counts.get(four[0])).toBe(2);
      expect(counts.get(zero[0])).toBe(0);
      expect(counts.get(multi[2])).toBe(0);
      for (const id of foreign) expect(counts.has(id)).toBe(false);
    });

    it("counts the full history outside the filter: only the in-filter requests are keys", async () => {
      const student = await fixtures.addStudent();
      // Two earlier requests of another cause (outside the filter) and one
      // `medica` request (inside it), all of the same issuer and period.
      const [first, second, third] = await addStudentRequests(
        student,
        3,
        (index) => ({ causa: index < 2 ? "fuerza_mayor" : "medica" }),
      );

      const counts = await listReportRecurrence(scope, {
        periodo: null,
        causa: "medica",
      });

      expect(counts.has(first)).toBe(false);
      expect(counts.has(second)).toBe(false);
      expect(counts.get(third)).toBe(await presentCount([third]));
      expect(counts.get(third)).toBe(1);
    });
  },
);
