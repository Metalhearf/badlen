// Date helpers for text date inputs shown in EU/FR order (DD/MM/YYYY), stored as
// ISO (YYYY-MM-DD). Native <input type="date"> follows the browser locale (often
// MM/DD), which we want to avoid.

export const isoToFr = (iso?: string | null): string => {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return d && m && y ? `${d}/${m}/${y}` : '';
};

export const frToIso = (fr: string): string | undefined => {
  const m = fr.trim().match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (!m) return undefined;
  const iso = `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? undefined : iso;
};
