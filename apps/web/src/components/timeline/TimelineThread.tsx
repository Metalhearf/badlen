import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import type { TimelineCategory, TimelineItem } from '@badlen/shared';
import { Button, Card, LoadMore, SectionTitle, useLot } from '../ui';
import { IconCaretUp, timelineIcon } from '../icons';
import { CategoryChecks } from './CategoryChecks';
import { MoneyText } from '../../lib/privacy';
import { useReducedMotion } from '../../lib/useReducedMotion';
import {
  ageOn,
  dayTime,
  delayText,
  formatPrecise,
  itemDetail,
  itemLabel,
  monthsFromNow,
  sourceText,
  useTimelineFilter,
  whenText,
} from '../../lib/timeline';

const YEAR = 365.25 * 86_400_000;
/** A period's column in the gutter. */
const RAIL = 10;
/** Where a row's icon sits, so a rail starts and stops level with it. */
const NODE = 20;
/** The phone's top app bar and the strip under it: what a year heading sticks below. */
const BAR = 63;
const STRIP = 86;
/** A pinned year heading, which hides the row passing under it. */
const HEAD = 36;

interface Rail {
  item: TimelineItem;
  start: number;
  end: number;
  col: number;
}
type Entry =
  | { kind: 'item'; t: number; item: TimelineItem }
  | { kind: 'end'; t: number; item: TimelineItem }
  | { kind: 'today'; t: number };

const isPeriod = (i: TimelineItem) => i.end !== null || i.ongoing;
const yearOf = (t: number) => new Date(t).getUTCFullYear();

/** Each period in the first column free when it starts; a running one stops at today. */
function lay(periods: TimelineItem[], todayT: number): Rail[] {
  const colsEnd: number[] = [];
  return periods.map((item) => {
    const start = dayTime(item.date);
    const end = item.end ? dayTime(item.end) : todayT + 1;
    let col = colsEnd.findIndex((e) => e < start);
    if (col === -1) col = colsEnd.push(end) - 1;
    else colsEnd[col] = end;
    return { item, start, end, col };
  });
}

/** What every period draws across a row at `t`: through it, or down to or from its node. */
function Rails({
  rails,
  t,
  today,
  starts,
  ends,
  className,
}: {
  rails: Rail[];
  t: number;
  today: number;
  starts?: TimelineItem;
  ends?: TimelineItem;
  className?: string;
}) {
  return (
    <span aria-hidden className={clsx('pointer-events-none absolute inset-0', className)}>
      {rails.map((r) => {
        const own = r.item === starts ? 'start' : r.item === ends ? 'end' : null;
        if (!own && !(t > r.start && t < r.end)) return null;
        const left = r.col * RAIL + RAIL / 2;
        return (
          <span key={r.item.key}>
            <span
              className={clsx('absolute -ml-px w-0.5', t > today ? 'opacity-80' : 'opacity-55')}
              style={{
                left,
                top: own === 'start' ? NODE : 0,
                ...(own === 'end' ? { height: NODE } : { bottom: 0 }),
                // Solid where it is lived, dotted where it lies ahead, as on the band.
                background:
                  t > today
                    ? 'repeating-linear-gradient(180deg, var(--ink-faint) 0 3px, transparent 3px 6px)'
                    : 'var(--ink-faint)',
              }}
            />
            {own && (
              <span
                className="absolute -mt-1 -ml-1 h-2 w-2 rounded-full bg-surface shadow-[inset_0_0_0_2px_var(--ink-faint)]"
                style={{ left, top: NODE }}
              />
            )}
          </span>
        );
      })}
    </span>
  );
}

/**
 * The band and the chronology as one thread for a phone: time runs down the page, from the
 * past folded at the top through today to the far future folded at the bottom, so what is
 * coming starts with the nearest, as the wide screen's list does. The periods are
 * rails in a gutter, the year stays pinned, and a strip above shows the whole life with the
 * years being read. Pressing a row unfolds what it can do, so no row carries a button.
 */
