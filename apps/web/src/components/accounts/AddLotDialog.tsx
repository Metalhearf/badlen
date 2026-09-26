import { useId, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api, ApiError } from '../../lib/api';
import { formatEur } from '../../lib/format';
import { Money } from '../../lib/privacy';
import { useDialogFocus } from '../../lib/useDialogFocus';
import { formatQty, type PositionRow } from '../../lib/positions';
import { Button, Select } from '../ui';
import { EMPTY_LOT, LotFields, lotBody, type LotDraft } from '../lotEditing';
import { invalidateLots } from '../../lib/invalidate';

/** One account of the perimeter that can hold lines, and the form that adds one to it. */
export interface LineHome {
  id: string;
  name: string;
  /** Where a line is created for this account: the form the Lignes tab already links to. */
  path: string;
}

/**
 * Recording a dated order, from the Mouvements tab that lists the orders already there.
 *
 * **Why here.** An order is a movement of the account, and this is the tab of movements:
 * the reader who has just read October's four purchases is the reader who records the
 * fifth. Until this dialog existed the only place in the product that created one was the
 * thread of lots inside a line's panel, which meant recording a purchase started by
 * opening the security it was a purchase of; the panel is now what a line *is* and no
 * longer what was done to it.
 *
 * **The line is asked for, because here it is not known.** In the panel the line was the
 * thing on screen. On this tab an order could be about any of the lines the perimeter
 * holds, so the first control is that choice, and it is a real list rather than a typed
 * name: an order lands on a line that already exists and on no other. When the perimeter
 * holds none, the list would be empty and the dialog says so instead, with the way to
 * create the line -- one link per account that can hold one, which is the same form the
 * Lignes tab links to. Refusing to open at all was the other option and it teaches
 * nothing: a reader on the Mouvements tab of an empty PEA has to learn that an order
 * dates onto a line, not that the tab is broken.
 *
 * **What the reader reads back.** The three figures the order decides -- what the line
 * holds, what it cost, what it has paid in brokerage -- are on screen above the fields,
 * before and after the write. The thread of lots gave that for free by standing under the
 * three of them; a creation that showed nothing would be the one thing this move could
 * lose, since the whole point of a dated order is those three figures. They come from the
 * `positions` answer this dialog is handed, which `invalidateLots` expires on every save,
 * so the strip is what changed and not what was fetched when the dialog opened.
 *
 * **The switch of the first lot.** A line whose quantity is still the figure somebody
 * typed stops being that the moment it carries one order: the lots answer from then on.
 * Said here, at the moment it is about to happen, exactly as the panel said it -- the same
 * sentence, because it is the same fact -- or a reader watches the quantity of their line
 * change and has nothing to attribute it to.
 *
 * The five boxes, what they refuse and what a write invalidates all come from
 * `lotEditing`, which the correction of an order on this same tab reads too: two ideas of
 * what a quantity may be would be two chances to disagree about the eighth decimal of a
 * crypto holding.
 */
