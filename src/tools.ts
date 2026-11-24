// The app's tools for AI clients (Claude, Cursor, ...). The Gateway serves them at /mcp and calls
// each with the signed-in user; the app never speaks MCP itself. Read-only for now.
import { defineTools } from "@every-app/sdk/server";
import { z } from "zod";
import * as tables from "@/server/tables";

export const tools = defineTools(
  {
    list_tables: {
      description: "List the organization's tables: id, name, kind, row and column counts.",
      risk: "read",
      input: z.object({}).strict(),
      handler: (_input, { user }) => tables.listTables(user.orgId),
    },
    get_table: {
      description: "One table: its columns and every row's cells. A job column's run (state, cost, provider) is in the row's `runs`, keyed by the column's group.",
      risk: "read",
      input: tables.tableIdInput,
      handler: (input, { user }) => tables.getTable(user.orgId, input.tableId),
    },
  },
  { instructions: "Never guess table ids: call list_tables first when an id isn't already known." },
);
