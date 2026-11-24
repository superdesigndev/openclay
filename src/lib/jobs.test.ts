import { expect, test } from "vitest";
import { COLUMN_JOBS, SOURCES, autoMap, cellFrom, fillInputs, identityBody, judgeValue, listRecords, parseCsv, recordsOf, searchBody } from "./jobs";

test("a search answer becomes named rows, whichever provider served it", () => {
  const answer = { output: { companies: [
    { name: "Yahoo", website_url: "https://www.yahoo.com/", company_size: "10K-50K", city: "sunnyvale", country: "us" },
    { title: "Reevo", url: "https://reevo.ai/", entities: [{ properties: { name: "Reevo", workforce: { total: 111 } } }] },
    { name: "Yahoo again", domain: "yahoo.com" },
  ] } };
  const { records, ids } = listRecords("companies", recordsOf(answer));
  expect(records.map((r) => r.domain)).toEqual(["yahoo.com", "reevo.ai"]); // the repeat is dropped
  expect(records[0]).toMatchObject({ name: "Yahoo", employees: "10K-50K", location: "sunnyvale, us" });
  expect(records[1]).toMatchObject({ name: "Reevo", employees: "111" });
  expect(ids).not.toContain("industry"); // a column no row filled is left out
});

test("a row maps to the one identity a tool takes", () => {
  const columns = [{ id: "full_name", label: "full_name" }, { id: "company_domain", label: "company_domain" }, { id: "linkedin_url", label: "linkedin_url" }];
  const identity = [["domain", "full_name"], ["linkedin_url"]];
  const mapping = autoMap(identity, columns, "people");
  expect(mapping).toEqual({ domain: "{company_domain}", full_name: "{full_name}", linkedin_url: "{linkedin_url}" });
  const inputs = fillInputs(mapping, { full_name: "Ada Lovelace", company_domain: "https://www.acme.com/about", linkedin_url: null });
  expect(identityBody(identity, inputs)).toEqual({ domain: "acme.com", full_name: "Ada Lovelace" });
  expect(identityBody(identity, {})).toBeNull();
});

test("an enrichment answer is one record; a judge answer is Yes or No", () => {
  expect(recordsOf({ output: { email: "a@b.co", verified: true }, raw: {} })).toEqual([{ email: "a@b.co", verified: true }]);
  expect(judgeValue({ type: "noul", instructions: "", labels: [] }, { answers: { q: { noul: 0.2 } } })).toEqual({ value: "No", confidence: 0.8 });
});

test("CSV with quotes and commas", () => {
  expect(parseCsv('name,note\n"Acme, Inc","said ""hi"""\n')).toEqual([["name", "note"], ["Acme, Inc", 'said "hi"']]);
});

test("a described search says its country in words; a field search keeps the country filter", () => {
  const companies = SOURCES[0]!;
  expect(searchBody(companies, { q: "AI design agent", country: "AU" })).toEqual({ body: { q: "AI design agent headquartered in Australia" }, prefer: "exa" });
  expect(searchBody(companies, { industry: "software", country: "AU" })).toEqual({ body: { industry: "software", country: "AU" }, prefer: undefined });
  expect(searchBody(companies, { country: "AU" })).toBeNull();
});

test("a list answer is one cell: its items in short, and how many", () => {
  const found = recordsOf({ output: { jobs: [{ title: "Head of Sales", url: "x" }, { title: "SDR" }], count: 2 } }, "jobs");
  expect(cellFrom(found, "*")).toBe("Head of Sales\nSDR");
  expect(cellFrom(found, "count")).toBe(2);
  expect(cellFrom([], "*")).toBeNull();
});

test("find people at company keeps its typed title and limit beside the row's domain", () => {
  const def = COLUMN_JOBS.find((j) => j.id === "people_at")!;
  const inputs = fillInputs({ company_domain: "{domain}", title: "Head of Sales", limit: "3" }, { domain: "attio.com" });
  expect(identityBody(def.identity, inputs)).toEqual({ company_domain: "attio.com", title: "Head of Sales", limit: 3 });
});

test("every column job keeps only fields it answers", () => {
  for (const j of COLUMN_JOBS) expect(j.keep.every((k) => j.fields.includes(k)), j.id).toBe(true);
});
