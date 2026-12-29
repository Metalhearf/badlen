import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { SharedGate, SharedView } from '@badlen/shared';
import { api, ApiError } from '../lib/api';
import { spellDate } from '../lib/date';
import { formatEur, formatPct, formatPercent } from '../lib/format';
import { assetClassLabel } from '../lib/assetClasses';
import { Button, Spinner, TextField } from '../components/ui';

/** The page a share link opens: no sign-in, outside the app shell, and never indexed. */
function useNoIndex() {
  useEffect(() => {
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex';
    // So the page's own address, token included, never leaves in a Referer header.
    const referrer = document.createElement('meta');
    referrer.name = 'referrer';
    referrer.content = 'no-referrer';
    document.head.append(robots, referrer);
    return () => {
      robots.remove();
      referrer.remove();
    };
  }, []);
}

/** The token rides after the # of the address: it never reaches a server log or a link preview. */
const tokenOfAddress = () => decodeURIComponent(window.location.hash.slice(1));

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto min-h-screen w-full max-w-2xl px-6 py-12">
      <div className="mb-8 flex items-center gap-2">
        <img src="/brand-mark.svg" alt="" className="h-7 w-7 shrink-0" />
        <span className="font-display text-2xl font-semibold tracking-tight">Badlen</span>
      </div>
      {children}
    </main>
  );
}

function Bars({ rows }: { rows: { label: string; pct: number; amount?: string }[] }) {
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">{r.label}</span>
            <span className="shrink-0 tabular-nums text-ink-soft">
              {formatPercent(r.pct)}
              {r.amount !== undefined && ` · ${formatEur(r.amount)}`}
            </span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-surface-2" aria-hidden="true">
            <div
              className="h-2 rounded-full bg-brand"
              style={{ width: `${Math.min(100, Math.max(0, r.pct))}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Curve({ curve, label }: { curve: { date: string; index: number }[]; label: string }) {
  if (curve.length < 2) return null;
  const values = curve.map((p) => p.index);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const points = curve
    .map((p, i) => `${(i / (curve.length - 1)) * 300},${76 - ((p.index - lo) / span) * 72}`)
    .join(' ');
  return (
    <svg viewBox="0 0 300 80" role="img" aria-label={label} className="h-28 w-full">
      <polyline
        points={points}
        fill="none"
        stroke="var(--color-brand)"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function Charts({ view }: { view: SharedView }) {
  const { t } = useTranslation('settings');
  const { netWorth, allocation, spending } = view;
  return (
    <div className="flex flex-col gap-6">
      {netWorth && (
        <section className="rounded-[var(--radius)] border border-line p-5">
          <h2 className="font-display text-lg tracking-tight">{t('sharedPage.netWorth')}</h2>
          {netWorth.net !== undefined && (
            <p className="mt-2 font-display text-3xl tabular-nums">{formatEur(netWorth.net)}</p>
          )}
          {netWorth.changePct !== null && (
            <p className="mt-1 text-sm text-ink-soft">
              {t('sharedPage.change', {
                value:
                  formatPct(netWorth.changePct) +
                  (netWorth.change !== undefined ? ` · ${formatEur(netWorth.change)}` : ''),
              })}
            </p>
          )}
          <Curve
            curve={netWorth.curve}
            label={t('sharedPage.curveLabel', {
              from: netWorth.curve[0]?.index,
              to: netWorth.curve.at(-1)?.index,
            })}
          />
          <p className="text-xs text-ink-faint">{t('sharedPage.curveNote')}</p>
        </section>
      )}
      {allocation && (
        <section className="rounded-[var(--radius)] border border-line p-5">
          <h2 className="mb-3 font-display text-lg tracking-tight">{t('sharedPage.allocation')}</h2>
          <Bars
            rows={allocation.slices.map((s) => ({
              label: assetClassLabel(s.assetClass),
              pct: s.pct,
              amount: s.valueEur,
            }))}
          />
        </section>
      )}
      {spending && (
        <section className="rounded-[var(--radius)] border border-line p-5">
          <h2 className="mb-3 font-display text-lg tracking-tight">{t('sharedPage.spending')}</h2>
          <Bars
            rows={spending.categories.map((c) => ({
              label: c.category,
              pct: c.pct,
              amount: c.amount,
            }))}
          />
          {spending.total !== undefined && (
            <p className="mt-3 text-sm text-ink-soft">
              {t('sharedPage.totalLine', { value: formatEur(spending.total) })}
            </p>
          )}
        </section>
      )}
    </div>
  );
}

export function SharedPage() {
  const { t } = useTranslation('settings');
  useNoIndex();
  const token = tokenOfAddress();
  const [gate, setGate] = useState<SharedGate | null>(null);
  const [view, setView] = useState<SharedView | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);

  async function load(typed?: string) {
    setBusy(true);
    setError(null);
    try {
      const answer = await api.post<SharedView | SharedGate>('/share-links/view', {
        token,
        ...(typed && { code: typed }),
      });
      if ('needsCode' in answer) setGate(answer);
      else setView(answer);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setError(t('sharedPage.wrongCode'));
      else if (e instanceof ApiError && e.status === 429) setError(e.message);
      else setGone(true);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one opening per address
  }, [token]);

  if (gone || (!busy && !gate && !view && !error)) {
    return (
      <Frame>
        <p role="alert" className="text-sm text-ink-soft">
          {t('sharedPage.gone')}
        </p>
      </Frame>
    );
  }
  const holder = view?.holder ?? gate?.holder;
  const until = view?.until ?? gate?.until;
  return (
    <Frame>
      {busy && !holder ? (
        <Spinner />
      ) : (
        <>
          <h1 className="font-display text-2xl tracking-tight">
            {t('sharedPage.title', { holder })}
          </h1>
          <p className="mt-1 text-sm text-ink-soft">
            {t('sharedPage.until', { holder, date: spellDate(until ?? '') })}
          </p>
          {view?.mode === 'proportions' && (
            <p className="mt-1 text-xs text-ink-faint">{t('sharedPage.proportions')}</p>
          )}
          {view ? (
            <div className="mt-6">
              <Charts view={view} />
            </div>
          ) : (
            <form
              className="mt-6 flex max-w-xs flex-col gap-4"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void load(code.trim());
              }}
            >
              <TextField
                id="share-code"
                label={t('sharedPage.code')}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
                className="font-mono"
              />
              {error && (
                <p role="alert" className="text-sm text-negative">
                  {error}
                </p>
              )}
              <Button type="submit" busy={busy} disabled={!code.trim()}>
                {t('sharedPage.open')}
              </Button>
            </form>
          )}
        </>
      )}
    </Frame>
  );
}
