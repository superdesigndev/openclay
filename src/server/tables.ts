// The organization's tables, and the calls that fill them. Every outside call goes to treg through
// the Gateway (integrationFetch): the app never holds the treg key. Every query is scoped by the
// organization's id, so a table is the team's: every member reads and writes it.
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { env } from "cloudflare:workers";
import { integrationFetch } from "@every-app/sdk/server";
import { z } from "zod";
import { db } from "@/db";
import { rows, tables } from "@/db/schema";
import {
  COLUMN_JOBS, MAX_SEEDS, ROUTE_CAP_USD, SOURCES, cellFrom, fillInputs, identityBody, judgeBody, judgeValue,
  listRecords, recordsOf, searchBody, searchCap, slug,
  type Cell, type Column, type Run,
} from "@/lib/jobs";

const MAX_ROWS = 2000; // a table's rows. ponytail: one read returns them all; page past this
const PEOPLE_PER_COMPANY = 5;

const cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const judge = z.object({ type: z.enum(["noul", "choice"]), instructions: z.string().min(3).max(2000), labels: z.array(z.string().max(60)).max(12) }).strict();
const job = z.object({
  group: z.string().max(80), tool: z.string().max(120), inputs: z.record(z.string(), z.string().max(500)),
  field: z.string().max(80).optional(), linked: z.boolean().optional(), child: z.string().optional(), judge: judge.optional(),
  identity: z.array(z.array(z.string().max(60)).max(6)).max(8).optional(), list: z.string().max(60).optional(),
}).strict();
const column = z.object({ id: z.string().min(1).max(80), label: z.string().min(1).max(120), job: job.optional() }).strict();
const id = z.string().uuid();

export const searchInput = z.object({
  source: z.string(), values: z.record(z.string().max(40), z.string().max(400)), limit: z.number().int().min(1).max(100),
}).strict();
export const createInput = z.object({
  name: z.string().trim().min(1).max(80), kind: z.enum(["companies", "people", "news", "rows"]),
  columns: z.array(column).min(1).max(60), records: z.array(z.record(z.string(), cell)).max(MAX_ROWS),
  source: z.record(z.string(), z.union([z.string(), z.number(), z.array(z.string())])).optional(),
}).strict();
export const tableIdInput = z.object({ tableId: id }).strict();
export const updateInput = z.object({ tableId: id, name: z.string().trim().min(1).max(80).optional(), columns: z.array(column).max(60).optional() }).strict();
export const cellInput = z.object({ rowId: id, column: z.string().max(80), value: cell }).strict();
export const runInput = z.object({ tableId: id, group: z.string().max(80), rowId: id }).strict();

// ---- treg ----------------------------------------------------------------------------------------
interface Answer { status: number; json: unknown; costMicro: number; servedBy: string | null; ignored: string[] }

/** One call to a treg catalog tool, with the key the Gateway holds and a ceiling on what it may spend. */
async function treg(tool: string, body: unknown, maxCost = ROUTE_CAP_USD, prefer?: string): Promise<Answer> {
  // People at a company: Exa searches by meaning and reads a domain as words ("superdesign.dev"
  // finds founders of other "Super Design"s), so it is never asked when the search names a domain.
  const exclude = tool === "treg.people.search" && (body as { company_domain?: unknown }).company_domain && prefer !== "exa" ? "exa" : "";
  const fetchTreg = integrationFetch({ env, provider: "treg" });
  const payload = JSON.stringify(body);
  // Same tool and inputs, same key: treg replays the stored answer for nothing instead of charging again.
  // The preferred provider is part of the key: the same words asked of another provider are another call.
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${tool}\n${payload}\n${prefer ?? ""}\n${exclude}`));
  const key = "oe-" + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 44);
  const res = await fetchTreg(`https://treg.to/call/${tool}`, {
    method: "POST",
    headers: {
      "content-type": "application/json", "Idempotency-Key": key, "X-Treg-Route-Max-Cost": String(maxCost),
      // that provider alone: no falling through to the ones that would answer something else
      ...(prefer ? { "X-Treg-Route-Prefer": prefer, "X-Treg-Route-Waterfall": "0" } : {}),
      ...(exclude ? { "X-Treg-Route-Exclude": exclude } : {}),
    },
    body: payload,
  });
  const json: unknown = await res.json().catch(() => ({}));
  const meta = ((json as { _treg?: Record<string, unknown> })?._treg ?? {}) as Record<string, unknown>;
  return {
    status: res.status, json,
    costMicro: Number(res.headers.get("x-treg-cost-micro") ?? meta.charged_micro ?? 0) || 0,
    servedBy: res.headers.get("x-treg-served-by") ?? (typeof meta.served_by === "string" ? meta.served_by : null),
    ignored: (res.headers.get("x-treg-ignored-filters") ?? "").split(",").map((x) => x.trim()).filter(Boolean),
  };
}

