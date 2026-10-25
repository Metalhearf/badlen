import { useId, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api, ApiError } from '../../lib/api';
import { formatEur } from '../../lib/format';
import { Money } from '../../lib/privacy';
import { useDialogFocus } from '../../lib/useDialogFocus';
import { useRefusalFocus } from '../../lib/useRefusalFocus';
import { formatQty, type PositionRow } from '../../lib/positions';
import { Button, DialogShell, Refusal, Saved, Select } from '../ui';
import { InfoDot } from '../HoverCard';
import { IconClose } from '../icons';
import { EMPTY_LOT, LotFields, lotBody, type LotDraft, type LotProblem } from '../lotEditing';
import { invalidateLots } from '../../lib/invalidate';
import { qk } from '../../lib/queryKeys';

/** One account of the perimeter that can hold lines, and the form that adds one to it. */
export interface LineHome {
  id: string;
  name: string;
  /** Where a line is created for this account: the form the Lignes tab already links to. */
  path: string;
}

/**
 * Recording a dated order, from the Mouvements tab that lists the orders already there: an
 * order is a movement of the account, and the reader who has just read October's four
 * purchases is the reader who records the fifth.
 *
 * **The line is asked for**, because on this tab an order could be about any of the lines
 * the perimeter holds, and it is a real list rather than a typed name: an order lands on a
 * line that already exists and on no other. Where the perimeter holds none the dialog says
 * so and offers the way to create one, since refusing to open teaches nothing.
 *
 * **What the reader reads back.** The three figures the order decides, what the line
 * holds, what it cost, what it has paid in brokerage, are on screen above the fields,
 * before and after the write, from the `positions` answer `invalidateLots` expires on
 * every save.
 *
 * **The switch of the first lot.** A line whose quantity is the figure somebody typed
 * stops being that the moment it carries one order, and it is said here at the moment it
 * is about to happen, or a reader watches the quantity change with nothing to attribute it
 * to.
 *
 * The five boxes, what they refuse and what a write invalidates all come from `lotEditing`,
 * which the correction of an order on this same tab reads too.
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
   * True while the lines are still on the wire, told apart from having none: "this compte
   * carries no line" on a compte that carries twelve is a sentence the reader would act on.
   */
  loading: boolean;
  /**
   * True when the perimeter spans several accounts, where the security alone does not tell
   * two rows apart. False on one compte, where it would be one word repeated down the list.
   */
  namesAccount: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();
  const titleId = useId();
  const [chosen, setChosen] = useState('');
  const [lineError, setLineError] = useState<string | null>(null);
  const [draft, setDraft] = useState<LotDraft>(EMPTY_LOT);
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<LotProblem | null>(null);
  const [form, refused] = useRefusalFocus();
  const [saved, setSaved] = useState(false);

  // Found back in the current answer rather than captured when the reader picked it: every
  // save expires that answer, and the figures below are the ones the save just moved. Only
  // a lone line goes without saying: the first of several is a guess.
  const line = lines.find((it) => it.id === chosen) ?? (lines.length === 1 ? lines[0]! : null);

  const write = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, string | null> }) =>
      api.post(`/positions/${id}/lots`, body),
    onSuccess: async (_data, { id }) => {
      // Emptied, and the line kept: a reader filing a statement enters several orders on
      // the same security one after another, and re-picking it each time would be a
      // control to fight rather than a form to fill.
      setDraft(EMPTY_LOT);
      invalidateLots(qc, id);
      // The sentence names the quantity the line now holds, which only the refreshed
      // answer knows: the button stays busy until it lands.
      await qc.refetchQueries(
        { queryKey: qk.positions(), type: 'active' },
        { cancelRefetch: false },
      );
      setSaved(true);
    },
    onError: (e) => {
      setError(e instanceof ApiError ? e.message : t('common:actionError'));
      refused();
    },
  });

  const submit = () => {
    setError(null);
    setSaved(false);
    if (!line) {
      setLineError(t('common:field.notChosen', { field: t('accounts.movements.order.line') }));
      return refused();
    }
    const checked = lotBody(draft);
    if ('problem' in checked) {
      setProblem(checked.problem);
      return refused();
    }
    setProblem(null);
    write.mutate({ id: line.id, body: checked.body });
  };

  const panel = useDialogFocus<HTMLDivElement>(onClose);
  return (
    <DialogShell onClose={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-lg tracking-tight">
              {t('accounts.movements.order.title')}
            </h2>
            <p className="mt-1 text-sm text-ink-soft">{t('accounts.movements.order.hint')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common:close')}
            className="-mr-1 inline-flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] p-1 text-ink-faint hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9 pointer-coarse:min-w-9"
          >
            <IconClose width={18} height={18} />
          </button>
        </div>

        {lines.length === 0 && loading ? (
          <p className="mt-4 text-sm text-ink-faint">{t('loading')}</p>
        ) : lines.length === 0 ? (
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
                    className="inline-flex items-center rounded-[var(--radius-sm)] text-sm font-medium text-brand hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:min-h-9"
                  >
                    {t('accounts.movements.order.addLineTo', { account: home.name })}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <form
            ref={form}
            onSubmit={(e) => {
              e.preventDefault();
              if (!write.isPending) submit();
            }}
          >
            <div className="mt-4">
              <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('accounts.movements.order.line')}
              </span>
              <Select
                fullWidth
                ariaLabel={t('accounts.movements.order.line')}
                value={line?.id ?? ''}
                placeholder={t('common:field.choose')}
                error={lineError}
                onChange={(id) => {
                  setChosen(id);
                  setLineError(null);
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
            {line && (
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
            )}

            {/* The switch, said before it happens and only while it is still ahead: once
                the lots decide, the strip above is already reading their answer. */}
            {line && !line.quantityFromLots && (
              <p className="mt-3 flex items-baseline gap-1 rounded-[var(--radius-sm)] border border-line px-3 py-2 text-xs text-ink-soft">
                {t('positions.lotEdit.firstLotSwitch', { quantity: formatQty(line.quantity) })}
                <InfoDot text={t('positions.lotEdit.firstLotSwitchWhy')} />
              </p>
            )}

            {/* A fieldset, so the Quantité of the order is not the Quantité of the line
                for a reader who hears the dialog rather than sees the two headings. */}
            <fieldset className="mt-4">
              <legend className="text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('accounts.movements.order.fields')}
              </legend>
              <div className="mt-2">
                <LotFields
                  draft={draft}
                  onChange={setDraft}
                  idPrefix="lot-add"
                  problem={problem ?? undefined}
                />
              </div>
            </fieldset>

            {error && <Refusal className="mt-3">{error}</Refusal>}
            {saved && !error && line && (
              <Saved className="mt-3">
                {t('accounts.movements.order.saved', {
                  count: Number(line.quantity),
                  quantity: formatQty(line.quantity),
                })}
              </Saved>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              {/* Close and not Cancel: it undoes nothing, and the orders already recorded
                  in this dialog stay recorded. */}
              <Button variant="outline" onClick={onClose} disabled={write.isPending}>
                {t('common:close')}
              </Button>
              <Button type="submit" busy={write.isPending}>
                {t('accounts.movements.order.save')}
              </Button>
            </div>
          </form>
        )}
      </div>
    </DialogShell>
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
