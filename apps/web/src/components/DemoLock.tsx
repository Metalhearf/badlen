import type { ReactNode } from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthProvider';
import { STATIC_DEMO } from '../demo/staticDemo';
import { IconLock } from './icons';

/**
 * What a setting looks like when the demonstration account may not touch it.
 *
 * The read-only guard on the API already refuses every one of these writes, so nothing
 * here is a security boundary: it is the screen saying what the server has been doing all
 * along. The control stays where it is, legible through the veil, because a settings
 * screen with its controls removed is an argument against installing the app, and a banner
 * at the top of a long tab reaches none of the cards four screens below it.
 *
 * A blur is only a picture: on its own it leaves every field typeable, so a reader on the
 * keyboard tabs into a password box that is going to throw their typing away. `inert` is
 * what makes the veiled region true, out of the tab order, refusing clicks, and out of
 * the accessibility tree.
 *
 * That last part is why the note is a sibling of the veiled region rather than a layer
 * over it: it is the one thing in here a screen reader still reaches, so it comes first in
 * reading order, and each call site leaves the card's heading outside the veil. The hatch
 * on top is `aria-hidden` and `pointer-events-none`, so it can never be the reason a click
 * missed.
 *
 * Wrap the controls, not the card. On a non-demonstration account it renders its children
 * and nothing else, no wrapper, no class, no extra element.
 */
export function DemoLock({
  children,
  className,
  noteClassName,
  local = false,
}: {
  children: ReactNode;
  className?: string;
  /**
   * The account's own figures and nothing that leaves it: open in the static
   * demonstration, whose database is the visitor's tab and nobody else's.
   */
  local?: boolean;
  /**
   * Padding for the marker alone, for the cards that carry their padding on their rows
   * rather than on themselves. Padding the wrapper instead would inset every row twice.
   */
  noteClassName?: string;
}) {
  const { user } = useAuth();
  const { t } = useTranslation('common');
  if (!user?.isDemo || (local && STATIC_DEMO)) return <>{children}</>;
  return (
    <div className={className}>
      {/*
        A chip and not a paragraph, because the settings screens carry a dozen of these and
        a dozen sentences would be an essay. Ordinary ink on an ordinary ground, which
        `inkOnGrounds.test.ts` holds over 4.5:1, because it is the one thing here that has
        to be read.

        `status` and not `alert`: it is the state of the card the reader has just arrived
        on, not the answer to anything they did.
      */}
      <p className={clsx('mb-2', noteClassName)}>
        <span
          role="status"
          className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium text-ink-faint"
        >
          <IconLock width={13} height={13} aria-hidden className="shrink-0" />
          {t('demoLock.note')}
        </span>
      </p>
      <div className="relative">
        {/*
          Not `aria-disabled` and not a `pointer-events-none` class: neither takes a field
          out of the tab order, and the tab order is the whole point.

          The veiled text is deliberately under the 4.5:1 an ordinary label owes, since it
          is the silhouette of a control nobody may use and the marker above carries the
          meaning. A contrast sweep naming these regions is the treatment working.
        */}
        <div inert className="select-none opacity-70 blur-[1.2px]">
          {children}
        </div>
        <div aria-hidden className="demo-lock-hatch pointer-events-none absolute inset-0" />
      </div>
    </div>
  );
}
