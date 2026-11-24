import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { Cell, Column, Kind, Run } from "@/lib/jobs";

/** A table belongs to the organization: every member reads and writes it. */
export const tables = sqliteTable(
  "tables",
  {
    id: text("id").primaryKey(),
    // The Gateway's organization id (`user.orgId`); every query filters by it.
    orgId: text("org_id").notNull(),
    name: text("name").notNull(),
    kind: text("kind").$type<Kind>().notNull(),
    // A linked table (the people found at a company): the table and column that fill it.
    parentId: text("parent_id"),
    parentGroup: text("parent_group"),
    // The search it was made from, kept for the record.
    source: text("source", { mode: "json" }).$type<Record<string, string | number | string[]>>(),
    columns: text("columns", { mode: "json" }).$type<Column[]>().notNull(),
    createdAt: text("created_at").notNull().default(sql`(current_timestamp)`),
  },
  (t) => [uniqueIndex("tables_org_name").on(t.orgId, t.name)],
);

export const rows = sqliteTable(
  "rows",
  {
    id: text("id").primaryKey(),
    tableId: text("table_id").notNull(),
    orgId: text("org_id").notNull(),
    parentRow: text("parent_row"),
    position: integer("position").notNull(),
    // Values only; how a job cell was filled is in `runs`, one run per column group.
    cells: text("cells", { mode: "json" }).$type<Record<string, Cell>>().notNull(),
    runs: text("runs", { mode: "json" }).$type<Record<string, Run>>().notNull(),
  },
  (t) => [index("rows_table").on(t.tableId, t.position)],
);
