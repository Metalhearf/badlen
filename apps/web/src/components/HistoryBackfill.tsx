import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../lib/api';
import { invalidateWealth } from '../lib/invalidate';
import { formatDate } from '../lib/preferences';
import type { SeriesGap } from '../lib/provenance';
import { DemoLock } from './DemoLock';
import { Button } from './ui';
import { IconRefresh } from './icons';

/**
 * The four ways a source fails, as `integrations/http.ts` names them. The codes travel
 * to the browser because the API has one word for each, and a sentence reading "Yahoo
 * Finance did not answer: status" is the source's silence reported in the vocabulary of
 * the thing that noticed it. A fifth code added there falls back to that sentence rather
 * than to nothing.
 */
const OUTAGE_REASON: Record<string, string> = {
  timeout: 'freshness.backfillOutageTimeout',
  network: 'freshness.backfillOutageUnreachable',
  status: 'freshness.backfillOutageRefused',
  malformed: 'freshness.backfillOutageGarbled',
};

/** What `POST /snapshots/backfill` answers with. */
interface BackfillReport {
  points: number;
  unavailable: Array<{ source: string; reason: string }>;
  unpriced: Array<{ asset: string; points: number; from: string; to: string }>;
}

/**
 * The way out of a marked curve, beside the sentence that counts the marks.
 *
 * The nightly run already reaches back before it takes the day's point, so a reader whose
 * curve is still marked has by definition had that run fail them, every night, and until
 * now there was nothing on any screen that even named the mechanism. The mark is honest
 * and stays honest: nothing here removes one, the backfill rewrites the rebuilt points
 * from whatever price history it just fetched, and a point it can now price loses its
 * mark by earning it.
 *
 * Which is why what the run could *not* do is shown in full. A source that was down says
 * so, and so does a security whose stored history simply does not reach the days that are
 * marked, the common case and the silent one, because a source answering promptly with a
 * year of history where eight are needed produces a report of no outages at all. A reader
 * clicking a second time deserves better than the same empty answer.
 *
 * Silent until there is something to say: no marks on the curve and no run of its own to
 * report means nothing renders.
 */
export function HistoryBackfill({ gap }: { gap: SeriesGap | null }) {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();
  const [report, setReport] = useState<BackfillReport | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const backfill = useMutation({
    mutationFn: () => api.post<BackfillReport>('/snapshots/backfill'),
    onSuccess: (r) => {
      setFailed(null);
      setReport(r);
      // The history it just rewrote is the curve on this page and every figure taken
      // over it, so the marks that did clear have to clear on screen in the same gesture.
      invalidateWealth(qc);
    },
    onError: (e) => {
      setReport(null);
      setFailed(e instanceof ApiError ? e.message : t('freshness.backfillFailed'));
    },
  });

  if (!gap && !report && !failed) return null;

  return (
    <div className="mt-2">
      {gap && (
        <DemoLock>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => backfill.mutate()}
            disabled={backfill.isPending}
          >
            <IconRefresh
              width={13}
              height={13}
              className={backfill.isPending ? 'animate-spin' : ''}
            />
            {backfill.isPending ? t('freshness.backfilling') : t('freshness.backfill')}
          </Button>
        </DemoLock>
      )}
      {failed && (
        <p role="status" className="mt-2 text-xs text-negative">
          {failed}
        </p>
      )}
      {report && (
        <div role="status" className="mt-2 text-xs text-ink-soft">
          <p>{t('freshness.backfillDone', { count: report.points })}</p>
          {/* Both lists, always, and never a summary of them: "some sources did not
              answer" is the shape of message that taught the reader to stop reading. */}
          <ul className="mt-1 space-y-1">
            {report.unavailable.map((u) => {
              const key = OUTAGE_REASON[u.reason];
              return (
                <li key={u.source}>
                  {key
                    ? t(key, { source: u.source })
                    : t('freshness.backfillOutageOther', { source: u.source, reason: u.reason })}
                </li>
              );
            })}
            {report.unpriced.map((u) => (
              <li key={u.asset}>
                {t('freshness.backfillUnpriced', {
                  asset: u.asset,
                  count: u.points,
                  from: formatDate(u.from),
                  to: formatDate(u.to),
                })}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