export function TimelineThread({
  items,
  birthDate,
  today,
  unfold,
  note,
  footer,
}: {
  items: TimelineItem[];
  birthDate: string | null;
  today: string;
  /** The buttons a row unfolds onto. */
  unfold: (item: TimelineItem) => ReactNode;
  /** A line under the row's text: what the last press on it did. */
  note: (item: TimelineItem) => ReactNode;
  footer?: ReactNode;
}) {
  const { t } = useTranslation('timeline');
  const reduced = useReducedMotion();
  const { shown, setShown } = useTimelineFilter('band');
  const [filterOpen, setFilterOpen] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [farOpen, setFarOpen] = useState(false);
  const [reading, setReading] = useState<[number, number] | null>(null);
  // Opens on today when there is past above it.
  const [jump, setJump] = useState<{ to: number; smooth: boolean } | null>(() =>
    items.some((i) => i.date <= today) ? { to: dayTime(today), smooth: false } : null,
  );
  const list = useRef<HTMLOListElement>(null);
  const todayT = dayTime(today);
  const nearEnd = todayT + YEAR;

  const counts = new Map<TimelineCategory, number>();
  for (const i of items) {
    if (!i.hidden) counts.set(i.category, (counts.get(i.category) ?? 0) + 1);
  }
  const kept = items.filter((i) => shown.includes(i.category));
  const counted = kept.filter((i) => !i.hidden);
  const derived = counted.filter((i) => i.source !== 'stated').length;

  const rails = lay(kept.filter(isPeriod), todayT);
  const gutter = Math.max(1, ...rails.map((r) => r.col + 1)) * RAIL;
  const entries: Entry[] = [
    ...kept.map((item) => ({ kind: 'item' as const, t: dayTime(item.date), item })),
    ...rails
      .filter((r) => r.item.end)
      .map((r) => ({ kind: 'end' as const, t: r.end, item: r.item })),
  ].sort((a, b) => a.t - b.t);
  const far = entries.filter((e) => e.t > nearEnd);
  const near = entries.filter((e) => e.t > todayT && e.t <= nearEnd);
  // Most recent first, so a lot is the past nearest to today; drawn the other way round.
  const pastLot = useLot(entries.filter((e) => e.t <= todayT).reverse());
  const pastShown = [...pastLot.shown].reverse();
  const rows: Entry[] = [
    ...pastShown,
    { kind: 'today', t: todayT },
    ...near,
    ...(farOpen ? far : []),
  ];

  const from = Date.UTC(yearOf(Math.min(todayT, ...entries.map((e) => e.t))), 0, 1);
  const to = Date.UTC(yearOf(Math.max(todayT, ...entries.map((e) => e.t))) + 1, 0, 1);
  const pct = (time: number) => ((time - from) / (to - from)) * 100;
  const span = yearOf(to) - yearOf(from);
  const step = [1, 2, 5, 10].find((s) => span / s <= 7) ?? 20;
  const ticks: number[] = [];
  for (let y = yearOf(from); y <= yearOf(to); y++) if (y % step === 0) ticks.push(y);

  // The rows on screen under the strip say which years are being read.
  useEffect(() => {
    const spy = () => {
      const ts = [...(list.current?.querySelectorAll<HTMLElement>('[data-t]') ?? [])]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return (r.top + r.bottom) / 2 > BAR + STRIP + HEAD && r.top < window.innerHeight;
        })
        .map((el) => Number(el.dataset.t));
      if (ts.length === 0) return;
      const hi = Math.max(...ts);
      const lo = Math.min(...ts);
      setReading((was) => (was?.[0] === hi && was[1] === lo ? was : [hi, lo]));
    };
    spy();
    window.addEventListener('scroll', spy, { passive: true });
    window.addEventListener('resize', spy);
    return () => {
      window.removeEventListener('scroll', spy);
      window.removeEventListener('resize', spy);
    };
  });

  // Once the rows a jump asked for are drawn, bring the nearest under the strip.
  useLayoutEffect(() => {
    if (!jump) return;
    setJump(null);
    const gap = (el: HTMLElement) => Math.abs(Number(el.dataset.t) - jump.to);
    const nearest = [...(list.current?.querySelectorAll<HTMLElement>('[data-t]') ?? [])].sort(
      (a, b) => gap(a) - gap(b),
    )[0];
    if (!nearest) return;
    window.scrollTo({
      top: nearest.getBoundingClientRect().top + window.scrollY - BAR - STRIP - HEAD,
      behavior: jump.smooth && !reduced ? 'smooth' : 'auto',
    });
  }, [jump, reduced]);

  const goTo = (time: number, smooth: boolean) => {
    if (time > nearEnd) setFarOpen(true);
    if (time < (pastLot.shown.at(-1)?.t ?? todayT)) pastLot.all();
    setJump({ to: time, smooth });
  };
  const readHi = reading?.[0] ?? todayT;
  // The arrows step to the next year that holds a row, not to an empty one.
  const stepYear = (dir: 1 | -1) => {
    const y = yearOf(readHi);
    const hit =
      dir > 0
        ? entries.find((e) => yearOf(e.t) > y)
        : entries.filter((e) => yearOf(e.t) < y).at(-1);
    // Landed on the first row of that year, so the whole of it is read below the strip.
    if (hit) goTo(entries.find((e) => yearOf(e.t) === yearOf(hit.t))!.t, false);
  };
  const readText = !reading
    ? String(yearOf(todayT))
    : yearOf(reading[0]) === yearOf(reading[1])
      ? String(yearOf(reading[0]))
      : `${yearOf(reading[1])} – ${yearOf(reading[0])}`;

  const row = (entry: Entry & { kind: 'item' }) => {
    const { item, t: at } = entry;
    const ahead = item.date > today;
    const Icon = timelineIcon(item.type);
    const detail = itemDetail(t, item);
    const id = `thread-${item.key}`;
    const expanded = open === item.key;
    const months =
      item.end && !item.ongoing ? monthsFromNow(item.end) - monthsFromNow(item.date) : 0;
    return (
      <li key={item.key} data-t={at} className="relative py-1.5" style={{ paddingLeft: gutter }}>
        <Rails rails={rails} t={at} today={todayT} starts={isPeriod(item) ? item : undefined} />
        <button
          type="button"
          id={id}
          aria-expanded={expanded}
          aria-controls={`${id}-unfold`}
          onClick={() => setOpen(expanded ? null : item.key)}
          className="group flex w-full items-start gap-3 rounded-[var(--radius-sm)] text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:min-h-11"
        >
          <span
            aria-hidden
            className={clsx(
              'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-ink-soft',
              !ahead && 'bg-surface',
            )}
            // Inline: the unlayered `*` rule draws every border-colour utility in `--line`.
            style={{ borderColor: ahead ? 'var(--ink-faint)' : 'var(--line-strong)' }}
          >
            <Icon width={14} height={14} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-mono text-xs text-ink-soft tnum">
              {whenText(t, item)}
              {months >= 12 && ` · ${t('delay.years', { count: Math.round(months / 12) })}`}
              {ahead && (
                <span className="text-ink-faint">
                  {` · ${delayText(t, monthsFromNow(item.date))}`}
                </span>
              )}
            </span>
            <span
              className={clsx(
                'text-sm group-active:text-brand',
                item.hidden ? 'text-ink-faint' : 'text-ink',
              )}
            >
              {itemLabel(t, item)}
              {detail && (
                <span className="text-ink-soft">
                  <MoneyText>{` · ${detail}`}</MoneyText>
                </span>
              )}
              {item.approximate && (
                <span className="ml-1.5 text-xs text-ink-faint">
                  {t(ahead ? 'estimated' : 'approximate')}
                </span>
              )}
              {item.ongoing && (
                <span className="ml-1.5 text-xs text-ink-faint">{t('ongoing')}</span>
              )}
            </span>
          </span>
        </button>
        <div className="flex flex-col pl-10">{note(item)}</div>
        <div
          id={`${id}-unfold`}
          inert={!expanded}
          className={clsx(
            'grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none',
            expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
          )}
        >
          <div className="overflow-hidden pl-10">
            <p className="pt-1 text-xs text-ink-faint">
              {t(`category.${item.category}`)} · {sourceText(t, item)}
            </p>
            <div className="-ml-3 flex flex-wrap gap-1 pt-1.5 pb-1">{unfold(item)}</div>
          </div>
        </div>
      </li>
    );
  };

  const endRow = ({ item, t: at }: Entry & { kind: 'end' }) => (
    <li
      key={`${item.key}:end`}
      data-t={at}
      className="relative flex items-start gap-3 py-1.5"
      style={{ paddingLeft: gutter }}
    >
      <Rails rails={rails} t={at} today={todayT} ends={item} />
      <span aria-hidden className="h-7 w-7 shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-mono text-xs text-ink-soft tnum">
          {formatPrecise(item.end!, item.endPrecision ?? 'day')}
          {at > todayT && (
            <span className="text-ink-faint">{` · ${delayText(t, monthsFromNow(item.end!))}`}</span>
          )}
        </span>
        <span className="text-sm text-ink-soft">
          {t('markers.end', { label: itemLabel(t, item) })}
        </span>
      </span>
    </li>
  );

  // One section per year, so each pinned heading is pushed off by the next; today splits one.
  const sections: { year: number | null; past: boolean; entries: Entry[] }[] = [];
  let past = true;
  for (const entry of rows) {
    if (entry.kind === 'today') past = false;
    const year = entry.kind === 'today' ? null : yearOf(entry.t);
    const last = sections.at(-1);
    if (year !== null && last?.year === year && last.past === past) last.entries.push(entry);
    else sections.push({ year, past, entries: [entry] });
  }
  const body = sections.map((s) => {
    if (s.year === null)
      return (
        <li
          key="today"
          data-t={todayT}
          className="relative flex items-center gap-2 py-2.5"
          style={{ paddingLeft: gutter }}
        >
          <Rails rails={rails} t={todayT} today={todayT} />
          <span className="text-xs font-medium text-brand">
            {t('list.today', { date: formatPrecise(today, 'day') })}
            {birthDate && ` · ${t('thread.age', { count: ageOn(birthDate, today) })}`}
          </span>
          <span aria-hidden className="h-0.5 flex-1 rounded-full bg-brand" />
        </li>
      );
    const top = Math.max(Date.UTC(s.year, 0, 1), s.past ? -Infinity : todayT + 1);
    const a = birthDate ? s.year - Number(birthDate.slice(0, 4)) : null;
    return (
      <li key={`${s.year}:${s.past}`}>
        <h3
          className="sticky z-10 flex items-baseline gap-2 bg-surface/80 pt-2.5 pb-1 text-xs backdrop-blur-md"
          style={{ top: BAR + STRIP, paddingLeft: gutter + 40 }}
        >
          <Rails rails={rails} t={top} today={todayT} />
          <span className="font-mono text-[13px] font-semibold text-ink tnum">{s.year}</span>
          {a !== null && a >= 0 && (
            <span className="text-ink-faint">{t('thread.age', { count: a })}</span>
          )}
        </h3>
        <ul>
          {s.entries.map((e) => (e.kind === 'item' ? row(e) : e.kind === 'end' ? endRow(e) : null))}
        </ul>
      </li>
    );
  });

  const farCount = far.filter((e) => e.kind === 'item').length;

  return (
    <Card className="pt-0">
      {/* The whole life on one line, today, and the years the thread below is showing. */}
      <div
        className="sticky z-20 -mx-5 flex flex-col justify-end rounded-t-card bg-surface/95 px-5 pb-1.5 shadow-[inset_0_-1px_0_var(--line)] backdrop-blur-md"
        style={{ top: BAR, height: STRIP }}
      >
        <p className="mb-1 flex justify-between gap-2 text-xs text-ink-soft">
          <span>
            {t('thread.reading')} <b className="font-medium text-ink tnum">{readText}</b>
          </span>
          <span className="font-medium text-brand">
            {birthDate ? t('band.todayAge', { age: ageOn(birthDate, today) }) : t('band.today')}
          </span>
        </p>
        <div
          role="slider"
          tabIndex={0}
          aria-label={t('thread.jump')}
          aria-valuemin={yearOf(from)}
          aria-valuemax={yearOf(to) - 1}
          aria-valuenow={yearOf(readHi)}
          aria-valuetext={readText}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            goTo(from + ((e.clientX - r.left) / r.width) * (to - from), true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowRight') stepYear(1);
            else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') stepYear(-1);
            else if (e.key === 'Home') goTo(from, false);
            else if (e.key === 'End') goTo(to, false);
            else return;
            e.preventDefault();
          }}
          className="relative h-9 cursor-pointer touch-manipulation rounded-[var(--radius-sm)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:min-h-9"
        >
          <span
            aria-hidden
            className="absolute inset-x-0 top-[17px] h-0.5 rounded-full bg-line-strong"
          />
          <span
            aria-hidden
            className="absolute top-[17px] right-0 h-0.5"
            style={{
              left: `${pct(todayT)}%`,
              background:
                'repeating-linear-gradient(90deg, var(--ink-faint) 0 2px, transparent 2px 5px)',
            }}
          />
          {reading && (
            <span
              aria-hidden
              className="absolute inset-y-1.5 rounded bg-brand/15 shadow-[inset_0_0_0_1px_var(--brand)] transition-[left,width] duration-200 ease-out motion-reduce:transition-none"
              style={{
                left: `${pct(reading[1])}%`,
                width: `max(6px, ${pct(reading[0]) - pct(reading[1])}%)`,
              }}
            />
          )}
          {kept.map((i) => (
            <span
              key={i.key}
              aria-hidden
              className={clsx(
                'absolute top-[14px] -ml-1 h-2 w-2 rounded-full',
                i.date > today
                  ? 'bg-surface shadow-[inset_0_0_0_1.5px_var(--ink-soft)]'
                  : 'bg-ink-soft',
              )}
              style={{ left: `${pct(dayTime(i.date))}%` }}
            />
          ))}
          <span
            aria-hidden
            className="absolute inset-y-1.5 -ml-px w-0.5 rounded-full bg-brand"
            style={{ left: `${pct(todayT)}%` }}
          />
        </div>
        <div aria-hidden className="relative h-3.5 font-mono text-[11px] text-ink-faint">
          {ticks.map((y) => (
            <span
              key={y}
              className="absolute -translate-x-1/2"
              style={{ left: `${pct(Date.UTC(y, 0, 1))}%` }}
            >
              {y}
            </span>
          ))}
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-3">
        <SectionTitle title={t('list.title')} />
        <Button
          variant="outline"
          size="sm"
          aria-expanded={filterOpen}
          aria-controls="thread-filter"
          onClick={() => setFilterOpen(!filterOpen)}
        >
          {t('band.categories')}
          <span className="tnum text-ink-faint">
            {[...counts.keys()].filter((c) => shown.includes(c)).length}/{counts.size}
          </span>
        </Button>
      </div>
      <div id="thread-filter" className={clsx('mt-3', !filterOpen && 'hidden')}>
        <CategoryChecks counts={counts} shown={shown} setShown={setShown} />
      </div>
      <p className="mt-1 text-xs text-ink-faint">
        {t('list.summary', { count: counted.length })} · {t('list.derived', { count: derived })}
      </p>

      {kept.length === 0 ? (
        <p className="mt-3 text-sm text-ink-soft">{t('band.none')}</p>
      ) : (
        <ol ref={list} className="mt-2">
          {pastLot.left > 0 && (
            <li className="relative py-2" style={{ paddingLeft: gutter }}>
              <Rails
                rails={rails}
                t={pastShown[0]!.t - 1}
                today={todayT}
                className="[mask-image:linear-gradient(to_bottom,transparent,black_70%)]"
              />
              <LoadMore
                className="ml-10"
                label={t('thread.earlier', { count: pastLot.left })}
                onClick={pastLot.more}
              />
            </li>
          )}
          {body}
          {farCount > 0 && !farOpen && (
            <li className="relative py-2" style={{ paddingLeft: gutter }}>
              <Rails
                rails={rails}
                t={nearEnd + 1}
                today={todayT}
                className="[mask-image:linear-gradient(to_top,transparent,black_70%)]"
              />
              <Button
                variant="outline"
                size="sm"
                className="ml-10"
                onClick={() => {
                  flushSync(() => setFarOpen(true));
                  // The button goes; the focus lands on the nearest row it brought back.
                  const first = far.find((e) => e.kind === 'item');
                  if (first) document.getElementById(`thread-${first.item.key}`)?.focus();
                }}
              >
                <IconCaretUp width={14} height={14} aria-hidden className="rotate-180" />
                {t('thread.further', { count: farCount, year: yearOf(far.at(-1)!.t) })}
              </Button>
            </li>
          )}
        </ol>
      )}
      {footer}
    </Card>
  );
}