export function AddLotDialog({
  lines,
  homes,
  loading,
  namesAccount,
  onClose,
}: {
  /** The lines of this perimeter, in the order the positions route answered them. */
  lines: PositionRow[];
  /** Where to go to create a line, for a perimeter that holds none yet. */
  homes: LineHome[];
  /**
   * True while the lines are still on the wire. Told apart from having none, because the
   * two say opposite things: "this compte carries no line" on a compte that carries twelve
   * is a sentence the reader would act on.
   */
  loading: boolean;
  /**
   * True when the perimeter spans several accounts, which is a category: the security
   * alone does not tell two rows apart there. False on one compte, where naming it in
   * every option would be one word repeated down the list.
   */
  namesAccount: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();
  const titleId = useId();
  const [chosen, setChosen] = useState(lines[0]?.id ?? '');
  const [draft, setDraft] = useState<LotDraft>(EMPTY_LOT);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // The line the reader picked, found back in the current answer rather than captured when
  // they picked it: every save expires that answer, and the three figures below are the
  // ones the save has just moved. A line deleted from another screen falls back to the
  // first, so the dialog is never pointing at a row that is gone.
  const line = lines.find((it) => it.id === chosen) ?? lines[0] ?? null;

  const write = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, string | null> }) =>
      api.post(`/positions/${id}/lots`, body),
    onSuccess: (_data, { id }) => {
      setSaved(true);
      // Emptied, and the line kept: a reader filing a statement enters several orders on
      // the same security one after another, and re-picking it each time would be a
      // control to fight rather than a form to fill.
      setDraft(EMPTY_LOT);
      invalidateLots(qc, id);
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  const submit = () => {
    setError(null);
    setSaved(false);
    if (!line) return;
    const checked = lotBody(draft);
    if ('problem' in checked) return setError(t(`positions.lotEdit.${checked.problem}`));
    write.mutate({ id: line.id, body: checked.body });
  };

  const panel = useDialogFocus<HTMLDivElement>(onClose);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="font-display text-lg tracking-tight">
          {t('accounts.movements.order.title')}
        </h2>
        <p className="mt-1 text-sm text-ink-soft">{t('accounts.movements.order.hint')}</p>

        {line === null && loading ? (
          <p className="mt-4 text-sm text-ink-faint">{t('loading')}</p>
        ) : line === null ? (
          /* Nothing to date an order onto. The sentence says why, and the links are the
             way out of it: the form each of them opens is the one the Lignes tab of that
             account already ends on, so there is one place lines are created. */
          <div className="mt-4">
            <p className="text-sm text-ink-soft">{t('accounts.movements.order.noLine')}</p>
            <ul className="mt-3 flex flex-col gap-1.5">
              {homes.map((home) => (
                <li key={home.id}>
                  <Link
                    to={home.path}
                    className="inline-flex items-center rounded-[var(--radius-sm)] text-sm font-medium text-brand hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:min-h-11"
                  >
                    {t('accounts.movements.order.addLineTo', { account: home.name })}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <>
            <div className="mt-4">
              <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('accounts.movements.order.line')}
              </span>
              <Select
                fullWidth
                ariaLabel={t('accounts.movements.order.line')}
                value={line.id}
                onChange={(id) => {
                  setChosen(id);
                  setError(null);
                  setSaved(false);
                }}
                options={lines.map((it) => ({
                  value: it.id,
                  label: namesAccount
                    ? t('accounts.movements.order.lineIn', {
                        name: it.name,
                        account: it.accountName,
                      })
                    : it.name,
                }))}
              />
            </div>

            {/* What the order decides, read back off the line it lands on. Three figures
                and where each of them stands today, so an order recorded here is read in
                its consequences and not only in its own five boxes. */}
            <section className="mt-4 rounded-[var(--radius-sm)] border border-line bg-surface-2 px-3.5 py-3">
              <h3 className="text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('accounts.movements.order.state')}
              </h3>
              <dl className="mt-2 grid grid-cols-3 gap-3 max-sm:grid-cols-1">
                <Held label={t('positions.repair.quantity')} value={formatQty(line.quantity)} />
                <Held
                  label={t('positions.repair.costBasis')}
                  value={line.costBasis === null ? '—' : formatEur(line.costBasis)}
                  money={line.costBasis !== null}
                />
                <Held
                  label={t('positions.repair.feesTotal')}
                  value={line.feesTotal === null ? '—' : formatEur(line.feesTotal)}
                  money={line.feesTotal !== null}
                />
              </dl>
            </section>

            {/* The switch, said before it happens and only while it is still ahead: once
                the lots decide, the strip above is already reading their answer. */}
            {!line.quantityFromLots && (
              <p className="mt-3 rounded-[var(--radius-sm)] border border-line px-3 py-2 text-xs text-ink-soft">
                {t('positions.lotEdit.firstLotSwitch', { quantity: formatQty(line.quantity) })}
              </p>
            )}

            {/* A fieldset, so the Quantité of the order is not the Quantité of the line
                for a reader who hears the dialog rather than sees the two headings. */}
            <fieldset className="mt-4">
              <legend className="text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('accounts.movements.order.fields')}
              </legend>
              <div className="mt-2">
                <LotFields draft={draft} onChange={setDraft} idPrefix="lot-add" />
              </div>
            </fieldset>

            {error && (
              <p role="alert" className="mt-3 text-sm text-negative">
                {error}
              </p>
            )}
            {saved && !error && (
              <p role="status" className="mt-3 text-sm text-positive">
                {t('accounts.movements.order.saved')}
              </p>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <Button variant="outline" onClick={onClose} disabled={write.isPending}>
                {t('cancel')}
              </Button>
              <Button onClick={submit} disabled={write.isPending}>
                {t('accounts.movements.order.save')}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** One of the three figures an order decides, as it stands on the line right now. */
function Held({ label, value, money }: { label: string; value: string; money?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-ink-faint">{label}</dt>
      <dd className="tnum text-sm">{money ? <Money>{value}</Money> : value}</dd>
    </div>
  );
}
