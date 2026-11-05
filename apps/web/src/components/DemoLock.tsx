import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthProvider';
import { STATIC_DEMO } from '../demo/staticDemo';
import { IconLock } from './icons';

/**
 * What a setting looks like when the demonstration account may not touch it.
 *
 * Not a security boundary: the demo's database is the visitor's own tab. It keeps
 * the visitor away from what a sample account cannot honestly show. The control stays where it is, legible through the veil, because a settings
 * screen with its controls removed is an argument against installing the app, and a banner
 * at the top of a long tab reaches none of the cards four screens below it.
 *
 * A blur is only a picture: on its own it leaves every field typeable, so a reader on the
 * keyboard tabs into a password box that is going to throw their typing away. `inert` is
 * what makes the veiled region true, out of the tab order, refusing clicks, and out of
 * the accessibility tree.
 *
 * That last part is why the note is a sibling of the veiled region and not inside it: it is
 * the one thing in here a screen reader still reaches, so it comes first in reading order,
 * and each call site leaves the card's heading outside the veil. On screen it sits centred
 * over the veil, so it costs the card no line of its own. The note's layer and the hatch
 * are `pointer-events-none`, so neither can be the reason a click missed. Its **Show anyway**
 * lifts the blur and the hatch to read by, and the region stays `inert`.
 *
 * Wrap the controls, not the card. On a non-demonstration account it renders its children
 * and nothing else, no wrapper, no class, no extra element.
 */
export function DemoLock({
  children,
  className,
  local = false,
}: {
  children: ReactNode;
  className?: string;
  /**
   * The account's own figures and nothing that leaves it: open in the static
   * demonstration, whose database is the visitor's tab and nobody else's.
   */
  local?: boolean;
}) {
  const { user } = useAuth();
  const { t } = useTranslation('common');
  // Not remembered: the veil is back the next time the card is drawn.
  const [shown, setShown] = useState(false);
  const readOnly = useRef<HTMLSpanElement>(null);
  if (!user?.isDemo || (local && STATIC_DEMO))
    return className ? <div className={className}>{children}</div> : <>{children}</>;
  const chip =
    'inline-flex items-center gap-1.5 rounded-full bg-surface-2 text-xs font-medium text-ink-faint ring-1 ring-line';
  return (
    <div className={clsx('relative', !shown && 'min-h-10', className)}>
      {/*
        A chip and not a paragraph, because the settings screens carry a dozen of these and
        a dozen sentences would be an essay. Ordinary ink on an ordinary ground, which
        `inkOnGrounds.test.ts` holds over 4.5:1, because it is the one thing here that has
        to be read.

        `status` and not `alert`: it is the state of the card the reader has just arrived
        on, not the answer to anything they did. `min-h-10` above is the chip's own height,
        so a veil shorter than it still holds it.
      */}
      {shown ? (
        <p className="mb-2">
          <span
            ref={readOnly}
            tabIndex={-1}
            className={clsx(
              chip,
              'px-2 py-0.5 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
            )}
          >
            <IconLock width={11} height={11} aria-hidden className="shrink-0" />
            <span role="status">{t('demoLock.readOnly')}</span>
          </span>
        </p>
      ) : (
        <p className="pointer-events-none absolute inset-0 z-10 grid place-items-center p-1">
          <span
            className={clsx(
              chip,
              'pointer-events-auto max-w-full flex-wrap justify-center px-2.5 py-1 text-center',
            )}
          >
            <IconLock width={13} height={13} aria-hidden className="shrink-0" />
            <span role="status">{t('demoLock.note')}</span>
            <button
              type="button"
              data-demo-lock-show
              onClick={() => {
                flushSync(() => setShown(true));
                readOnly.current?.focus();
              }}
              // The chip's own height is the line it sits in; the tap square reaches past it unseen.
              className="relative text-ink underline underline-offset-2 hover:text-brand pointer-coarse:after:absolute pointer-coarse:after:-inset-3"
            >
              {t('demoLock.show')}
            </button>
          </span>
        </p>
      )}
      {/*
        Not `aria-disabled` and not a `pointer-events-none` class: neither takes a field
        out of the tab order, and the tab order is the whole point.

        The veiled text is deliberately under the 4.5:1 an ordinary label owes, since it
        is the silhouette of a control nobody may use and the marker over it carries the
        meaning. A contrast sweep naming these regions is the treatment working.
      */}
      {/* Dimmed even when shown, so a control nobody may use never looks like one to press. */}
      <div inert className={clsx('select-none opacity-70', !shown && 'blur-[1.2px]')}>
        {children}
      </div>
      {!shown && (
        <div aria-hidden className="demo-lock-hatch pointer-events-none absolute inset-0" />
      )}
    </div>
  );
}
