import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { IconBarChart, IconComputer, IconInfo, IconShieldCheck } from '../components/icons';
import { useEscapeLayer } from '../lib/useEscapeLayer';
import { useAnchoredPopover } from '../lib/useAnchoredPopover';
import { isCountingOff, resetDemo, setCountingOff } from './staticDemo';

/**
 * Said before anyone types into the static demonstration, in the middle of the top bar:
 * what they change lives in the tab until it is closed, with a way to start over. Hover or keyboard focus shows the panel, and
 * a press toggles it, since a touch screen has neither.
 */
const action =
  'rounded-[var(--radius-sm)] border border-line px-3 py-1.5 text-ink hover:bg-surface-2 pointer-coarse:min-h-9';

const points = [
  [IconComputer, 'demo.pointTab'],
  [IconBarChart, 'demo.pointCount'],
  [IconShieldCheck, 'demo.pointShare'],
] as const;

export function StaticDemoNotice() {
  const { t } = useTranslation();
  const [peek, setPeek] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [countOff, setCountOff] = useState(isCountingOff);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const open = peek || pinned;
  const close = () => {
    setPeek(false);
    setPinned(false);
  };

  useEscapeLayer(open, close);
  const popover = useAnchoredPopover(trigger, close);

  return (
    <div
      className="relative min-w-0"
      onPointerEnter={(e) => e.pointerType === 'mouse' && setPeek(true)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && setPeek(false)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) close();
      }}
    >
      <button
        ref={trigger}
        type="button"
        style={popover.anchor}
        aria-label={t('demo.chip')}
        aria-expanded={open}
        aria-controls={id}
        // Declared the panel's invoker: otherwise the browser takes a press here for one outside the panel and closes what the hover opened.
        popoverTarget={id}
        popoverTargetAction="show"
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
        <span className="hidden @[5.5rem]:inline">{t('demo.chip')}</span>
      </button>
      {/* Padded rather than offset, so a pointer crossing to the panel never leaves the wrapper. */}
      {open && (
        <div
          {...popover.panel}
          id={id}
          data-align="center"
          className="anchored m-0 bg-transparent max-md:inset-x-4 max-md:top-16 max-md:w-auto max-md:[--area:none] md:w-80 md:pt-1.5"
        >
          <div className="space-y-3 rounded-card border border-line bg-surface p-3 text-sm shadow-[var(--shadow-card)]">
            <p>
              <span className="font-medium text-ink">{t('demo.localTitle')}</span>{' '}
              <span className="text-ink-soft">{t('demo.localLead')}</span>
            </p>
            <ul className="space-y-1.5 text-ink-soft">
              {points.map(([Icon, key]) => (
                <li key={key} className="flex gap-2">
                  <Icon width={16} height={16} className="mt-0.5 shrink-0 text-ink-faint" />
                  {t(key)}
                </li>
              ))}
            </ul>
            {countOff && <p className="text-ink-soft">{t('demo.countStopped')}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void resetDemo()} className={action}>
                {t('demo.reset')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCountingOff(!countOff);
                  setCountOff(!countOff);
                }}
                className={action}
              >
                {t(countOff ? 'demo.countUndo' : 'demo.countStop')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
