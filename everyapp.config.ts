import { defineEveryApp } from "@every-app/sdk";

// defineEveryApp types the manifest. The Gateway keeps it; the Worker gets
// the bindings it lists (env.DB), never the file.
export default defineEveryApp({
  id: "openenrich",
  name: "OpenEnrich",
  description:
    "Build a list of companies or people, then enrich every row: emails, phones, company data, AI judgments.",
  resources: {
    d1: ["DB"],
  },
  // What the Gateway does for the app with keys it holds. A call for anything not listed is refused.
  capabilities: {
    treg: {
      access: "read",
      why: "Runs the searches and the enrichment of each row.",
    },
  },
  // `everyapp configure openenrich` walks these. Treg isn't in the Gateway's
  // catalog, so its spec ships in .everyapp/providers/treg.json.
  features: {
    treg: {
      name: "Treg",
      required: true,
      why: "Every search and enrichment runs through Treg, paid per lookup.",
      steps: [
        "Create a team token on Treg (treg org agent-new <name>): https://treg.to/docs",
      ],
      capabilities: ["treg"],
    },
  },
});
