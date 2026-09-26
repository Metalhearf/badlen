/**
 * Small hollow donut for a share, with the percentage in the centre. Pure CSS
 * (conic-gradient), no chart lib. `pct` null (a debt) shows a plain dot.
 *
 * `size` and `bare` are what let a table cell borrow it: at 16px there is no room for a
 * figure inside the hole and none is wanted, the share being written in full beside the
 * ring there. It stays the same mark either way, which is the point of it being one
 * component: the share of a category and the share of one asset are one quantity a level
 * apart.
 */
export function CategoryRing({
  pct,
  color,
  size = 36,
  bare = false,
}: {
  pct: number | null;
  color: string;
  size?: number;
  bare?: boolean;
}) {
  if (pct === null) {
    return <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: color }} />;
  }
  // The hole, as a share of the ring rather than a fixed inset: a 4px wall reads as a
  // ring at 36px and as a filled disc at 16px.
  const hole = Math.round(size * (bare ? 0.5 : 0.72));
  return (
    <span
      className="grid shrink-0 place-items-center rounded-full"
      style={{
        width: size,
        height: size,
        background: `conic-gradient(${color} ${pct}%, var(--surface-2) ${pct}%)`,
      }}
    >
      <span
        className="grid place-items-center rounded-full bg-surface text-[10px] font-semibold tabular-nums text-ink"
        style={{ width: hole, height: hole }}
      >
        {!bare && Math.round(pct)}
      </span>
    </span>
  );
}
