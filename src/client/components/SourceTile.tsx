import { Building2, Copy, Newspaper, Users } from "lucide-react";

const ICONS = { building: Building2, users: Users, copy: Copy, news: Newspaper };

/** A way to start a table, as an icon on its tint. */
export function SourceTile({ icon, tint }: { icon: string; tint: string }) {
  const Icon = ICONS[icon as keyof typeof ICONS] ?? Building2;
  return (
    <span
      className="grid size-[38px] shrink-0 place-items-center rounded-[10px]"
      style={{ color: tint, background: `color-mix(in srgb, ${tint} 11%, transparent)` }}
    >
      <Icon className="size-[19px]" />
    </span>
  );
}
