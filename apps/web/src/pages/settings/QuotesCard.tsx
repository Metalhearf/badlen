import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { ageDays } from '../../lib/date';
import { decimalInput } from '../../lib/decimal';
import { activeLocale, formatNumber } from '../../lib/format';
import { formatDate } from '../../lib/preferences';
import { useDialogFocus } from '../../lib/useDialogFocus';
import { staleAfterDays } from '../../components/PriceFreshness';
import { Button, Card, DateField, DialogShell, Switch, TextField } from '../../components/ui';

/** What `GET /admin/quotes` answers: one held security, every reader's copy at once. */
interface QuoteLine {
  key: string;
  name: string;
  kind: string;
  isin: string | null;
  symbol: string | null;
  sources: string[];
  forced: boolean;
  priceDate: string | null;
  price: number | null;
  failure: { reason: string; at: string } | null;
  holders: number;
}

/** Late by the same rule as the age mark beside a price on the wealth screen. */
const isLate = (l: QuoteLine) => !l.priceDate || ageDays(l.priceDate) >= staleAfterDays(l.kind);

/** A symbol only a listed security named by its ISIN takes, as the API decides. */
const takesSymbol = (l: QuoteLine) => !!l.isin && ['etf', 'stock', 'fund'].includes(l.kind);

/**
 * "Prices and sources": every security a reader holds, where its price comes from, how old
 * the last one is and why the last fetch failed. Sorted oldest first by the API, so a line
 * stuck three weeks ago is at the top before the filter is even touched.
 */
