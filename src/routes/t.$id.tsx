import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { ChevronDown, ChevronLeft, Download, Pencil, Play, Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AppShell } from "@/client/components/AppShell";
import { ProviderLogo, TregProviders } from "@/client/components/TregProviders";
import { Alert, AlertDescription } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import {
  COLUMN_JOBS, autoMap, linkOf, toCsv, uniqueColumnId, usd,
  type Cell, type Column, type ColumnJob, type Job, type Row,
} from "@/lib/jobs";
import { getTable, runRow, setCell, updateTable } from "@/serverFunctions/tables";

export const Route = createFileRoute("/t/$id")({
  loader: ({ params }) => getTable({ data: { tableId: params.id } }),
  // a table changes behind the page (a run on its parent fills it): never show a kept copy
  staleTime: 0,
  gcTime: 0,
  head: ({ loaderData }) => ({ meta: loaderData ? [{ title: loaderData.table.name }] : [] }),
  component: TablePage,
});

type Panel = { mode: "add" } | { mode: "config"; def: ColumnJob } | { mode: "cell"; rowId: string; columnId: string } | null;
interface Running { label: string; done: number; total: number; spent: number }
const POOL = 4; // rows in flight per run

function TablePage() {
  const loaded = Route.useLoaderData();
  const router = useRouter();
  const { table, parent } = loaded;
  const [columns, setColumns] = useState<Column[]>(table.columns);
  const [rows, setRows] = useState<Row[]>(loaded.rows);
  const [panel, setPanel] = useState<Panel>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [busy, setBusy] = useState<Set<string>>(new Set()); // `${rowId}:${group}` being asked now
  const [runs, setRuns] = useState<Record<string, Running>>({});
  const [children, setChildren] = useState<Record<string, string>>({}); // group -> linked table id
  const [naming, setNaming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stop = useRef(new Set<string>());

  // another table (a linked one, the parent) is this same route with new data
  useEffect(() => {
    setPanel(null);
    setRuns({});
  }, [loaded.table.id]);
  // whenever the server's copy arrives again (a people table after its companies were re-run), show it
  useEffect(() => {
    setColumns(loaded.table.columns);
    setRows(loaded.rows);
  }, [loaded]);

  const fail = (cause: unknown) => setError(cause instanceof Error ? cause.message : "That didn't work.");
  async function saveColumns(next: Column[]) {
    setColumns(next);
    await updateTable({ data: { tableId: table.id, columns: next } }).catch(fail);
  }

  /** Fill a column group, a few rows at a time: the first `count` rows it hasn't run on, or `ids`. */
  async function runGroup(group: string, cols: Column[], which: number | "all" | "again" | string[]) {
    if (runs[group]) return;
    const todo = Array.isArray(which)
      ? rows.filter((r) => which.includes(r.id))
      : rows.filter((r) => which === "again" || !r.runs[group]).slice(0, typeof which === "number" ? which : undefined);
    if (!todo.length) return;
    const label = cols.find((c) => c.job?.group === group)?.label ?? group;
    let done = 0, spent = 0;
    setRuns((r) => ({ ...r, [group]: { label, done, total: todo.length, spent } }));
    stop.current.delete(group);
    const queue = [...todo];
    const worker = async () => {
      for (let row = queue.shift(); row && !stop.current.has(group); row = queue.shift()) {
        const key = `${row.id}:${group}`;
        setBusy((b) => new Set(b).add(key));
        try {
          const answer = await runRow({ data: { tableId: table.id, group, rowId: row.id } });
          setRows((all) => all.map((r) => (r.id === answer.row.id ? answer.row : r)));
          if (answer.child) setChildren((c) => ({ ...c, [group]: answer.child! }));
          spent += answer.row.runs[group]?.cost_micro ?? 0;
          // a short balance stops the run: every next row would fail the same way
          if (answer.row.runs[group]?.error?.includes("balance")) stop.current.add(group);
        } catch (cause) {
          fail(cause);
          stop.current.add(group);
        }
        setBusy((b) => {
          const next = new Set(b);
          next.delete(key);
          return next;
        });
        setRuns((r) => ({ ...r, [group]: { label, done: ++done, total: todo.length, spent } }));
      }
    };
    await Promise.all(Array.from({ length: POOL }, worker));
    setRuns(({ [group]: _, ...rest }) => rest);
  }

  async function addColumns(added: Column[], runFirst: boolean) {
    const next = [...columns, ...added];
    await saveColumns(next);
    setPanel(null);
    const group = added[0]?.job?.group;
    if (group && runFirst) void runGroup(group, next, 10);
  }

  const remaining = (group: string) => rows.filter((r) => !r.runs[group]).length;
  const cellAt = panel?.mode === "cell" ? { row: rows.find((r) => r.id === panel.rowId), column: columns.find((c) => c.id === panel.columnId) } : null;

  return (
    <AppShell wide>
      <div className="flex shrink-0 flex-wrap items-center gap-3" onClick={() => setMenu(null)}>
        <Link to="/" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" aria-hidden /> Tables
        </Link>
        {parent && (
          <Link to="/t/$id" params={{ id: parent.id }} className="text-xs text-muted-foreground hover:text-foreground">
            ← {parent.name}
          </Link>
        )}
        {naming !== null ? (
          <Input
            value={naming}
            autoFocus
            onChange={(event) => setNaming(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setNaming(null);
              if (event.key === "Enter") event.currentTarget.blur();
            }}
            onBlur={() => {
              const name = naming.trim();
              setNaming(null);
              if (name && name !== table.name) void updateTable({ data: { tableId: table.id, name } }).then(() => router.invalidate()).catch(fail);
            }}
            className="h-8 w-72 text-lg"
          />
        ) : (
          <button type="button" title="Rename" onClick={() => setNaming(table.name)} className="group -ml-1 flex cursor-text items-center gap-1.5 rounded-md px-1 text-xl font-semibold tracking-tight hover:bg-muted">
            {table.name}
            <Pencil className="size-3.5 text-muted-foreground opacity-0 group-hover:opacity-100" />
          </button>
        )}
        <span className="text-xs text-muted-foreground">
          {rows.length} rows · {columns.length} columns
        </span>
        {Object.entries(runs).map(([group, x]) => (
          <span key={group} className="inline-flex items-center gap-1.5 text-xs text-info">
            <span className="size-[7px] animate-pulse rounded-full bg-info" />
            {x.label} {x.done} / {x.total} · {usd(x.spent)}
            <button type="button" className="cursor-pointer rounded px-1.5 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => stop.current.add(group)}>
              Stop
            </button>
          </span>
        ))}
        <span className="flex-1" />
        <Button variant="outline" size="sm" onClick={() => download(`${table.name}.csv`, toCsv(columns, rows))}>
          <Download /> Export CSV
        </Button>
        <Button size="sm" onClick={() => setPanel({ mode: "add" })}>
          <Plus /> Add column
        </Button>
      </div>
      {error && (
        <Alert variant="destructive" className="shrink-0">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="flex min-h-0 flex-1 gap-3.5 max-md:flex-col">
        <div className="max-h-full min-w-0 flex-1 self-start overflow-auto rounded-xl bg-card shadow-xs ring-1 ring-border" onClick={() => setMenu(null)}>
          <table className="w-max min-w-full border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr>
                <th className={`${th} w-11 min-w-11 cursor-default text-right text-muted-foreground`}>#</th>
                {columns.map((c) => (
                  <th
                    key={c.id}
                    className={`${th} relative cursor-pointer select-none hover:bg-accent ${menu === c.id ? "bg-accent" : ""}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      setMenu(menu === c.id ? null : c.id);
                    }}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {c.job && <span className="size-2 rounded-xs bg-info" />}
                      {c.label}
                      <ChevronDown className="size-3 text-muted-foreground" />
                    </span>
                    {menu === c.id && (
                      <ColumnMenu
                        column={c}
                        left={c.job ? remaining(c.job.group) : 0}
                        running={Boolean(c.job && runs[c.job.group])}
                        onRename={(label) => void saveColumns(columns.map((x) => (x.id === c.id ? { ...x, label } : x)))}
                        onRun={(which) => c.job && void runGroup(c.job.group, columns, which)}
                        onDelete={() => void saveColumns(columns.filter((x) => x.id !== c.id))}
                        close={() => setMenu(null)}
                      />
                    )}
                  </th>
                ))}
                <th className={`${th} min-w-36 border-r-0 border-l border-dashed`}>
                  <button type="button" className="cursor-pointer font-medium text-primary" onClick={() => setPanel({ mode: "add" })}>
                    + Add column
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id} className="hover:bg-muted/50">
                  <td className={num}>{i + 1}</td>
                  {columns.map((c) => {
                    const on = panel?.mode === "cell" && panel.rowId === r.id && panel.columnId === c.id;
                    return (
                      <td
                        key={c.id}
                        className={`${td} cursor-pointer ${on ? "outline-2 -outline-offset-2 outline-primary" : ""}`}
                        onClick={() => setPanel({ mode: "cell", rowId: r.id, columnId: c.id })}
                      >
                        <CellView row={r} column={c} busy={Boolean(c.job && busy.has(`${r.id}:${c.job.group}`))} />
                      </td>
                    );
                  })}
                  <td className={`${td} border-r-0 border-l border-dashed`} />
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p className="p-10 text-center text-muted-foreground">No rows yet.</p>}
        </div>

        {panel && (
          <aside className="flex min-h-0 w-[400px] shrink-0 flex-col overflow-hidden rounded-xl bg-card shadow-md ring-1 ring-border max-md:w-full">
            {panel.mode === "add" && (
              <AddPanel kind={table.kind} close={() => setPanel(null)} pick={(def) => setPanel({ mode: "config", def })}
                addText={(label) => void addColumns([{ id: uniqueColumnId(columns, label), label }], false)} />
            )}
            {panel.mode === "config" && (
              <ConfigPanel def={panel.def} columns={columns} kind={table.kind} rows={rows.length}
                back={() => setPanel({ mode: "add" })} close={() => setPanel(null)} add={addColumns} />
            )}
            {panel.mode === "cell" && cellAt?.row && cellAt.column && (
              <CellPanel
                key={`${panel.rowId}:${panel.columnId}`}
                row={cellAt.row}
                column={cellAt.column}
                child={cellAt.column.job ? children[cellAt.column.job.group] ?? cellAt.column.job.child : undefined}
                running={Boolean(cellAt.column.job && busy.has(`${cellAt.row.id}:${cellAt.column.job.group}`))}
                close={() => setPanel(null)}
                rerun={() => cellAt.column?.job && void runGroup(cellAt.column.job.group, columns, [cellAt.row!.id])}
                save={(value) => {
                  setRows((all) => all.map((r) => (r.id === panel.rowId ? { ...r, cells: { ...r.cells, [panel.columnId]: value } } : r)));
                  void setCell({ data: { rowId: panel.rowId, column: panel.columnId, value } }).catch(fail);
                }}
              />
            )}
          </aside>
        )}
      </div>
    </AppShell>
  );
}

/** A cell as the grid shows it: its value, or how its job went. */
function CellView({ row, column, busy }: { row: Row; column: Column; busy: boolean }) {
  const value = row.cells[column.id];
  const run = column.job ? row.runs[column.job.group] : undefined;
  if (busy) return <Pill tone="live">running</Pill>;
  if (run?.state === "error") return <Pill tone="error">error</Pill>;
  if (value == null || value === "") {
    return run ? <span className="text-muted-foreground/70">no result</span> : null;
  }
  if (column.job?.linked) return <Pill tone="link">{value} →</Pill>;
  if (column.job?.judge && (value === "Yes" || value === "No")) return <Pill tone={value === "Yes" ? "yes" : "muted"}>{value}</Pill>;
  if (typeof value === "boolean") return <Pill tone={value ? "yes" : "muted"}>{String(value)}</Pill>;
  const text = String(value);
  const lines = text.split("\n");
  return <>{lines.length > 1 ? `${lines[0]}  +${lines.length - 1}` : text}</>;
}

function ColumnMenu({ column, left, running, onRename, onRun, onDelete, close }: {
  column: Column; left: number; running: boolean;
  onRename: (label: string) => void; onRun: (which: number | "all" | "again") => void; onDelete: () => void; close: () => void;
}) {
  const item = "block w-full cursor-pointer rounded-md px-2.5 py-1.5 text-left font-normal hover:bg-muted disabled:cursor-default disabled:opacity-45";
  const act = (work: () => void) => () => {
    close();
    work();
  };
  return (
    <div className="absolute top-full left-0 z-30 mt-1 min-w-52 rounded-[10px] border border-border bg-popover p-1 text-popover-foreground shadow-lg" onClick={(event) => event.stopPropagation()}>
      <form
        className="flex gap-1.5 p-1"
        onSubmit={(event) => {
          event.preventDefault();
          const label = new FormData(event.currentTarget).get("label")?.toString().trim();
          if (label) act(() => onRename(label))();
        }}
      >
        <Input name="label" defaultValue={column.label} aria-label="Column name" className="h-7 min-w-0 flex-1" />
        <button className="cursor-pointer rounded-md px-2 text-muted-foreground hover:bg-muted hover:text-foreground">Rename</button>
      </form>
      <hr className="my-1 border-border" />
      {column.job && (
        <>
          <button type="button" className={item} disabled={!left || running} onClick={act(() => onRun(10))}>Run 10 rows</button>
          <button type="button" className={item} disabled={!left || running} onClick={act(() => onRun("all"))}>Run {left} rows left</button>
          <button type="button" className={item} disabled={running} onClick={act(() => onRun("again"))}>Re-run all rows</button>
          <hr className="my-1 border-border" />
        </>
      )}
      <button type="button" className={`${item} text-destructive`} onClick={act(onDelete)}>Delete column</button>
    </div>
  );
}

function PanelHead({ title, back, close }: { title: string; back?: () => void; close: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-border px-3.5 py-3">
      {back && (
        <button type="button" aria-label="Back" onClick={back} className="cursor-pointer rounded-md p-1 text-muted-foreground hover:bg-muted">
          <ChevronLeft className="size-4" />
        </button>
      )}
      <strong className="flex-1 text-sm">{title}</strong>
      <button type="button" aria-label="Close" onClick={close} className="cursor-pointer rounded-md p-1 text-muted-foreground hover:bg-muted">
        <X className="size-4" />
      </button>
    </div>
  );
}

/** What a column can be: an enrichment from the list, or plain text. */
function AddPanel({ kind, close, pick, addText }: { kind: string; close: () => void; pick: (def: ColumnJob) => void; addText: (label: string) => void }) {
  const [query, setQuery] = useState("");
  const [text, setText] = useState("");
  const jobs = COLUMN_JOBS.filter((j) => (!j.on || j.on.includes(kind as never)) && `${j.label} ${j.note}`.toLowerCase().includes(query.toLowerCase()));
  const groups = [...new Set(jobs.map((j) => j.group))];
  return (
    <>
      <PanelHead title="Add a column" close={close} />
      <div className="px-3.5 pt-2.5">
        <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search enrichments" autoFocus />
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-3.5 pb-3.5">
        {groups.map((group) => (
          <div key={group}>
            <h4 className={h4}>{group}</h4>
            {jobs.filter((j) => j.group === group).map((j) => (
              <button key={j.id} type="button" onClick={() => pick(j)} className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg p-2 text-left hover:bg-muted">
                <span className="grid size-7 shrink-0 place-items-center rounded-[7px] bg-info/10 text-xs font-semibold text-info">{j.label[0]}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{j.label}</span>
                  <small className="block text-xs text-muted-foreground">{j.note}</small>
                </span>
              </button>
            ))}
          </div>
        ))}
        <h4 className={h4}>Your own</h4>
        <form
          className="flex gap-2 rounded-[10px] bg-muted p-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim()) addText(text.trim());
          }}
        >
          <Input value={text} onChange={(event) => setText(event.target.value)} placeholder="Text column, e.g. Notes" className="bg-card" />
          <Button type="submit" variant="outline" disabled={!text.trim()}>Add</Button>
        </form>
      </div>
    </>
  );
}

/** One enrichment's settings: which columns feed it, and which of its fields become columns. */
function ConfigPanel({ def, columns, kind, rows, back, close, add }: {
  def: ColumnJob; columns: Column[]; kind: string; rows: number;
  back: () => void; close: () => void; add: (added: Column[], runFirst: boolean) => Promise<void>;
}) {
  const settings = def.settings ?? [];
  // what a column feeds: the tool's inputs, minus the ones typed once for every row
  const inputs = [...new Set(def.identity.flat())].filter((k) => !settings.some((x) => x.key === k));
  const [mapping, setMapping] = useState<Record<string, string>>(() => ({
    ...autoMap(def.identity, columns, kind as never),
    ...Object.fromEntries(settings.filter((x) => x.value).map((x) => [x.key, x.value!])),
  }));
  const [keep, setKeep] = useState(def.keep);
  const [label, setLabel] = useState(def.judge ? "" : def.linked ? "People" : "");
  const [question, setQuestion] = useState("");
  const [labels, setLabels] = useState("");
  const ready = def.judge
    ? question.trim().length > 3 && label.trim()
    : (def.linked || keep.length > 0) && def.identity.some((alt) => alt.every((k) => mapping[k]?.trim()));

  function build(): Column[] {
    const group = uniqueColumnId(columns.map((c) => ({ id: c.job?.group ?? "", label: "" })), def.id);
    const job: Job = {
      group, tool: def.tool, identity: def.identity, ...(def.list ? { list: def.list } : {}),
      inputs: Object.fromEntries(Object.entries(mapping).filter(([, v]) => v.trim())),
    };
    if (def.judge) {
      const picked = labels.split(",").map((l) => l.trim()).filter(Boolean);
      const judge = { type: picked.length > 1 ? ("choice" as const) : ("noul" as const), instructions: question.trim(), labels: picked.length > 1 ? picked : [] };
      return [{ id: uniqueColumnId(columns, label), label: label.trim(), job: { ...job, inputs: {}, judge } }];
    }
    if (def.linked) return [{ id: uniqueColumnId(columns, label || "people"), label: label.trim() || "People", job: { ...job, linked: true } }];
    const made: Column[] = [];
    // a list answer's column is named after the enrichment ("Open job postings"), a field's after the field
    for (const field of keep) {
      const label = field === "*" ? def.label : def.list ? `${def.label} ${field}` : field;
      made.push({ id: uniqueColumnId([...columns, ...made], label), label, job: { ...job, field } });
    }
    return made;
  }

  return (
    <>
      <PanelHead title={def.label} back={back} close={close} />
      <div className="min-h-0 flex-1 overflow-auto px-3.5 pb-3.5">
        <p className="mt-3 text-muted-foreground">{def.note}.</p>
        {!def.judge && (
          <div className="mt-3">
            <TregProviders tool={def.tool} filled={Object.keys(mapping).filter((k) => mapping[k]?.trim())} note="treg asks them in turn, cheapest first; the first with an answer fills the row." />
          </div>
        )}
        {def.judge ? (
          <>
            <h4 className={h4}>Column name</h4>
            <Input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Good fit?" autoFocus />
            <h4 className={h4}>Question</h4>
            <textarea
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="Is this a B2B software company that sells to sales teams?"
              className="min-h-24 w-full resize-y rounded-lg border border-input bg-background px-2.5 py-2 outline-none focus-visible:border-ring"
            />
            <h4 className={h4}>Labels (optional)</h4>
            <Input value={labels} onChange={(event) => setLabels(event.target.value)} placeholder="Leave empty for Yes / No, or: Enterprise, Mid-market, SMB" />
            <p className="mt-2 text-xs text-muted-foreground">It judges from the row's other columns. It never writes text.</p>
          </>
        ) : (
          <>
            {settings.map((x) => (
              <label key={x.key} className="mt-3 flex flex-col gap-1">
                <span className="font-medium">{x.label}</span>
                <Input value={mapping[x.key] ?? ""} placeholder={x.placeholder} onChange={(event) => setMapping((m) => ({ ...m, [x.key]: event.target.value }))} />
              </label>
            ))}
            {settings.some((x) => (x.value ?? "").includes("{")) && (
              <p className="mt-1.5 text-xs text-muted-foreground">
                {"{column}"} is replaced by each row's value: {columns.filter((c) => !c.job).slice(0, 6).map((c) => `{${c.id}}`).join(" ")}
              </p>
            )}
            {inputs.length > 0 && <h4 className={h4}>Inputs</h4>}
            {inputs.map((input) => (
              <div key={input} className="mb-2 grid grid-cols-[120px_1fr] items-center gap-2.5">
                <span className="font-medium">{input.replace(/_/g, " ")}</span>
                <select
                  value={columns.some((c) => `{${c.id}}` === mapping[input]) ? mapping[input] : ""}
                  onChange={(event) => setMapping((m) => ({ ...m, [input]: event.target.value }))}
                  className="h-8 w-full rounded-lg border border-input bg-background px-2 outline-none focus-visible:border-ring"
                >
                  <option value="">{mapping[input] && !columns.some((c) => `{${c.id}}` === mapping[input]) ? mapping[input] : "not used"}</option>
                  {columns.map((c) => (
                    <option key={c.id} value={`{${c.id}}`}>{c.label}</option>
                  ))}
                </select>
              </div>
            ))}
            {inputs.length > 0 && (
              <p className="text-xs text-muted-foreground">
                A row needs {def.identity.map((alt) => alt.join(" + ").replace(/_/g, " ")).join(", or ")}.
              </p>
            )}
            {def.linked ? (
              <p className="mt-3 text-xs text-muted-foreground">The people found go to a new table, linked to this one.</p>
            ) : (
              <>
                <h4 className={h4}>Columns to add</h4>
                <div className="flex flex-wrap gap-1.5">
                  {def.fields.map((f) => {
                    const on = keep.includes(f);
                    return (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setKeep(on ? keep.filter((k) => k !== f) : [...keep, f])}
                        className={`cursor-pointer rounded-full border px-2.5 py-1 select-none ${on ? "border-info bg-info/10 text-info" : "border-border hover:bg-muted"}`}
                      >
                        {f === "*" ? "the list" : f}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </>
        )}
      </div>
      <div className="flex shrink-0 flex-col gap-1.5 border-t border-border px-3.5 py-3">
        <p className="text-xs text-muted-foreground">
          Each row is one call through treg, capped at $0.25. A row asked twice replays for free.
        </p>
        <Button disabled={!ready} onClick={() => void add(build(), true)}>
          <Play /> Add and run the first {Math.min(10, rows)} rows
        </Button>
        <Button variant="outline" disabled={!ready} onClick={() => void add(build(), false)}>
          Add without running
        </Button>
      </div>
    </>
  );
}

/** One cell in full: its value to read or edit, and for a job cell how the call went. */
function CellPanel({ row, column, child, running, close, rerun, save }: {
  row: Row; column: Column; child?: string; running: boolean; close: () => void; rerun: () => void; save: (value: Cell) => void;
}) {
  const value = row.cells[column.id];
  const run = column.job ? row.runs[column.job.group] : undefined;
  const [draft, setDraft] = useState(String(value ?? ""));
  const link = linkOf(value);
  const facts: [string, ReactNode][] = run
    ? [
        ["state", run.state],
        ["provider", run.served_by ? <span key="p" className="inline-flex items-center gap-1.5"><ProviderLogo slug={run.served_by.split(".")[0]!} size={16} />{run.served_by}</span> : "–"],
        ["cost", usd(run.cost_micro)],
        ...(run.confidence != null ? [["confidence", `${Math.round(run.confidence * 100)}%`] as [string, ReactNode]] : []),
        ["asked with", Object.entries(run.inputs).map(([k, v]) => `${k}: ${String(v)}`).join("\n") || "–"],
        ["at", run.at.slice(0, 16).replace("T", " ")],
      ]
    : [];
  return (
    <>
      <PanelHead title={column.label} close={close} />
      <div className="min-h-0 flex-1 overflow-auto px-3.5 pb-3.5">
        {column.job ? (
          <>
            {link ? (
              <a href={link} target="_blank" rel="noreferrer" className={`${full} text-info underline`}>{String(value)}</a>
            ) : (
              <code className={full}>{value == null || value === "" ? (run ? "no result" : "not run yet") : String(value)}</code>
            )}
            {run?.error && <p className="mt-2 rounded-lg bg-destructive/10 px-3 py-2 text-destructive">{run.error}</p>}
            <div className="mt-2 flex items-center gap-2">
              <Button size="sm" variant="outline" disabled={running} onClick={rerun}>
                <Play /> {running ? "Running" : run ? "Run again" : "Run this row"}
              </Button>
              {column.job.linked && child && (
                <Link to="/t/$id" params={{ id: child }} className="text-sm font-medium text-primary hover:underline">
                  Open the people table →
                </Link>
              )}
            </div>
            {facts.length > 0 && (
              <dl className="mt-3 grid grid-cols-[90px_1fr] gap-x-3 gap-y-2 text-xs">
                {facts.map(([term, text]) => (
                  <div key={term} className="contents">
                    <dt className="text-muted-foreground capitalize">{term}</dt>
                    <dd className="font-mono break-words whitespace-pre-wrap">{text}</dd>
                  </div>
                ))}
              </dl>
            )}
          </>
        ) : (
          <>
            {link && (
              <a href={link} target="_blank" rel="noreferrer" className={`${full} text-info underline`}>{String(value)}</a>
            )}
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              aria-label={column.label}
              className="mt-2 min-h-32 w-full resize-y rounded-lg border border-input bg-background px-2.5 py-2 font-mono text-[12.5px] outline-none focus-visible:border-ring"
            />
            <Button size="sm" className="mt-2" disabled={draft === String(value ?? "")} onClick={() => save(draft.trim() ? draft : null)}>
              Save
            </Button>
          </>
        )}
      </div>
    </>
  );
}

function Pill({ tone, children }: { tone: "live" | "error" | "link" | "yes" | "muted"; children: ReactNode }) {
  const tones = {
    live: "bg-info/10 text-info", error: "bg-destructive/10 text-destructive", link: "bg-primary/10 font-medium text-primary",
    yes: "bg-success/10 text-success", muted: "bg-muted text-muted-foreground",
  };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-px text-[11px] ${tones[tone]}`}>
      {tone === "live" && <span className="size-2 animate-spin rounded-full border-[1.5px] border-current border-r-transparent" />}
      {children}
    </span>
  );
}

function download(name: string, csv: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

const th = "sticky top-0 z-10 border-r border-b border-border bg-muted px-2.5 h-[34px] text-left font-medium whitespace-nowrap";
const cellBase = "border-r border-b border-border px-2.5 h-[34px] truncate";
const td = `${cellBase} max-w-[260px] min-w-[120px]`;
// the row number: as narrow as its digits
const num = `${cellBase} w-11 min-w-11 text-right text-muted-foreground tabular-nums`;
const h4 = "mt-[18px] mb-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase";
const full = "mt-3 block max-h-[50vh] overflow-auto rounded-lg bg-muted px-3 py-2.5 font-mono text-[12.5px] break-words whitespace-pre-wrap";