/** Why a call that didn't answer 2xx failed, in words a person can act on. */
function refusal(a: Answer): string {
  const j = (a.json ?? {}) as Record<string, unknown>;
  const d = (j.detail && typeof j.detail === "object" ? j.detail : j) as Record<string, unknown>;
  if (d.error === "insufficient_balance") return "The treg balance is too low. Top up at treg.to, then run it again.";
  if (d.error === "route_max_cost") return "Every provider left would cost more than the row's cap. Nothing was charged.";
  if (d.error === "integration_not_configured") return "The Gateway has no treg key yet (TREG_API_TOKEN).";
  return String(d.message ?? d.error ?? (typeof j.detail === "string" ? j.detail : "") ?? "") || `treg answered ${a.status}`;
}

// ---- who answers a tool -------------------------------------------------------------------------
export const providersInput = z.object({ tools: z.array(z.string().regex(/^[a-z0-9.\-_]+$/).max(120)).max(40) }).strict();
export interface Provider { slug: string; accepts: string[][] }
const PROVIDERS = new Map<string, Provider[]>(); // kept while the Worker lives: the catalog changes rarely

/**
 * The providers behind each routed tool, in the order treg asks them (its routing plan), each with
 * the input sets it can answer from. Free: a catalog read.
 */
export async function providers({ tools }: z.infer<typeof providersInput>) {
  // decoration: with no treg key the page simply shows no logos
  const fetchTreg = integrationFetch({ env, provider: "treg", optional: true });
  if (!fetchTreg) return {};
  const out: Record<string, Provider[]> = {};
  await Promise.all(
    tools.map(async (tool) => {
      let found = PROVIDERS.get(tool);
      if (!found) {
        const res = await fetchTreg(`https://treg.to/catalog/endpoints/${tool}`).catch(() => null);
        const json = res?.ok ? ((await res.json().catch(() => null)) as { routing?: { plan?: { endpoint_id?: string; accepts?: string[][] }[] } } | null) : null;
        const bySlug = new Map<string, Provider>();
        for (const c of json?.routing?.plan ?? []) {
          const slug = String(c.endpoint_id ?? "").split(".")[0]!;
          if (!slug) continue;
          const p = bySlug.get(slug) ?? { slug, accepts: [] };
          p.accepts.push(...(c.accepts ?? []));
          bySlug.set(slug, p);
        }
        found = [...bySlug.values()];
        if (found.length) PROVIDERS.set(tool, found);
      }
      out[tool] = found;
    }),
  );
  return out;
}

// ---- searches ------------------------------------------------------------------------------------
/** A search's rows, named and deduplicated, to preview before they become a table. */
export async function search({ source: sourceId, values, limit }: z.infer<typeof searchInput>) {
  const source = SOURCES.find((s) => s.id === sourceId);
  const made = source && searchBody(source, values);
  if (!source || !made) throw new Error("Add at least one filter that says what to look for.");
  const { body, prefer } = made;
  // lookalikes: each seed is its own search
  const seeds = source.split && Array.isArray(body[source.split]) ? (body[source.split] as string[]).slice(0, MAX_SEEDS) : null;
  const bodies = seeds ? seeds.map((seed) => ({ ...body, [source.split!]: seed })) : [body];
  const each = Math.max(1, Math.ceil(limit / bodies.length));
  const ask = (provider?: string) => Promise.all(bodies.map((b) => treg(source.tool, { ...b, limit: each }, searchCap(each), provider)));
  let answers = await ask(prefer);
  // the preferred provider is down or has nothing: any provider is better than no rows
  if (prefer && !answers.some((a) => a.status < 400 && recordsOf(a.json).length)) answers = await ask();
  const ok = answers.filter((a) => a.status < 400);
  if (!ok.length) throw new Error(refusal(answers[0]!));
  const { records, ids } = listRecords(source.kind, ok.flatMap((a) => recordsOf(a.json)), limit);
  return {
    records, ids,
    costMicro: answers.reduce((n, a) => n + a.costMicro, 0),
    servedBy: [...new Set(ok.map((a) => a.servedBy).filter((s) => s !== null))],
    // filters the provider that answered could not apply
    ignored: [...new Set(ok.flatMap((a) => a.ignored))],
  };
}