export function QuotesCard() {
  const { t } = useTranslation('settings');
  const qc = useQueryClient();
  const [lateOnly, setLateOnly] = useState(false);
  const [fixing, setFixing] = useState<QuoteLine | null>(null);
  const [symbol, setSymbol] = useState('');
  const [date, setDate] = useState('');
  const [price, setPrice] = useState('');
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const panel = useDialogFocus<HTMLDivElement>(() => setFixing(null));

  const { data: lines } = useQuery({
    queryKey: qk.adminQuotes(),
    queryFn: () => api.get<QuoteLine[]>('/admin/quotes'),
  });
  const done = () => {
    setFixing(null);
    setError(null);
    void qc.invalidateQueries({ queryKey: qk.adminQuotes() });
  };
  const failed = (e: unknown) =>
    setError(e instanceof ApiError ? e.message : t('common:actionError'));

  const refresh = useMutation({
    mutationFn: (key: string) => api.post('/admin/quotes/refresh', { key }),
    onSuccess: done,
    onError: (e) => {
      failed(e);
      void qc.invalidateQueries({ queryKey: qk.adminQuotes() });
    },
  });
  const force = useMutation({
    mutationFn: (l: QuoteLine) =>
      api.put('/admin/quotes/symbol', { key: l.key, symbol: symbol.trim() || null }),
    onSuccess: done,
    onError: failed,
  });
  const typePrice = useMutation({
    mutationFn: (l: QuoteLine) =>
      api.post('/admin/quotes/price', {
        key: l.key,
        date,
        price: decimalInput(price, activeLocale()),
      }),
    onSuccess: done,
    onError: failed,
  });

  const open = (l: QuoteLine) => {
    setError(null);
    setSymbol(l.symbol ?? '');
    setDate('');
    setPrice('');
    setFixing(l);
  };
  const late = (lines ?? []).filter(isLate);
  const shown = lateOnly ? late : (lines ?? []);

  return (
    <Card className="animate-rise overflow-hidden !p-0">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line px-5 py-4">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="font-display text-lg tracking-tight">{t('admin.quotes.title')}</h2>
          <p className="mt-1 text-sm text-ink-soft">{t('admin.quotes.description')}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2 text-sm">
          <Switch checked={lateOnly} onChange={setLateOnly} labelledBy="admin-quotes-late" />
          <span id="admin-quotes-late">{t('admin.quotes.lateOnly', { n: late.length })}</span>
        </div>
      </div>
      {error && !fixing && (
        <p role="alert" className="px-5 pt-3 text-sm text-negative">
          {error}
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-sm">
          <thead>
            <tr className="whitespace-nowrap border-b border-line text-left text-xs uppercase tracking-wider text-ink-faint">
              <th className="px-5 py-2.5 font-medium">{t('admin.quotes.colSecurity')}</th>
              <th className="px-2.5 py-2.5 font-medium">{t('admin.quotes.colSource')}</th>
              <th className="px-2.5 py-2.5 font-medium">{t('admin.quotes.colLast')}</th>
              <th className="px-2.5 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {shown.map((l) => {
              const lateLine = isLate(l);
              return (
                <tr key={l.key} className="border-b border-line last:border-0">
                  <td className="px-5 py-3">
                    <div className="font-medium">{l.name}</div>
                    <div className="text-xs text-ink-faint">
                      {[
                        t(`positions.kind.${l.kind}`, { ns: 'wealth', defaultValue: l.kind }),
                        l.isin,
                        t('admin.quotes.holders', { count: l.holders }),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </td>
                  <td className="px-2.5 py-3">
                    <div className="text-ink-soft">
                      {l.sources.length ? l.sources.join(' · ') : t('admin.quotes.manual')}
                    </div>
                    {l.symbol && (
                      <div className="text-xs text-ink-faint">
                        <span className="font-mono">{l.symbol}</span>
                        {l.forced && ` · ${t('admin.quotes.forced')}`}
                      </div>
                    )}
                  </td>
                  <td className="px-2.5 py-3">
                    {/* Words and not colour alone: the state reads the same in greyscale. */}
                    <span
                      className={clsx(
                        'block text-xs font-medium',
                        lateLine ? 'text-negative' : 'text-positive',
                      )}
                    >
                      {lateLine ? t('admin.quotes.late') : t('admin.quotes.current')}
                    </span>
                    <span className="whitespace-nowrap tnum text-ink-soft">
                      {l.priceDate
                        ? `${formatDate(l.priceDate)} · ${formatNumber(l.price ?? 0, { maxDecimals: 4 })}`
                        : t('admin.quotes.noPrice')}
                    </span>
                    {l.failure && (
                      <span className="block text-xs text-ink-faint">
                        {t('admin.quotes.failure', {
                          reason: t(`admin.quotes.reason.${l.failure.reason}`, {
                            defaultValue: l.failure.reason,
                          }),
                          date: formatDate(l.failure.at),
                        })}
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-3 text-right">
                    {l.sources.length > 0 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        busy={refresh.isPending && refresh.variables === l.key}
                        disabled={refresh.isPending && refresh.variables !== l.key}
                        onClick={() => {
                          setError(null);
                          refresh.mutate(l.key);
                        }}
                        aria-label={t('admin.quotes.refreshOf', { name: l.name })}
                      >
                        {t('admin.quotes.refresh')}
                      </Button>
                    )}
                    {(takesSymbol(l) || l.sources.length === 0) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => open(l)}
                        aria-label={t('admin.quotes.fixOf', { name: l.name })}
                      >
                        {t('admin.quotes.fix')}
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {lines && shown.length === 0 && (
          <p className="px-5 py-4 text-sm text-ink-soft">
            {lateOnly ? t('admin.quotes.noneLate') : t('admin.quotes.none')}
          </p>
        )}
      </div>

      {fixing && (
        <DialogShell onClose={() => setFixing(null)}>
          <div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id={titleId} className="font-display text-lg tracking-tight">
              {fixing.name}
            </h2>
            {error && (
              <p role="alert" className="mt-3 text-sm text-negative">
                {error}
              </p>
            )}
            {takesSymbol(fixing) && (
              <form
                className="mt-4 flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!force.isPending) force.mutate(fixing);
                }}
              >
                <TextField
                  id="quote-symbol"
                  label={t('admin.quotes.symbol')}
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value)}
                  info={t('admin.quotes.symbolHelp')}
                  spellCheck={false}
                  autoComplete="off"
                />
                <p className="text-xs text-ink-soft">{t('admin.quotes.symbolNote')}</p>
                <div>
                  <Button type="submit" busy={force.isPending}>
                    {t('admin.quotes.saveSymbol')}
                  </Button>
                </div>
              </form>
            )}
            {fixing.sources.length === 0 && (
              <form
                className="mt-5 flex flex-col gap-3 border-t border-line pt-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!typePrice.isPending) typePrice.mutate(fixing);
                }}
              >
                <p className="text-sm text-ink-soft">{t('admin.quotes.manualNote')}</p>
                <DateField
                  id="quote-date"
                  label={t('admin.quotes.date')}
                  value={date}
                  onChange={setDate}
                  required
                />
                <TextField
                  id="quote-price"
                  label={t('admin.quotes.price')}
                  inputMode="decimal"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  required
                />
                <div>
                  <Button type="submit" busy={typePrice.isPending}>
                    {t('admin.quotes.savePrice')}
                  </Button>
                </div>
              </form>
            )}
            <div className="mt-5 flex justify-end">
              <Button variant="outline" onClick={() => setFixing(null)}>
                {t('admin.cancel')}
              </Button>
            </div>
          </div>
        </DialogShell>
      )}
    </Card>
  );
}
