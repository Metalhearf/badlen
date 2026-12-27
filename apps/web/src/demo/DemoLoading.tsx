import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { BrandGradient } from '../components/BrandGradient';
import { Button } from '../components/ui';
import { IconAlert } from '../components/icons';
import { formatPercent } from '../lib/format';
import { paletteStops } from '../lib/paletteStops';
import {
  formatMegabytes,
  isDownloading,
  REVEAL_AFTER_MS,
  useHeldFor,
  useMinShown,
} from './demoDownload';
import { demoDownload, demoStage, onDemoStage, type DemoStage } from './staticDemo';

/** Where each stage puts the ring, and the stage after it, which the ring creeps toward until it lands. */
const AT: Record<Exclude<DemoStage, 'failed'>, [number, number]> = {
  loading: [0.03, 0.15],
  started: [0.15, 0.6],
  preparing: [0.6, 0.8],
  database: [0.8, 0.95],
  ready: [0.95, 1],
};
const MIN_LABEL_MS = 1000;
const R = 44;
const C = 2 * Math.PI * R;

/** What the static demonstration shows while its API starts in the tab: several seconds, not one. */
export function DemoLoading() {
  const { t, i18n } = useTranslation();
  const stage = useSyncExternalStore(onDemoStage, demoStage);
  const download = useSyncExternalStore(onDemoStage, demoDownload);
  const [shown, setShown] = useState(0);
  const label = useMinShown(stage, MIN_LABEL_MS);

  useEffect(() => {
    if (stage === 'failed') return;
    const [from, to] = AT[stage];
    setShown((s) => Math.max(s, from));
    // Never quite reaching the next stage, so the ring keeps moving and never lies about arriving.
    const timer = setInterval(() => setShown((s) => s + (to - 0.02 - s) * 0.05), 150);
    return () => clearInterval(timer);
  }, [stage]);

  // While the files come down the ring follows the bytes, not a guess.
  useEffect(() => {
    if (stage !== 'started' || !download?.total) return;
    const [from, to] = AT.started;
    setShown((s) => Math.max(s, from + (to - from) * (download.loaded / download.total)));
  }, [stage, download]);

  const downloading =
    useHeldFor(isDownloading(label, download), REVEAL_AFTER_MS) && isDownloading(label, download);

  if (stage === 'failed') {
    return (
      <div className="grid min-h-screen place-items-center p-4">
        <div role="alert" className="flex max-w-sm flex-col items-center gap-4 text-center">
          <IconAlert width={28} height={28} aria-hidden className="text-ink-soft" />
          <p className="text-sm text-ink">{t('demo.failed')}</p>
          <Button onClick={() => location.reload()}>{t('demo.reload')}</Button>
        </div>
      </div>
    );
  }

  const percent = Math.round(shown * 100);
  return (
    <div className="relative isolate grid min-h-screen place-items-center p-4">
      {/* The ring and its words sit in a clearing of plain ground, where their contrast is the page's own. */}
      <BrandGradient
        stops={paletteStops}
        crest={0.78}
        className="pointer-events-none fixed inset-0 -z-10 h-full w-full"
        style={{ maskImage: 'radial-gradient(300px 220px at 50% 47%, transparent 55%, #000 100%)' }}
      />
      <div className="flex flex-col items-center gap-5 text-center">
        <div
          role="progressbar"
          aria-label={t('demo.preparing')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="relative size-28"
        >
          <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden>
            <circle cx="50" cy="50" r={R} fill="none" stroke="var(--line)" strokeWidth="5" />
            {/* A short arc circling the track: the spinner, held still for a reader who asked for less motion. */}
            <circle
              cx="50"
              cy="50"
              r={R}
              fill="none"
              stroke="var(--brand)"
              strokeOpacity="0.25"
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={`${C * 0.12} ${C}`}
              className="origin-center motion-safe:animate-[spin_1.4s_linear_infinite]"
            />
            <circle
              cx="50"
              cy="50"
              r={R}
              fill="none"
              stroke="var(--brand)"
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={C}
              strokeDashoffset={C * (1 - shown)}
              className="transition-[stroke-dashoffset] duration-500 ease-out motion-reduce:transition-none"
            />
          </svg>
          <img src="/brand-mark.svg" alt="" className="absolute inset-0 m-auto size-10" />
        </div>
        <div className="flex flex-col items-center gap-1">
          <p className="font-display text-lg tracking-tight text-ink">{t('demo.preparing')}</p>
          <p className="text-sm text-ink-soft">
            {t(`demo.step.${label}`)}
            {/* The ring covers more than the download, so beside the bytes a percentage would be a second, different figure. */}
            {downloading ? null : (
              <span className="tnum text-ink-faint"> {formatPercent(percent, 0)}</span>
            )}
          </p>
          {/* The line's height is kept while it is hidden, so nothing below it moves when it appears. */}
          <p className="tnum min-h-5 text-sm text-ink-faint">
            {downloading
              ? t('demo.downloaded', {
                  loaded: formatMegabytes(download.loaded, i18n.language),
                  total: formatMegabytes(download.total, i18n.language),
                })
              : null}
          </p>
        </div>
      </div>
    </div>
  );
}
