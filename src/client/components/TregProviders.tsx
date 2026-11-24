import { useEffect, useState } from "react";
import { getProviders } from "@/serverFunctions/tables";

// One read per tool for the whole page, however many places show it.
const asked = new Map<string, Promise<string[]>>();
function providersOf(tool: string): Promise<string[]> {
  let p = asked.get(tool);
  if (!p) {
    p = getProviders({ data: { tools: [tool] } }).then((all) => all[tool] ?? []).catch(() => []);
    asked.set(tool, p);
  }
  return p;
}

export function useProviders(tool: string | undefined) {
  const [providers, setProviders] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    setProviders([]);
    if (tool) void providersOf(tool).then((found) => live && setProviders(found));
    return () => {
      live = false;
    };
  }, [tool]);
  return providers;
}

/** A provider's logo on a white tile, so it reads in dark mode too. A logo we don't have hides itself. */
export function ProviderLogo({ slug, size = 22 }: { slug: string; size?: number }) {
  return (
    <img
      src={`/logos/${slug}.svg`}
      alt={slug}
      title={slug}
      width={size}
      height={size}
      onError={(event) => (event.currentTarget.style.display = "none")}
      className="shrink-0 rounded-md bg-white object-contain p-0.5 ring-1 ring-border"
      style={{ width: size, height: size }}
    />
  );
}

const TregMark = ({ size }: { size: number }) => (
  <img src="/logos/treg.svg" alt="treg" width={size} height={size} className="shrink-0 rounded-[5px]" style={{ width: size, height: size }} />
);

/**
 * The providers behind a routed tool, held inside treg: one key and one call reach all of them.
 * `compact` is a single line for a card; otherwise a box with every logo and how treg picks.
 */
export function TregProviders({ tool, compact, note }: { tool: string; compact?: boolean; note?: string }) {
  const providers = useProviders(tool);
  if (!providers.length) return null;
  if (compact) {
    const shown = providers.slice(0, 5);
    return (
      <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-foreground/[0.04] py-1 pr-2.5 pl-1 ring-1 ring-border">
        <TregMark size={18} />
        <span className="flex items-center">
          {shown.map((slug) => (
            <span key={slug} className="-mr-1.5 last:mr-0">
              <ProviderLogo slug={slug} size={18} />
            </span>
          ))}
        </span>
        {providers.length > shown.length && <span className="pl-1 text-[11px] text-muted-foreground tabular-nums">+{providers.length - shown.length}</span>}
      </span>
    );
  }
  return (
    <div className="rounded-xl bg-foreground/[0.04] p-2 ring-1 ring-border">
      <div className="flex items-center gap-1.5 px-0.5 text-xs">
        <TregMark size={16} />
        <strong className="font-semibold">treg</strong>
        <span className="text-muted-foreground">· one call, {providers.length} providers</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5 rounded-lg bg-card p-2 ring-1 ring-border">
        {providers.map((slug) => (
          <ProviderLogo key={slug} slug={slug} />
        ))}
      </div>
      <p className="mt-1.5 px-0.5 text-[11px] leading-snug text-muted-foreground">
        {note ?? "treg asks them in turn, cheapest first; the first with an answer fills the row."}
      </p>
    </div>
  );
}
