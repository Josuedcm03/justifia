import { is } from "drizzle-orm";
import { PgTable, getTableConfig } from "drizzle-orm/pg-core";

import { eventoAuditoria } from "@/db/audit-schema";
import * as schema from "@/db/schema";

import type { BackupTable } from "./ports";

// The table registry of the backup (BK-5): every table the database holds, in
// foreign-key order, parents before children. It is the only source of table
// and column names that reaches SQL in the export and the restore. Pure over
// the schema: no `server-only`, no environment access.

/** Every Drizzle schema table plus the hand-declared, partitioned audit table. */
export function schemaTables(): PgTable[] {
  const exported = Object.values(schema as Record<string, unknown>).filter(
    (x): x is PgTable => is(x, PgTable),
  );
  return [...exported, eventoAuditoria];
}

function describeTable(table: PgTable): BackupTable {
  const config = getTableConfig(table);
  const primary = config.columns.filter((c) => c.primary).map((c) => c.name);
  const composite = config.primaryKeys[0]?.columns.map((c) => c.name) ?? [];
  const orderBy = primary.length > 0 ? primary : composite;
  if (orderBy.length === 0) {
    throw new Error(`Table ${config.name} has no primary key to order by`);
  }
  const identity = config.columns.find((c) => c.generatedIdentity);
  return { name: config.name, orderBy, identity: identity?.name ?? null };
}

/**
 * Kahn sort over the foreign keys. Ties keep the input order, so the result is
 * deterministic. A self-reference is ignored; a cycle or a reference to a table
 * outside the set throws.
 */
export function buildRegistry(tables: readonly PgTable[]): BackupTable[] {
  const known = new Set(tables.map((t) => getTableConfig(t).name));
  const parentsOf = new Map<string, Set<string>>();

  for (const table of tables) {
    const config = getTableConfig(table);
    const parents = new Set<string>();
    for (const fk of config.foreignKeys) {
      const parent = getTableConfig(fk.reference().foreignTable).name;
      if (parent === config.name) continue;
      if (!known.has(parent)) {
        throw new Error(
          `Table ${config.name} references ${parent}, which is not in the set`,
        );
      }
      parents.add(parent);
    }
    parentsOf.set(config.name, parents);
  }

  const ordered: PgTable[] = [];
  const placed = new Set<string>();
  const pending = [...tables];

  while (pending.length > 0) {
    const index = pending.findIndex((t) =>
      [...(parentsOf.get(getTableConfig(t).name) ?? [])].every((p) =>
        placed.has(p),
      ),
    );
    if (index === -1) {
      const stuck = pending.map((t) => getTableConfig(t).name).join(", ");
      throw new Error(`Foreign-key cycle among tables: ${stuck}`);
    }
    const [next] = pending.splice(index, 1);
    placed.add(getTableConfig(next).name);
    ordered.push(next);
  }

  return ordered.map(describeTable);
}

/** Throws `Unregistered table: <names>` when an inventory table is absent. */
export function assertRegistryComplete(
  inventory: readonly PgTable[],
  registry: readonly BackupTable[],
): void {
  const registered = new Set(registry.map((t) => t.name));
  const missing = inventory
    .map((t) => getTableConfig(t).name)
    .filter((name) => !registered.has(name));
  if (missing.length > 0) {
    throw new Error(`Unregistered table: ${missing.join(", ")}`);
  }
}

export const BACKUP_REGISTRY: readonly BackupTable[] =
  buildRegistry(schemaTables());