// ---- tables --------------------------------------------------------------------------------------
async function own(orgId: string, tableId: string) {
  const [table] = await db.select().from(tables).where(and(eq(tables.id, tableId), eq(tables.orgId, orgId)));
  if (!table) throw new Error("No such table");
  return table;
}

export async function listTables(orgId: string) {
  return db
    .select({
      id: tables.id, name: tables.name, kind: tables.kind, parentId: tables.parentId, createdAt: tables.createdAt,
      columns: sql<number>`json_array_length(${tables.columns})`,
      // spelled out: inside a subquery drizzle writes bare column names, and both tables have an `id`
      rows: sql<number>`(select count(*) from "rows" where "rows"."table_id" = "tables"."id")`,
    })
    .from(tables)
    .where(eq(tables.orgId, orgId))
    .orderBy(desc(tables.createdAt));
}

export async function getTable(orgId: string, tableId: string) {
  const table = await own(orgId, tableId);
  const items = await db
    .select({ id: rows.id, parentRow: rows.parentRow, cells: rows.cells, runs: rows.runs })
    .from(rows)
    .where(and(eq(rows.tableId, tableId), eq(rows.orgId, orgId)))
    .orderBy(asc(rows.position))
    .limit(MAX_ROWS);
  const [parent] = table.parentId
    ? await db.select({ id: tables.id, name: tables.name }).from(tables).where(and(eq(tables.id, table.parentId), eq(tables.orgId, orgId)))
    : [];
  return { table, rows: items, parent: parent ?? null };
}

