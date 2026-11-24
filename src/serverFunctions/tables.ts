import { createServerFn } from "@tanstack/react-start";
import { ensureUserMiddleware } from "@every-app/sdk/tanstack-start";
import * as t from "@/server/tables";

// Each server function runs behind ensureUserMiddleware: `context.user` is the person the Gateway
// signed in, and every query takes their organization's id (a table is the team's).
// Written out one by one: the build finds server functions by this exact shape.
export const getTables = createServerFn()
  .middleware([ensureUserMiddleware])
  .handler(({ context }) => t.listTables(context.user.orgId));

export const getTable = createServerFn()
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => t.tableIdInput.parse(data))
  .handler(({ data, context }) => t.getTable(context.user.orgId, data.tableId));

export const searchRows = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => t.searchInput.parse(data))
  .handler(({ data }) => t.search(data));

export const createTable = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => t.createInput.parse(data))
  .handler(({ data, context }) => t.createTable(context.user.orgId, data));

export const updateTable = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => t.updateInput.parse(data))
  .handler(({ data, context }) => t.updateTable(context.user.orgId, data));

export const deleteTable = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => t.tableIdInput.parse(data))
  .handler(({ data, context }) => t.deleteTable(context.user.orgId, data.tableId));

export const setCell = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => t.cellInput.parse(data))
  .handler(({ data, context }) => t.setCell(context.user.orgId, data));

export const runRow = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => t.runInput.parse(data))
  .handler(({ data, context }) => t.runRow(context.user.orgId, data));

export const getProviders = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => t.providersInput.parse(data))
  .handler(({ data }) => t.providers(data));
