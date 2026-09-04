import type { ReactNode } from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthProvider';
import { IconLock } from './icons';

/**
 * What a setting looks like when the demonstration account may not touch it.
 *
 * ## Why a veil rather than a removal or a sentence
 *
 * The read-only guard on the API already refuses every one of these writes, so nothing
 * here is a security boundary — it is the screen finally saying what the server has been
 * doing all along. Three shapes were available and two of them are worse:
 *
 * - Taking the control away leaves a visitor unable to see that the feature exists.
 *   Somebody weighing whether to run this app on their own machine is exactly the
 *   reader of the demonstration, and a settings screen with its controls removed is an
 *   argument against installing it.
 * - One banner at the top of the page is cheap and reads well until the reader is
 *   halfway down a long tab: a card met four screens below a banner carries none of it.
 *
 * So the control stays where it is, legible through the veil, and the refusal is said
 * beside the thing it refuses.
 *
 * ## The half a blur cannot do
 *
 * A blur is a picture. On its own it leaves every field typeable and every button
 * pressable, and a reader on the keyboard tabs into a password box that is going to
 * throw their typing away — with the explanation drawn on top of it, where a keyboard
 * reader has no reason to look. `inert` is what makes the veiled region true: it takes
 * the whole subtree out of the tab order, refuses clicks, and removes it from the
 * accessibility tree.
 *
 * That last part is the price, and it is why the note is a sibling of the veiled region
 * rather than a layer over it: the note is the one thing in here a screen reader still
 * reaches, so it comes first in reading order, and the card's own heading and
 * description are deliberately left outside the veil at every call site. A reader who
 * cannot see the blur hears the card's name, then hears that it is locked.
 *
 * The hatch on top is `aria-hidden` and `pointer-events-none`: it is the diagonal
 * texture that says "not available" without a word, and it must never become the reason
 * a click missed.
 *
 * ## Using it
 *
 * Wrap the controls, not the card. It works the same on a whole form, on a list, or on
 * one row of a list, and on a non-demonstration account it renders its children and
 * nothing else — no wrapper, no class, no extra element.
 */
export function DemoLock({
  children,
  className,
  noteClassName,
}: {
  children: ReactNode;
  className?: string;
  /**
   * Padding for the marker alone, for the cards that carry their padding on their
   * rows rather than on themselves (`!p-0` plus `px-5` per row, which is how the
   * session list draws its full-width separators). Padding the wrapper instead would
   * inset every row twice over.
   */
  noteClassName?: string;
}) {
  const { user } = useAuth();
  const { t } = useTranslation('common');
  if (!user?.isDemo) return <>{children}</>;
  return (
    <div className={className}>
      {/*
        A chip and not a paragraph, because the settings screens carry thirteen of these
        and thirteen sentences would be an essay: at this length it reads as a marker on
        the thing it marks, the way the "désactivée" badge beside the second factor does.
        It is ordinary ink on an ordinary ground — `--ink-faint` on `--surface-2`, which
        `inkOnGrounds.test.ts` holds over 4.5:1 in all twenty-four palettes — because it
        is the one thing here that has to be read.

        `status` and not `alert`: it is the state of the card the reader has just arrived
        on, not the answer to anything they did. It is also the only thing in here an
        assistive technology still reaches, `inert` having taken the rest, which is why
        it comes before the veil rather than sitting on top of it.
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
          `inert` is spelled as the React 19 boolean prop, which lands as the attribute.
          Do not swap it for `aria-disabled` or a `pointer-events-none` class: neither
          takes a field out of the tab order, and the tab order is the whole point.

          The veiled text is deliberately under the 4.5:1 an ordinary label owes: it is
          the silhouette of a control nobody may use, and the marker above carries the
          meaning. A contrast sweep will name these regions; that is the treatment
          working, not a defect to repair by lifting the opacity.
        */}
        <div inert className="select-none opacity-70 blur-[1.2px]">
          {children}
        </div>
        <div aria-hidden className="demo-lock-hatch pointer-events-none absolute inset-0" />
      </div>
    </div>
  );
}
