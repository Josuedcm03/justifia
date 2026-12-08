import { is } from "drizzle-orm";
import {
  PgTable,
  bigint,
  getTableConfig,
  pgTable,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { eventoAuditoria } from "@/db/audit-schema";
import * as schema from "@/db/schema";

import {
  BACKUP_REGISTRY,
  assertRegistryComplete,
  buildRegistry,
} from "./registry";

// Independent inventory of what the database holds: every table the Drizzle
// schema exports plus the hand-declared audit table (BK-5).
const INVENTORY: PgTable[] = [
  ...Object.values(schema as Record<string, unknown>).filter(
    (x): x is PgTable => is(x, PgTable),
  ),
  eventoAuditoria,
];

const names = (tables: PgTable[]) => tables.map((t) => getTableConfig(t).name);

describe("backup registry (BK-5 Table inventory guard)", () => {
  it("holds every schema table and EventoAuditoria (Complete registry)", () => {
    const registered = BACKUP_REGISTRY.map((t) => t.name).sort();

    expect(INVENTORY.length).toBeGreaterThan(15);
    expect(registered).toEqual(names(INVENTORY).sort());
    expect(registered).toContain("EventoAuditoria");
    expect(registered).toContain("Solicitud");
  });

  it("passes the completeness check for the real inventory", () => {
    expect(() =>
      assertRegistryComplete(INVENTORY, BACKUP_REGISTRY),
    ).not.toThrow();
  });

  it("fails naming an injected table that is not registered (Unregistered table)", () => {
    const extra = pgTable("TablaNueva", {
      id: bigint("Id", { mode: "number" }).primaryKey(),
    });

    expect(() =>
      assertRegistryComplete([...INVENTORY, extra], BACKUP_REGISTRY),
    ).toThrow(/Unregistered table: TablaNueva/);
  });

  it("names every missing table, not only the first", () => {
    const one = pgTable("UnoNuevo", {
      id: bigint("Id", { mode: "number" }).primaryKey(),
    });
    const two = pgTable("DosNuevo", {
      id: bigint("Id", { mode: "number" }).primaryKey(),
    });

    expect(() =>
      assertRegistryComplete([...INVENTORY, one, two], BACKUP_REGISTRY),
    ).toThrow(/UnoNuevo.*DosNuevo|DosNuevo.*UnoNuevo/);
  });

  it("never places a table before one it references", () => {
    const position = new Map(BACKUP_REGISTRY.map((t, i) => [t.name, i]));

    let checked = 0;
    for (const table of INVENTORY) {
      const config = getTableConfig(table);
      for (const fk of config.foreignKeys) {
        const parent = getTableConfig(fk.reference().foreignTable).name;
        if (parent === config.name) continue; // self-reference is ignored
        checked += 1;
        expect(position.get(parent)).toBeLessThan(
          position.get(config.name) as number,
        );
      }
    }
    expect(checked).toBeGreaterThan(20);
    // Spot checks on known chains: Facultad -> Carrera, Solicitud -> Documento.
    expect(position.get("Facultad")).toBeLessThan(
      position.get("Carrera") as number,
    );
    expect(position.get("DocumentoRespaldo")).toBeLessThan(
      position.get("ExtraccionDocumento") as number,
    );
    expect(position.get("Usuario")).toBeLessThan(
      position.get("EventoAuditoria") as number,
    );
  });

  it("orders by the primary columns, or the first composite key", () => {
    const byName = new Map(BACKUP_REGISTRY.map((t) => [t.name, t]));

    expect(byName.get("Solicitud")?.orderBy).toEqual(["Id"]);
    // Composite keys come from `primaryKeys[0]`, in declared column order.
    expect(byName.get("Inscripcion")?.orderBy).toEqual([
      "EstudianteId",
      "GrupoId",
    ]);
    expect(byName.get("EventoAuditoria")?.orderBy).toEqual([
      "Id",
      "OcurridoEn",
    ]);
    for (const table of BACKUP_REGISTRY) {
      expect(table.orderBy.length).toBeGreaterThan(0);
    }
  });

  it("sets identity exactly for generated-identity columns", () => {
    const byName = new Map(BACKUP_REGISTRY.map((t) => [t.name, t]));

    expect(byName.get("Facultad")?.identity).toBe("Id");
    expect(byName.get("EventoAuditoria")?.identity).toBe("Id");
    // Keys that are not generated carry no identity.
    expect(byName.get("Inscripcion")?.identity).toBeNull();
    expect(byName.get("ExtraccionDocumento")?.identity).toBeNull();

    for (const table of INVENTORY) {
      const config = getTableConfig(table);
      const generated = config.columns.filter((c) => c.generatedIdentity);
      expect(byName.get(config.name)?.identity ?? null, config.name).toBe(
        generated[0]?.name ?? null,
      );
    }
  });
});

describe("buildRegistry ordering rules", () => {
  const parent = pgTable("Padre", {
    id: bigint("Id", { mode: "number" }).primaryKey(),
  });
  const child = pgTable("Hijo", {
    id: bigint("Id", { mode: "number" }).primaryKey(),
    padreId: bigint("PadreId", { mode: "number" }).references(() => parent.id),
  });
  const tree = pgTable("Arbol", {
    id: bigint("Id", { mode: "number" }).primaryKey(),
    madreId: bigint("MadreId", { mode: "number" }).references(
      (): AnyPgColumn => tree.id,
    ),
  });

  it("puts a parent first whatever the input order", () => {
    expect(buildRegistry([child, parent]).map((t) => t.name)).toEqual([
      "Padre",
      "Hijo",
    ]);
    expect(buildRegistry([parent, child]).map((t) => t.name)).toEqual([
      "Padre",
      "Hijo",
    ]);
  });

  it("ignores a self-reference", () => {
    expect(buildRegistry([tree]).map((t) => t.name)).toEqual(["Arbol"]);
  });

  it("throws on a foreign-key cycle naming the tables", () => {
    const a = pgTable("CicloA", {
      id: bigint("Id", { mode: "number" }).primaryKey(),
      bId: bigint("BId", { mode: "number" }).references(
        (): AnyPgColumn => b.id,
      ),
    });
    const b = pgTable("CicloB", {
      id: bigint("Id", { mode: "number" }).primaryKey(),
      aId: bigint("AId", { mode: "number" }).references(
        (): AnyPgColumn => a.id,
      ),
    });

    expect(() => buildRegistry([a, b])).toThrow(/cycle.*CicloA.*CicloB/i);
  });

  it("refuses a table that references a table outside the set", () => {
    expect(() => buildRegistry([child])).toThrow(/Hijo.*Padre/);
  });
});
