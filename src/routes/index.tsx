import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { ArrowRight, Table2, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { AppShell } from "@/client/components/AppShell";
import { SourceTile } from "@/client/components/SourceTile";
import { TregProviders } from "@/client/components/TregProviders";
import { Alert, AlertDescription } from "@/client/components/ui/alert";
import { SOURCES, parseCsv, uniqueColumnId, type Cell, type Column } from "@/lib/jobs";
import { createTable, deleteTable, getTables } from "@/serverFunctions/tables";

export const Route = createFileRoute("/")({
  loader: () => getTables(),
  head: () => ({ meta: [{ title: "OpenEnrich" }] }),
  component: Start,
});

function Start() {
  const tables = Route.useLoaderData();
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  async function importCsv(chosen: File) {
    setError(null);
    try {
      const [head, ...body] = parseCsv(await chosen.text());
      if (!head || !body.length) throw new Error("That file has no rows.");
      const columns: Column[] = [];
      for (const label of head) columns.push({ id: uniqueColumnId(columns, label), label: label.trim() || "column" });
      const records = body.slice(0, 2000).map((line) => Object.fromEntries(columns.map((c, i): [string, Cell] => [c.id, line[i]?.trim() || null])));
      const { id } = await createTable({ data: { name: chosen.name.replace(/\.csv$/i, ""), kind: "rows", columns, records } });
      await router.navigate({ to: "/t/$id", params: { id } });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That didn't work.");
    }
  }

  return (
    <AppShell wide>
      <div className="mx-auto w-full max-w-[1040px] overflow-y-auto pt-6 pb-16">
        <h1 className="text-3xl font-semibold tracking-tight">OpenEnrich</h1>
        <p className="mt-2 max-w-xl text-muted-foreground">
          Build a list of companies or people, then enrich every row: work emails, phones, company
          data and AI judgments. Each cell is one call through treg, on your team's balance.
        </p>
        {error && (
          <Alert variant="destructive" className="mt-4">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="mt-7 grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3">
          {SOURCES.map((s) => (
            <Link key={s.id} to="/new/$source" params={{ source: s.id }} className={`${card} min-h-44 flex-col gap-3.5 p-[18px]`}>
              <SourceTile icon={s.icon} tint={s.tint} />
              <span>
                <strong className="block text-sm font-semibold">{s.label}</strong>
                <small className="mt-0.5 block text-[12.5px] leading-snug text-muted-foreground">{s.hint}</small>
              </span>
              <span className="mt-auto"><TregProviders tool={s.tool} compact /></span>
            </Link>
          ))}
          <button type="button" onClick={() => file.current?.click()} className={`${card} min-h-44 cursor-pointer flex-col gap-3.5 p-[18px] text-left`}>
            <span className="grid size-[38px] place-items-center rounded-[10px] bg-success/10 text-success">
              <Upload className="size-[19px]" />
            </span>
            <span>
              <strong className="block text-sm font-semibold">Import CSV</strong>
              <small className="mt-0.5 block text-[12.5px] leading-snug text-muted-foreground">Bring a list you already have</small>
            </span>
          </button>
          <input
            ref={file}
            type="file"
            accept=".csv,text/csv"
            hidden
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              event.target.value = "";
              if (chosen) void importCsv(chosen);
            }}
          />
        </div>

        <div className="mt-11 mb-3.5 flex items-baseline gap-2">
          <h2 className="text-xl font-semibold tracking-tight">Your tables</h2>
          <span className="font-mono text-xs text-muted-foreground">{tables.length}</span>
        </div>
        {tables.length ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3">
            {tables.map((t) => (
              <div key={t.id} className="group relative">
                <Link to="/t/$id" params={{ id: t.id }} className={`${card} items-center gap-3.5 px-4 py-3.5`}>
                  <span className="grid size-[38px] shrink-0 place-items-center rounded-[10px] bg-muted text-muted-foreground">
                    <Table2 className="size-[19px]" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-sm font-semibold">{t.name}</strong>
                    <span className="mt-1 block font-mono text-[11.5px] text-muted-foreground">
                      {t.rows} rows · {t.columns} columns{t.parentId ? " · linked" : ""}
                    </span>
                  </span>
                  <ArrowRight className="mr-6 size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                </Link>
                <button
                  type="button"
                  aria-label={`Delete ${t.name}`}
                  onClick={() => {
                    if (!confirm(`Delete the table "${t.name}" and its ${t.rows} rows?`)) return;
                    void deleteTable({ data: { tableId: t.id } }).then(() => router.invalidate());
                  }}
                  className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer rounded-md p-1.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-border p-7 text-center text-muted-foreground">
            No tables yet. Start with a search above, or import a CSV.
          </p>
        )}
      </div>
    </AppShell>
  );
}

const card =
  "flex rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-border transition-[box-shadow,transform] hover:-translate-y-px hover:shadow-md";