/** `name`, or `name-2`, `name-3`… when the organization already has one. */
async function freeName(orgId: string, wanted: string) {
  const taken = new Set((await db.select({ name: tables.name }).from(tables).where(eq(tables.orgId, orgId))).map((t) => t.name));
  const base = slug(wanted);
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base}-${n}`;
  return name;
}

async function insertRows(orgId: string, tableId: string, records: Record<string, Cell>[], from = 0, parentRow: string | null = null) {
  const values = records.map((cells, i) => ({ id: crypto.randomUUID(), tableId, orgId, parentRow, position: from + i, cells, runs: {} }));
  // D1 takes 100 bound values a statement: 7 a row.
  for (let i = 0; i < values.length; i += 14) await db.insert(rows).values(values.slice(i, i + 14));
}

export async function createTable(orgId: string, input: z.infer<typeof createInput>, parent?: { id: string; group: string }) {
  const tableId = crypto.randomUUID();
  await db.insert(tables).values({
    id: tableId, orgId, name: await freeName(orgId, input.name), kind: input.kind, columns: input.columns,
    source: input.source ?? null, parentId: parent?.id ?? null, parentGroup: parent?.group ?? null,
  });
  await insertRows(orgId, tableId, input.records);
  return { id: tableId };
}

export async function updateTable(orgId: string, { tableId, name, columns }: z.infer<typeof updateInput>) {
  const table = await own(orgId, tableId);
  await db
    .update(tables)
    .set({
      ...(name && slug(name) !== table.name ? { name: await freeName(orgId, name) } : {}),
      ...(columns ? { columns } : {}),
    })
    .where(eq(tables.id, tableId));
}

/** Delete a table and its rows. A linked table made from it stays, unlinked. */
export async function deleteTable(orgId: string, tableId: string) {
  await own(orgId, tableId);
  await db.delete(rows).where(and(eq(rows.tableId, tableId), eq(rows.orgId, orgId)));
  await db.update(tables).set({ parentId: null, parentGroup: null }).where(and(eq(tables.parentId, tableId), eq(tables.orgId, orgId)));
  await db.delete(tables).where(and(eq(tables.id, tableId), eq(tables.orgId, orgId)));
}

export async function setCell(orgId: string, { rowId, column, value }: z.infer<typeof cellInput>) {
  const [row] = await db.select().from(rows).where(and(eq(rows.id, rowId), eq(rows.orgId, orgId)));
  if (!row) throw new Error("No such row");
  await db.update(rows).set({ cells: { ...row.cells, [column]: value } }).where(eq(rows.id, rowId));
}

// ---- one row of a column -------------------------------------------------------------------------
const PEOPLE_COLUMNS = ["full_name", "title", "company", "company_domain", "location", "linkedin_url", "email"];

/**
 * Fill one row's cells for one column group: one call to the column's tool, its answer written to
 * every column of the group, and how it went kept as the row's run. The page calls this row by row.
 */
export async function runRow(orgId: string, { tableId, group, rowId }: z.infer<typeof runInput>) {
  const table = await own(orgId, tableId);
  const cols = table.columns.filter((c) => c.job?.group === group);
  const spec = cols[0]?.job;
  const [row] = await db.select().from(rows).where(and(eq(rows.id, rowId), eq(rows.tableId, tableId), eq(rows.orgId, orgId)));
  if (!spec || !row) throw new Error("No such column or row");
  const def = COLUMN_JOBS.find((j) => j.tool === spec.tool && Boolean(j.linked) === Boolean(spec.linked));
  const cells = { ...row.cells };
  for (const c of cols) cells[c.id] = null;
  const done = async (run: Omit<Run, "at">, child: string | null = null) => {
    const runs = { ...row.runs, [group]: { ...run, at: new Date().toISOString() } };
    await db.update(rows).set({ cells, runs }).where(eq(rows.id, rowId));
    return { row: { id: row.id, parentRow: row.parentRow, cells, runs }, child };
  };

  // an AI judgment: one question over the row's plain columns
  if (spec.judge) {
    const body = judgeBody(spec.judge, row.cells, table.columns);
    if (!body) return done({ state: "miss", error: "Nothing in this row to judge", cost_micro: 0, inputs: {} });
    const a = await treg(spec.tool, body);
    if (a.status >= 400) return done({ state: "error", error: refusal(a), cost_micro: a.costMicro, inputs: {} });
    const { value, confidence } = judgeValue(spec.judge, a.json);
    cells[cols[0]!.id] = value;
    return done({ state: value === null ? "miss" : "hit", cost_micro: a.costMicro, served_by: a.servedBy, confidence, inputs: {} });
  }

  const inputs = fillInputs(spec.inputs, row.cells);
  const identity = spec.identity ?? def?.identity ?? [];
  const body = identityBody(identity, inputs);
  if (!body) {
    const needs = identity.map((alt) => alt.join(" + ")).join(", or ");
    return done({ state: "miss", error: `This row has no ${needs}`, cost_micro: 0, inputs });
  }
  const perCompany = Math.min(25, Math.max(1, Number(body.limit) || PEOPLE_PER_COMPANY));
  const a = await treg(spec.tool, spec.linked ? { ...body, limit: perCompany } : body, spec.linked ? searchCap(perCompany) : ROUTE_CAP_USD);
  // a lookup's 404 is the provider saying it has nothing on this row
  if (a.status === 404) return done({ state: "miss", cost_micro: a.costMicro, inputs: body });
  if (a.status >= 400) return done({ state: "error", error: refusal(a), cost_micro: a.costMicro, inputs: body });
  const found = recordsOf(a.json, spec.list);

  // the people found go to a table of their own, linked to this row
  if (spec.linked) {
    const { records } = listRecords("people", found, perCompany);
    for (const r of records) r.company_domain ||= String(body.company_domain ?? "");
    let [child] = await db.select().from(tables).where(and(eq(tables.parentId, tableId), eq(tables.parentGroup, group), eq(tables.orgId, orgId)));
    if (!child && records.length) {
      const made = await createTable(orgId, {
        name: `${table.name}-people`, kind: "people", records: [],
        columns: PEOPLE_COLUMNS.map((c): Column => ({ id: c, label: c })),
      }, { id: tableId, group });
      [child] = await db.select().from(tables).where(eq(tables.id, made.id));
    }
    if (child) {
      // running a company again replaces its people
      await db.delete(rows).where(and(eq(rows.tableId, child.id), eq(rows.parentRow, rowId), eq(rows.orgId, orgId)));
      const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`coalesce(max(${rows.position}), -1) + 1` }).from(rows).where(eq(rows.tableId, child.id));
      await insertRows(orgId, child.id, records, n, rowId);
    }
    cells[cols[0]!.id] = records.length ? `${records.length} ${records.length === 1 ? "person" : "people"}` : null;
    return done({ state: records.length ? "hit" : "miss", cost_micro: a.costMicro, served_by: a.servedBy, inputs: body }, child?.id ?? null);
  }

  for (const c of cols) cells[c.id] = c.job?.field ? cellFrom(found, c.job.field) : null;
  const hit = cols.some((c) => cells[c.id] != null && cells[c.id] !== "");
  return done({ state: hit ? "hit" : "miss", cost_micro: a.costMicro, served_by: a.servedBy, inputs: body });
}
