import { useTranslation } from 'react-i18next';
import { ymd, type TimelineItem } from '@badlen/shared';
import { Card, CardSkeleton, SectionTitle } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { TIMELINE_CATEGORY_ICON } from '../components/icons';
import { Frise } from '../components/timeline/Frise';
import { Chronology } from '../components/timeline/Chronology';
import {
  delayText,
  formatPrecise,
  itemLabel,
  monthsFromNow,
  typeLabel,
  useTimeline,
  whenText,
} from '../lib/timeline';

/** The dates that shaped the reader's wealth and the ones ahead: tiles, frise, chronology. */
export function Parcours() {
  const { t } = useTranslation('timeline');
  const { data, error, refetch } = useTimeline();
  const today = ymd(new Date());

  if (error) return <LoadError onRetry={() => void refetch()} />;
  const items = data?.items.filter((i) => !i.hidden) ?? [];

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="font-display text-2xl tracking-tight">{t('title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('subtitle')}</p>
      </header>

      {!data ? (
        <CardSkeleton lines={6} />
      ) : items.length === 0 ? (
        <Card>
          <h2 className="font-display text-lg tracking-tight">{t('empty.title')}</h2>
          <p className="mt-1 text-sm text-ink-soft">{t('empty.help')}</p>
        </Card>
      ) : (
        <>
          <Upcoming items={items} today={today} />
          <div className="max-sm:order-last">
            <Frise items={items} birthDate={data.birthDate} today={today} />
          </div>
          <Chronology items={items} today={today} />
        </>
      )}
    </div>
  );
}

/** The next goal, tax threshold, loan end and retirement, each with how far away it is. */
function Upcoming({ items, today }: { items: TimelineItem[]; today: string }) {
  const { t } = useTranslation('timeline');
  const next = (pick: (i: TimelineItem) => string | null) => {
    const ahead = items.flatMap((item) => {
      const date = pick(item);
      return date !== null && date > today ? [{ item, date }] : [];
    });
    return ahead.sort((a, b) => a.date.localeCompare(b.date))[0];
  };
  const tiles = [
    { kind: 'goal', icon: 'goal', hit: next((i) => (i.category === 'goal' ? i.date : null)) },
    { kind: 'tax', icon: 'tax', hit: next((i) => (i.category === 'tax' ? i.date : null)) },
    { kind: 'credit', icon: 'credit', hit: next((i) => (i.type === 'credit.loan' ? i.end : null)) },
    {
      kind: 'retirement',
      icon: 'work',
      hit: next((i) => (i.type === 'work.retirement' ? i.date : null)),
    },
  ].filter((tile) => tile.hit);
  const aheadCount = items.filter((i) => i.date > today).length;

  return (
    <Card>
      <SectionTitle
        title={t('upcoming.title')}
        aside={t('upcoming.count', { count: aheadCount })}
      />
      {tiles.length === 0 ? (
        <p className="mt-2 text-sm text-ink-soft">{t('upcoming.none')}</p>
      ) : (
        <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {tiles.map(({ kind, icon, hit }) => {
            const Icon = TIMELINE_CATEGORY_ICON[icon]!;
            const { item, date } = hit!;
            const isEnd = kind === 'credit';
            return (
              <li
                key={kind}
                className="min-w-0 rounded-[var(--radius-sm)] border border-line bg-surface-2 p-3.5"
              >
                <p className="flex items-center gap-1.5 text-xs font-medium tracking-wider text-ink-faint uppercase">
                  <Icon width={14} height={14} aria-hidden />
                  {t(`upcoming.${kind}`)}
                </p>
                <p className="mt-1.5 truncate font-display text-base tracking-tight text-ink">
                  {isEnd
                    ? item.name
                    : kind === 'tax'
                      ? typeLabel(t, item.type)
                      : itemLabel(t, item)}
                </p>
                <p className="mt-0.5 text-xs text-ink-soft tnum">
                  {t('upcoming.dateIn', {
                    date: isEnd
                      ? formatPrecise(date, item.endPrecision ?? 'month')
                      : whenText(t, item),
                    delay: delayText(t, monthsFromNow(date)),
                  })}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
