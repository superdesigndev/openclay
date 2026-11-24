import { useEffect, useState } from "react";
import { getProviders } from "@/serverFunctions/tables";

interface Provider { slug: string; accepts: string[][] }

// One read per tool for the whole page, however many places show it.
const asked = new Map<string, Promise<Provider[]>>();
function providersOf(tool: string): Promise<Provider[]> {
  let p = asked.get(tool);
  if (!p) {
    p = getProviders({ data: { tools: [tool] } }).then((all) => all[tool] ?? []).catch(() => []);
    asked.set(tool, p);
  }
  return p;
}

function useProviders(tool: string) {
  const [providers, setProviders] = useState<Provider[]>([]);
  useEffect(() => {
    let live = true;
    setProviders([]);
    void providersOf(tool).then((found) => live && setProviders(found));
    return () => {
      live = false;
    };
  }, [tool]);
  return providers;
}

/** A provider's logo on a white tile, so it reads in dark mode too. A logo we don't have hides itself. */
export function ProviderLogo({ slug, size = 22, off }: { slug: string; size?: number; off?: boolean }) {
  return (
    <img
      src={`/logos/${slug}.svg`}
      alt={slug}
      title={off ? `${slug}: can't answer from these filters` : slug}
      width={size}
      height={size}
      onError={(event) => (event.currentTarget.style.display = "none")}
      className={`shrink-0 rounded-md bg-white object-contain p-0.5 ring-1 ring-border transition-[opacity,filter] ${off ? "opacity-25 grayscale" : ""}`}
      style={{ width: size, height: size }}
    />
  );
}

const TregMark = ({ size }: { size: number }) => (
  <img src="/logos/treg.svg" alt="treg" width={size} height={size} className="shrink-0" style={{ width: size, height: size }} />
);

const LINE = 8; // logos on the one line before "+N"

/**
 * The providers behind a routed tool, held inside treg: one key and one call reach all of them.
 * `filled`: the inputs the search or column will send; the providers that can answer from them
 * stay lit, the rest dim. `compact` is a pill for a card; otherwise one line of logos that opens
 * to all of them.
 */
export function TregProviders({ tool, compact, filled = [], note }: { tool: string; compact?: boolean; filled?: string[]; note?: string }) {
  const providers = useProviders(tool);
  const [open, setOpen] = useState(false);
  if (!providers.length) return null;
  if (compact) {
    const shown = providers.slice(0, 5);
    return (
      <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-foreground/[0.04] py-1 pr-2.5 pl-1 ring-1 ring-border">
        <TregMark size={18} />
        <span className="flex items-center">
          {shown.map((p) => (
            <span key={p.slug} className="-mr-1.5 last:mr-0">
              <ProviderLogo slug={p.slug} size={18} />
            </span>
          ))}
        </span>
        {providers.length > shown.length && <span className="pl-1 text-[11px] text-muted-foreground tabular-nums">+{providers.length - shown.length}</span>}
      </span>
    );
  }
  // a provider fits when the filled inputs cover one of the input sets it answers from
  const fits = (p: Provider) => !filled.length || p.accepts.some((alt) => alt.every((k) => filled.includes(k)));
  const ordered = [...providers.filter(fits), ...providers.filter((p) => !fits(p))];
  const lit = providers.filter(fits).length;
  const shown = open ? ordered : ordered.slice(0, LINE);
  return (
    <div className="rounded-xl bg-foreground/[0.04] p-2 ring-1 ring-border">
      <div className="flex items-center gap-1.5 px-0.5 text-xs">
        <TregMark size={16} />
        <strong className="font-semibold">treg</strong>
        <span className="text-muted-foreground">
          · {filled.length && lit < providers.length ? `${lit} of ${providers.length} providers fit these filters` : `one call, ${providers.length} providers`}
        </span>
      </div>
      <div className={`mt-2 flex items-center gap-1.5 rounded-lg bg-card p-2 ring-1 ring-border ${open ? "flex-wrap" : "overflow-hidden"}`}>
        {shown.map((p) => (
          <ProviderLogo key={p.slug} slug={p.slug} off={!fits(p)} />
        ))}
        {providers.length > LINE && (
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-label={open ? "Show fewer providers" : "Show all providers"}
            className="ml-auto shrink-0 cursor-pointer rounded-md px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums ring-1 ring-border hover:bg-muted hover:text-foreground"
          >
            {open ? "Show less" : `+${providers.length - LINE}`}
          </button>
        )}
      </div>
      {note && open && <p className="mt-1.5 px-0.5 text-[11px] leading-snug text-muted-foreground">{note}</p>}
    </div>
  );
}
