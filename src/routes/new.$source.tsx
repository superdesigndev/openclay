import { Link, createFileRoute, notFound, useRouter } from "@tanstack/react-router";
import { ChevronLeft, Plus, X } from "lucide-react";
import { useState } from "react";
import { AppShell } from "@/client/components/AppShell";
import { SourceTile } from "@/client/components/SourceTile";
import { ProviderLogo, TregProviders } from "@/client/components/TregProviders";
import { Alert, AlertDescription } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { Spinner } from "@/client/components/ui/spinner";
import { COUNTRIES, SOURCES, searchBody, searchCap, usd, type Cell, type Filter } from "@/lib/jobs";
import { createTable, searchRows } from "@/serverFunctions/tables";

export const Route = createFileRoute("/new/$source")({
  loader: ({ params }) => {
    if (!SOURCES.some((s) => s.id === params.source)) throw notFound();
    return null;
  },
  component: Finder,
});

interface Found { records: Record<string, Cell>[]; ids: string[]; costMicro: number; servedBy: string[]; ignored: string[] }
// the columns a search of each kind fills, shown as empty rows before the first search
const PREVIEW: Record<string, string[]> = {
  companies: ["name", "domain", "industry", "employees", "location", "linkedin_url"],
  people: ["full_name", "title", "company", "company_domain", "location", "linkedin_url"],
  news: ["title", "source", "date", "url"],
};

