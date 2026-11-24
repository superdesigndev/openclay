import { Link, createFileRoute, notFound, useRouter } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import { useState } from "react";
import { AppShell } from "@/client/components/AppShell";
import { SourceTile } from "@/client/components/SourceTile";
import { Alert, AlertDescription } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { Spinner } from "@/client/components/ui/spinner";
import { SOURCES, searchCap, usd, type Cell } from "@/lib/jobs";
import { createTable, searchRows } from "@/serverFunctions/tables";

export const Route = createFileRoute("/new/$source")({
  loader: ({ params }) => {
    if (!SOURCES.some((s) => s.id === params.source)) throw notFound();
    return null;
  },
  component: Finder,
});

interface Found { records: Record<string, Cell>[]; ids: string[]; costMicro: number; servedBy: string[] }

function Finder() {
  const { source: sourceId } = Route.useParams();
  const source = SOURCES.find((s) => s.id === sourceId)!;
  const router = useRouter();
  const [by, setBy] = useState(source.by[0]!.key);
  const [value, setValue] = useState("");
  const [also, setAlso] = useState("");
  const [limit, setLimit] = useState(25);
  const [busy, setBusy] = useState<"search" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [name, setName] = useState("");
  const field = source.by.find((b) => b.key === by)!;

  async function run() {
    if (!value.trim() || busy) return;
    setError(null);
    setBusy("search");
    try {
      setFound(await searchRows({ data: { source: source.id, by, value, also: also || undefined, limit } }));
      setName((n) => n || value.split(/[\s,]+/).slice(0, 4).join(" "));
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
          source: { tool: source.tool, by, value, also, limit, served_by: found.servedBy },
        },
      });
      await router.navigate({ to: "/t/$id", params: { id } });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That didn't work.");
      setBusy(null);
    }
  }

  return (
    <AppShell wide>
      <div className="flex min-h-0 flex-1 overflow-hidden rounded-xl bg-card shadow-md ring-1 ring-border max-md:flex-col">
        {/* what to search for */}
        <form
          className="flex w-[340px] shrink-0 flex-col gap-3 overflow-auto border-r border-border p-[18px] max-md:w-full"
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
          {source.by.length > 1 && (
            <>
              <span className={label}>Search by</span>
              <div className="flex flex-wrap gap-1.5">
                {source.by.map((b) => (
                  <button
                    key={b.key}
                    type="button"
                    onClick={() => setBy(b.key)}
                    className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[12.5px] ${by === b.key ? "border-foreground bg-foreground text-background" : "border-border hover:bg-muted"}`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </>
          )}
          <label className="flex flex-col gap-1">
            <span className={label}>{field.label}</span>
            <Input value={value} onChange={(event) => setValue(event.target.value)} placeholder={field.placeholder} autoFocus />
          </label>
          {field.also && (
            <label className="flex flex-col gap-1">
              <span className={label}>{field.also.label}</span>
              <Input value={also} onChange={(event) => setAlso(event.target.value)} placeholder={field.also.placeholder} />
            </label>
          )}
          <label className="flex flex-col gap-1">
            <span className={label}>Rows</span>
            <div className="flex gap-1.5">
              {[10, 25, 50, 100].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setLimit(n)}
                  className={`cursor-pointer rounded-full border px-3 py-0.5 text-[12.5px] tabular-nums ${limit === n ? "border-foreground bg-foreground text-background" : "border-border hover:bg-muted"}`}
                >
                  {n}
                </button>
              ))}
            </div>
          </label>
          <div className="mt-auto space-y-2 pt-3">
            <Button type="submit" className="w-full" disabled={!value.trim() || Boolean(busy)}>
              {busy === "search" ? <Spinner /> : null}
              {busy === "search" ? "Searching" : found ? "Search again" : "Search"}
            </Button>
            <p className="text-xs text-muted-foreground">
              A real search through treg, on your team's balance: at most {usd(searchCap(limit) * 1e6)} for {limit} rows.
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
          {found ? (
            <>
              <div className="mb-3 flex min-h-9 flex-wrap items-center gap-2 text-sm">
                <strong>{found.records.length} rows</strong>
                <span className="text-muted-foreground">
                  {found.servedBy.length ? `from ${found.servedBy.map((s) => s.split(".")[0]).join(", ")} · ` : ""}
                  {usd(found.costMicro)}
                </span>
                <span className="flex-1" />
                <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Table name" aria-label="Table name" className="h-8 w-56 bg-card" />
                <Button size="sm" onClick={() => void save()} disabled={!found.records.length || Boolean(busy)}>
                  {busy === "save" ? <Spinner /> : null} Save as table
                </Button>
              </div>
              <div className="min-h-0 overflow-auto rounded-xl bg-card shadow-xs ring-1 ring-border">
                <table className="w-max min-w-full border-separate border-spacing-0 text-[13px]">
                  <thead>
                    <tr>
                      <th className={`${th} w-11 min-w-11 text-right text-muted-foreground`}>#</th>
                      {found.ids.map((id) => (
                        <th key={id} className={th}>{id}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {found.records.map((r, i) => (
                      <tr key={i} className="hover:bg-muted/50">
                        <td className={num}>{i + 1}</td>
                        {found.ids.map((id) => (
                          <td key={id} className={td} title={String(r[id] ?? "")}>{r[id]}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!found.records.length && <p className="p-10 text-center text-muted-foreground">Nothing matched. Try other words.</p>}
              </div>
            </>
          ) : (
            <p className="m-auto max-w-sm text-center text-muted-foreground">
              {busy ? "Searching…" : "Your rows show here first. Save them as a table when they look right."}
            </p>
          )}
        </div>
      </div>
    </AppShell>
  );
}

const label = "text-[11px] font-semibold tracking-wider text-muted-foreground uppercase";
const th = "sticky top-0 z-10 border-r border-b border-border bg-muted px-2.5 h-[34px] text-left font-medium whitespace-nowrap";
const cellBase = "border-r border-b border-border px-2.5 h-[34px] truncate";
const td = `${cellBase} max-w-[260px] min-w-[120px]`;
// the row number: as narrow as its digits
const num = `${cellBase} w-11 min-w-11 text-right text-muted-foreground tabular-nums`;
