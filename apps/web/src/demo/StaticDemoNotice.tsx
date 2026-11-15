import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { IconInfo } from '../components/icons';
import { useEscapeLayer } from '../lib/useEscapeLayer';
import { isCountingOff, resetDemo, setCountingOff } from './staticDemo';

/**
 * Said before anyone types into the static demonstration, in the middle of the top bar:
 * what they change lives in the tab until it is closed, with a way to start over. Hover or keyboard focus shows the full sentence, and
 * a press toggles it, since a touch screen has neither.
 */
export function StaticDemoNotice() {
  const { t } = useTranslation();
  const [peek, setPeek] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [countOff, setCountOff] = useState(isCountingOff);
  const wrap = useRef<HTMLDivElement>(null);
  const id = useId();
  const open = peek || pinned;
  const close = () => {
    setPeek(false);
    setPinned(false);
  };

  useEscapeLayer(open, close);
  useEffect(() => {
    if (!pinned) return;
    const outside = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [pinned]);

  return (
    <div
      ref={wrap}
      className="relative min-w-0"
      onPointerEnter={(e) => e.pointerType === 'mouse' && setPeek(true)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && setPeek(false)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) close();
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        // Keyboard focus only: a click focuses the button too, and then toggles it.
        onFocus={(e) => e.currentTarget.matches(':focus-visible') && setPeek(true)}
        // `!pinned`, not `!open`: a mouse hovers before it clicks, and the click must keep what the hover showed.
        onClick={() => {
          setPinned(!pinned);
          setPeek(false);
        }}
        className={clsx(
          'flex h-9 max-w-full items-center gap-1.5 rounded-[var(--radius-sm)] px-2 text-xs text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink',
          open && 'bg-surface-2',
        )}
      >
        <IconInfo width={14} height={14} className="shrink-0" />
        <span>{t('demo.chip')}</span>
        <span aria-hidden="true" className="hidden @md:inline">
          ·
        </span>
        <span className="hidden truncate @md:inline">{t('demo.localLine')}</span>
      </button>
      {/* Padded rather than offset, so a pointer crossing to the panel never leaves `wrap`. */}
      <div
        id={id}
        hidden={!open}
        className="z-40 max-md:fixed max-md:inset-x-4 max-md:top-16 md:absolute md:left-1/2 md:top-full md:w-80 md:-translate-x-1/2 md:pt-1.5"
      >
        <div className="space-y-2 rounded-card border border-line bg-surface p-3 text-sm shadow-[var(--shadow-card)]">
          <p>
            <span className="font-medium text-ink">{t('demo.localTitle')}</span>{' '}
            <span className="text-ink-soft">{t('demo.localBody')}</span>
          </p>
          <p>
            <button
              type="button"
              onClick={() => void resetDemo()}
              className="text-accent underline pointer-coarse:min-h-11"
            >
              {t('demo.reset')}
            </button>
          </p>
          <p className="text-ink-soft">
            {countOff ? `${t('demo.countStopped')} ` : null}
            <button
              type="button"
              onClick={() => {
                setCountingOff(!countOff);
                setCountOff(!countOff);
              }}
              className="text-accent underline pointer-coarse:min-h-11"
            >
              {t(countOff ? 'demo.countUndo' : 'demo.countStop')}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