function Finder() {
  const { source: sourceId } = Route.useParams();
  const source = SOURCES.find((s) => s.id === sourceId)!;
  const router = useRouter();
  const [active, setActive] = useState<string[]>(() => source.filters.filter((f) => f.open).map((f) => f.key));
  const [values, setValues] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState(false);
  const [limit, setLimit] = useState(25);
  const [busy, setBusy] = useState<"search" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [name, setName] = useState("");

  const shown = Object.fromEntries(active.map((k) => [k, values[k] ?? ""]));
  const ready = searchBody(source, shown) !== null;
  const unused = source.filters.filter((f) => !active.includes(f.key));
  const add = (key: string) => {
    setActive((a) => [...a, key]);
    setAdding(false);
  };

  async function run() {
    if (!ready || busy) return;
    setError(null);
    setBusy("search");
    try {
      setFound(await searchRows({ data: { source: source.id, values: shown, limit } }));
      setName((n) => n || Object.values(shown).filter(Boolean).join(" ").split(/[\s,]+/).slice(0, 4).join(" "));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That didn't work.");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!found?.records.length || busy) return;
    setBusy("save");
    try {
      const { id } = await createTable({
        data: {
          name: name.trim() || source.label, kind: source.kind, records: found.records,
          columns: found.ids.map((id) => ({ id, label: id })),
          source: { tool: source.tool, ...shown, limit, served_by: found.servedBy },
        },
      });
      await router.navigate({ to: "/t/$id", params: { id } });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That didn't work.");
      setBusy(null);
    }
  }

  const ids = found?.ids ?? PREVIEW[source.kind] ?? [];
  return (
    <AppShell wide>
      <div className="flex min-h-0 flex-1 overflow-hidden rounded-xl bg-card shadow-md ring-1 ring-border max-md:flex-col">
        {/* what to search for */}
        <form
          className="flex w-[340px] shrink-0 flex-col gap-2.5 overflow-auto border-r border-border p-[18px] max-md:w-full"
          onSubmit={(event) => {
            event.preventDefault();
            void run();
          }}
        >
          <Link to="/" className="inline-flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground">
            <ChevronLeft className="size-4" aria-hidden /> Back
          </Link>
          <div className="mb-2 flex items-center gap-3">
            <SourceTile icon={source.icon} tint={source.tint} />
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">{source.label}</h1>
              <p className="text-sm text-muted-foreground">{source.hint}</p>
            </div>
          </div>

          {unused.some((f) => f.suggested) && (
            <>
              <span className={label}>Suggested</span>
              <div className="flex flex-wrap gap-1.5">
                {unused.filter((f) => f.suggested).map((f) => (
                  <button key={f.key} type="button" onClick={() => add(f.key)}
                    className="cursor-pointer rounded-full border border-info/30 bg-info/5 px-2.5 py-1 text-[12.5px] text-info hover:bg-info/10">
                    {f.label}
                  </button>
                ))}
              </div>
            </>
          )}

          {active.map((key) => {
            const f = source.filters.find((x) => x.key === key)!;
            return (
              <div key={key} className="flex flex-col gap-2 rounded-lg bg-card px-3 py-2.5 shadow-xs ring-1 ring-border">
                <div className="flex items-center gap-1.5">
                  <strong className="font-semibold">{f.label}</strong>
                  {f.type === "tags" && <span className="text-xs text-muted-foreground">is any of</span>}
                  {!f.open && (
                    <button type="button" aria-label={`Remove ${f.label}`} onClick={() => setActive((a) => a.filter((k) => k !== key))}
                      className="ml-auto cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground">
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>
                <FilterInput filter={f} value={values[key] ?? ""} onChange={(v) => setValues((all) => ({ ...all, [key]: v }))} />
              </div>
            );
          })}

          {unused.length > 0 && (
            <div className="relative">
              <button type="button" onClick={() => setAdding(!adding)}
                className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-border py-2 text-muted-foreground hover:bg-muted hover:text-foreground">
                <Plus className="size-4" /> Add filter
              </button>
              {adding && (
                <div className="absolute top-full right-0 left-0 z-20 mt-1.5 rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg">
                  {unused.map((f) => (
                    <button key={f.key} type="button" onClick={() => add(f.key)}
                      className="flex w-full cursor-pointer items-center rounded-lg px-2 py-1.5 text-left hover:bg-muted">
                      {f.label}
                      {!f.identity && <small className="ml-auto text-[11.5px] text-muted-foreground">narrows</small>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <label className="mt-1 flex flex-col gap-1">
            <span className="text-xs font-medium">Number of results</span>
            <Input type="number" min={1} max={100} value={limit}
              onChange={(event) => setLimit(Math.max(1, Math.min(100, Number(event.target.value) || 1)))} />
          </label>

          <div className="mt-auto space-y-2 pt-3">
            <TregProviders tool={source.tool} filled={Object.keys(searchBody(source, shown)?.body ?? {})} note="treg asks them in turn, cheapest first; the first with an answer fills the preview." />
            {active.length > 0 && !ready && (
              <p className="text-xs text-muted-foreground">
                Add what to look for: {source.filters.filter((f) => f.identity).map((f) => f.label.toLowerCase()).join(", ")}.
              </p>
            )}
            <Button type="submit" className="w-full" disabled={!ready || Boolean(busy)}>
              {busy === "search" ? <Spinner /> : null}
              {busy === "search" ? "Searching" : found ? "Search again" : "Search"}
            </Button>
            <p className="text-center text-xs text-muted-foreground">
              free – {usd(searchCap(limit) * 1e6)} for {limit} results, depending on the provider.
            </p>
          </div>
        </form>

        {/* what it found */}
        <div className="flex min-w-0 flex-1 flex-col bg-muted/40 px-[18px] py-3.5">
          {error && (
            <Alert variant="destructive" className="mb-3">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <div className="mb-3 flex min-h-9 flex-wrap items-center gap-2 text-sm">
            {found ? (
              <>
                <strong>{found.records.length} rows</strong>
                <span className="text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5 align-middle">
                    {[...new Set(found.servedBy.map((s) => s.split(".")[0]!))].map((slug) => (
                      <span key={slug} className="inline-flex items-center gap-1"><ProviderLogo slug={slug} size={16} /> {slug}</span>
                    ))}
                  </span>
                  {found.servedBy.length ? " · " : ""}
                  {usd(found.costMicro)}
                </span>
                {found.ignored.length > 0 && (
                  <span className="rounded-full bg-warning/10 px-2 py-0.5 text-xs text-warning">
                    not applied by this provider: {found.ignored.join(", ").replace(/_/g, " ")}
                  </span>
                )}
              </>
            ) : (
              <span className="text-muted-foreground">{busy ? "Searching…" : "Add filters and search to preview results."}</span>
            )}
            <span className="flex-1" />
            {found && <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Table name" aria-label="Table name" className="h-8 w-56 bg-card" />}
            <Button size="sm" onClick={() => void save()} disabled={!found?.records.length || Boolean(busy)}>
              {busy === "save" ? <Spinner /> : null} Create table with {found?.records.length ?? 0} rows
            </Button>
          </div>
          <div className="min-h-0 self-stretch overflow-auto rounded-xl bg-card shadow-xs ring-1 ring-border">
            <table className="w-max min-w-full border-separate border-spacing-0 text-[13px]">
              <thead>
                <tr>
                  <th className={`${th} w-11 min-w-11 text-right text-muted-foreground`}>#</th>
                  {ids.map((id) => (
                    <th key={id} className={th}>{id}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {found
                  ? found.records.map((r, i) => (
                      <tr key={i} className="hover:bg-muted/50">
                        <td className={num}>{i + 1}</td>
                        {ids.map((id) => (
                          <td key={id} className={td} title={String(r[id] ?? "")}>{r[id]}</td>
                        ))}
                      </tr>
                    ))
                  : Array.from({ length: 8 }, (_, i) => (
                      <tr key={i}>
                        <td className={num}>{i + 1}</td>
                        {ids.map((id) => (
                          <td key={id} className={td}>
                            <span className={`block h-2.5 w-[70%] rounded bg-muted ${busy ? "animate-pulse" : ""}`} />
                          </td>
                        ))}
                      </tr>
                    ))}
              </tbody>
            </table>
            {found && !found.records.length && <p className="p-10 text-center text-muted-foreground">Nothing matched. Try other filters.</p>}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

function FilterInput({ filter, value, onChange }: { filter: Filter; value: string; onChange: (value: string) => void }) {
  if (filter.type === "country") {
    return (
      <select value={value} onChange={(event) => onChange(event.target.value)} aria-label={filter.label}
        className="h-8 w-full rounded-lg border border-input bg-background px-2 outline-none focus-visible:border-ring">
        <option value="">Pick a country</option>
        {COUNTRIES.map(([code, text]) => (
          <option key={code} value={code}>{text}</option>
        ))}
      </select>
    );
  }
  return <Input value={value} onChange={(event) => onChange(event.target.value)} placeholder={filter.placeholder} aria-label={filter.label} autoFocus className="h-8" />;
}

const label = "text-[11px] font-semibold tracking-wider text-muted-foreground uppercase";
const th = "sticky top-0 z-10 border-r border-b border-border bg-muted px-2.5 h-[34px] text-left font-medium whitespace-nowrap";
const cellBase = "border-r border-b border-border px-2.5 h-[34px] truncate";
const td = `${cellBase} max-w-[260px] min-w-[120px]`;
// the row number: as narrow as its digits
const num = `${cellBase} w-11 min-w-11 text-right text-muted-foreground tabular-nums`;
