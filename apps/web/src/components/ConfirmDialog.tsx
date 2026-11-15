import { useId } from 'react';
import { Button, DialogShell } from './ui';

/**
 * A question asked before something is lost: a goal, the cushion, or a form's typing.
 *
 * Both deletions (the cushion, a goal) say the same two things, so they share a dialog:
 * what goes, and what does not. "Your accounts and their balances do not move" is the
 * half that matters, since a reader who links their Livret A to a goal has every reason
 * to wonder whether deleting the goal takes the livret with it.
 */
export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  cancelLabel,
  busy,
  danger = true,
  onConfirm,
  onCancel,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  busy: boolean;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  return (
    <DialogShell onClose={onCancel} aria-labelledby={titleId}>
      <div className="w-full max-w-sm rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]">
        <h2 id={titleId} className="font-display text-lg tracking-tight">
          {title}
        </h2>
        <p className="mt-2 text-sm text-ink-soft">{body}</p>
        <div className="dialog-actions mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button
            variant="outline"
            className={danger ? 'text-negative hover:bg-surface-2' : undefined}
            onClick={onConfirm}
            busy={busy}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </DialogShell>
  );
}
