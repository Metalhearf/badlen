import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TimelineItem } from '@badlen/shared';
import { Card, LoadMore, SectionTitle, useLot } from '../ui';
import { timelineIcon } from '../icons';
import { MoneyText } from '../../lib/privacy';
import { formatPrecise, itemDetail, itemLabel, sourceText, whenText } from '../../lib/timeline';

/**
 * Every item as a list: what is ahead first, nearest first, then today, then the past by
 * year, latest first. A hidden item handed in is drawn muted and left out of the counts.
 * Each side opens on the rows nearest today and grows a lot at a time, like the operations.
 */
export function Chronology({
  items,
  today,
  actions,
  note,
  footer,
}: {
  items: TimelineItem[];
  today: string;
  actions?: (item: TimelineItem) => ReactNode;
  /** A line under the row's text: what the last press on it did. */
  note?: (item: TimelineItem) => ReactNode;
  footer?: ReactNode;
}) {
  const { t } = useTranslation('timeline');
  const ahead = items.filter((i) => i.date > today);
  const past = items.filter((i) => i.date <= today).reverse();
  const aheadLot = useLot(ahead);
  const pastLot = useLot(past);
  const years = [...new Set(pastLot.shown.map((i) => i.date.slice(0, 4)))];
  const counted = items.filter((i) => !i.hidden);
  const derived = counted.filter((i) => i.source !== 'stated').length;

  const row = (item: TimelineItem) => {
    const Icon = timelineIcon(item.type);
    const detail = itemDetail(t, item);
    return (
      <li key={item.key} className="flex items-start gap-3 py-2.5">
        <span className="w-32 shrink-0 pt-0.5 text-xs text-ink-soft tnum max-sm:hidden">
          {whenText(t, item)}
        </span>
        <span
          aria-hidden
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line text-ink-soft"
        >
          <Icon width={14} height={14} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          {/* On a phone the date heads the text, aligned with it rather than with the icon. */}
          <span className="text-xs text-ink-soft tnum sm:hidden">{whenText(t, item)}</span>
          <span className={`text-sm ${item.hidden ? 'text-ink-faint' : 'text-ink'}`}>
            {itemLabel(t, item)}
            {detail && (
              <span className="text-ink-soft">
                <MoneyText>{` · ${detail}`}</MoneyText>
              </span>
            )}
            {item.approximate && (
              <span className="ml-1.5 text-xs text-ink-faint">
                {t(item.date > today ? 'estimated' : 'approximate')}
              </span>
            )}
            {item.ongoing && <span className="ml-1.5 text-xs text-ink-faint">{t('ongoing')}</span>}
          </span>
          <span className="text-xs text-ink-faint">
            {t(`category.${item.category}`)} · {sourceText(t, item)}
          </span>
          {note?.(item)}
        </span>
        {actions && <span className="flex shrink-0 gap-1">{actions(item)}</span>}
      </li>
    );
  };

  const heading = (text: string, count?: number) => (
    <h3 className="mt-4 flex items-baseline gap-2 border-b border-line pb-1 text-xs font-medium tracking-wider text-ink-faint uppercase">
      {text}
      {count !== undefined && <span className="tnum">{count}</span>}
    </h3>
  );

  const more = ({ left, more }: { left: number; more: () => void }) =>
    left > 0 && (
      <LoadMore className="mt-3" label={t('list.loadMore', { count: left })} onClick={more} />
    );

  return (
    <Card>
      <SectionTitle
        title={t('list.title')}
        aside={`${t('list.summary', { count: counted.length })} · ${t('list.derived', { count: derived })}`}
      />
      {ahead.length > 0 && (
        <>
          {heading(t('list.ahead'), ahead.filter((i) => !i.hidden).length)}
          <ul className="divide-y divide-line">{aheadLot.shown.map(row)}</ul>
          {more(aheadLot)}
        </>
      )}
      <p className="mt-4 text-xs font-medium text-brand">
        {t('list.today', { date: formatPrecise(today, 'day') })}
      </p>
      {years.map((year) => (
        <section key={year}>
          {heading(year)}
          <ul className="divide-y divide-line">
            {pastLot.shown.filter((i) => i.date.startsWith(year)).map(row)}
          </ul>
        </section>
      ))}
      {more(pastLot)}
      {footer}
    </Card>
  );
}
