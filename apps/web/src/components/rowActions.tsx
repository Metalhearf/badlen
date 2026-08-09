import type { MouseEvent, ReactNode } from 'react';

/**
 * One gesture on one row, drawn as an icon.
 *
 * The shape this app gives a row action, in one place: a 16 px glyph, the surface it
 * lifts onto under the pointer, and 44 square wherever a thumb is the pointer. It was
 * written out by hand in each list before, and the copies drifted: the movements of a
 * compte had pencils while the balance history beside them still spelt "Corriger" out,
 * which is what a reader reported. A fourth copy would be a fourth chance to drift.
 *
 * `label` is what a screen reader announces, and it names the row rather than only the
 * gesture: ten identical "Corriger" buttons down a list name nothing to tell them apart.
 * `title` keeps the short word for the pointer, which reads it beside the icon it
 * belongs to.
 *
 * `hoverFill` exists because the hover surface has to differ from the row's own. A list
 * whose rows are already `surface-2` lifts its buttons onto `surface`, or the hover
 * lands on the colour that is there and shows nothing.
 */
export function RowIconButton({
  label,
  title,
  onClick,
  disabled,
  danger,
  hoverFill = 'surface-2',
  children,
}: {
  /** Named after the row, for a reader who hears the list rather than sees it. */
  label: string;
  /** The short word, for the pointer. Defaults to `label` when the two are the same. */
  title?: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  /** Turns the glyph red under the pointer: this one destroys something. */
  danger?: boolean;
  /** The surface the button lifts onto, which must not be the row's own. */
  hoverFill?: 'surface' | 'surface-2';
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={title ?? label}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center justify-center rounded p-2 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-ink-soft transition-colors disabled:opacity-40 ${
        hoverFill === 'surface' ? 'hover:bg-surface' : 'hover:bg-surface-2'
      } ${danger ? 'hover:text-negative' : 'hover:text-ink'}`}
    >
      {children}
    </button>
  );
}
