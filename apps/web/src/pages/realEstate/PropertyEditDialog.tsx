import { useId, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { openingDateWord, REAL_ESTATE_KINDS } from '@badlen/shared';
import { ApiError } from '../../lib/api';
import { countInput, decimalInput, decimalNumber } from '../../lib/decimal';
import { activeLocale } from '../../lib/format';
import { dateRefusal, type DateRefusal } from '../../lib/date';
import { openingDateProblem } from '../../lib/openingDate';
import { Button, DateField, DialogShell, Refusal, Select, TextField } from '../../components/ui';
import { IconClose } from '../../components/icons';
import { useRefusalFocus } from '../../lib/useRefusalFocus';
import { type PropertyRow, type RealEstateDetails } from '../../lib/realEstate';
import {
  buildPropertyDetails,
  PropertySheet,
  readPropertySheet,
  unreadableSheetField,
} from './propertySheet';
import {
  type Created,
  saveProperty,
  stateOpeningBalance,
  type UnstatedOpeningBalance,
} from './saveProperty';

// Edit dialog: property fields + value, the extended sheet, and the linked loan's
// terms when there is one. Also the create form, which the "add" hub renders inline.
export function PropertyEditDialog({
  property: p,
  onClose,
  onSaved,
  inline = false,
  presetKind,
}: {
  property: PropertyRow | null;
  onClose: () => void;
  onSaved: () => void;
  // When inline, render as a full-width form (used by the "add" hub sub-page)
  // instead of a centered modal over a backdrop.
  inline?: boolean;
  // Preselect the kind on create (e.g. 'scpi' for the SCPI sub-page).
  presetKind?: string;
}) {
  const { t } = useTranslation('realEstate');
  const titleId = useId();
  const { t: tWealth } = useTranslation('wealth');
  const { t: tCommon } = useTranslation('common');
  const isCreate = p === null;
  const isScpi = (p?.kind ?? presetKind) === 'scpi';
  const [name, setName] = useState(p?.name ?? '');
  const [institution, setInstitution] = useState(p?.institution ?? '');
  const [kind, setKind] = useState(p?.kind ?? presetKind ?? '');
  const [value, setValue] = useState(p ? String(p.value) : '');
  const opened = useTypedDate(p?.openedAt ?? '');
  const [area, setArea] = useState(p?.areaSqm != null ? String(p.areaSqm) : '');
  const [builtYear, setBuiltYear] = useState(p?.builtYear != null ? String(p.builtYear) : '');
  const [address, setAddress] = useState(p?.address ?? '');
  const [principal, setPrincipal] = useState(p?.loan ? String(p.loan.originalPrincipal) : '');
  const [rate, setRate] = useState(p?.loan ? String(p.loan.ratePct) : '');
  // `?? ''` on both, because a loan the reader left incomplete is a loan this dialog
  // still opens: `String(null)` put the word "null" in the term field.
  const [term, setTerm] = useState(p?.loan?.termMonths != null ? String(p.loan.termMonths) : '');
  const loanStart = useTypedDate(p?.loan?.startDate ?? '');
  const [error, setError] = useState<string | null>(null);
  const [unstated, setUnstated] = useState<UnstatedOpeningBalance | null>(null);
  // Kept across presses: a creation refused half way resumes on what it wrote.
  const created = useRef<Created>({});
  const dateLabel = (type: string) =>
    tWealth(`accounts.settings.dates.${openingDateWord(type)}.label`);

  // Extended real-estate sheet, stored in Account.details (JSON).
  const [sheet, setSheet] = useState(() =>
    readPropertySheet((p?.details as RealEstateDetails | null) ?? null),
  );
  const patchSheet = (patch: Partial<typeof sheet>) => setSheet((s) => ({ ...s, ...patch }));

  /**
   * The save, and, once it has half landed, the one step it left undone.
   *
   * A resolved save is not always a finished one: `saveProperty` answers the loan whose
   * first balance it could not state. The screen is refreshed either way, because those
   * accounts exist, and pressing again replays that step alone: saving again would create
   * a second property.
   */
  const [form, refused] = useRefusalFocus();
  const mut = useMutation({
    mutationFn: () => {
      if (unstated) return stateOpeningBalance(unstated);
      return saveProperty(
        p,
        {
          name,
          institution,
          kind,
          value,
          openedAt: opened.day,
          area,
          builtYear,
          address,
          details: buildPropertyDetails(sheet),
          isScpi,
          loan: { principal, rate, term, start: loanStart.day },
          // The reader never typed it, so it is cut to the route's 80 rather than refused.
          loanName: Array.from(t('create.loanName', { name })).slice(0, 80).join(''),
        },
        created.current,
      );
    },
    onSuccess: (left) => {
      onSaved();
      setUnstated(left);
      if (!left) onClose();
    },
    onError: (e) => {
      if (created.current.propertyId) onSaved();
      setError(e instanceof ApiError ? e.message : String(e));
      refused();
    },
  });

  /**
   * The two dates this form writes, checked before the first request goes out.
   *
   * Not left to the route, although the route refuses them too: this form writes the loan
   * and then the property, so a mistyped year on the acquisition date answered a 400 over
   * a loan already saved and its balance already recomputed, an error above two writes
   * that did land. Asked here, nothing is written at all. The rules are the card's, from
   * the same function, so no reader meets two different answers depending on the screen
   * they came in by: the day has to exist, and the walls have no tomorrow while a first
   * instalment does.
   *
   * The half-typed day is asked first, and it is the one this form used to get wrong: a
   * date it cannot read is empty to the field, and an empty date is sent as an erasure of
   * the column. A reader stepping into "Début du prêt" to check their day, leaving
   * "15/01" behind and pressing Enregistrer therefore wiped the loan's start, the whole
   * schedule of the real-estate page with it, and read a successful save. So an unreadable entry
   * is refused, while a field left blank goes on being what it has always been here: the
   * way to take a date back.
   *
   * The refusal names the field, because this form has two of them and the reader cannot
   * be left to guess which one is being talked about, and it names it with the word
   * that field's own label is drawn from, so the sentence cannot come to disagree with
   * the heading above the box it points at.
   *
   * The loan's start is only asked when a loan will actually be written, which is the
   * condition `saveProperty` itself reads: no principal and the whole loan block is
   * skipped, so that date was never going to be sent. Asked unconditionally, a reader who
   * opened "Début du prêt" out of curiosity on the creation form and then gave the loan up
   * could no longer save a property at all. Both refusals are asked of the same list, so
   * neither can come to hold a date the other lets through.
   */
  const refuse = (sentence: string) => {
    setError(sentence);
    refused();
  };
  const submit = () => {
    setError(null);
    if (unstated) return mut.mutate();
    // Refused before the first write: this form writes the loan, then the property, then
    // its value, and a figure the route would refuse last answers over two writes landed.
    const sheetField = unreadableSheetField(sheet);
    const unreadable = [
      { label: t('edit.value'), value: decimalNumber(value, activeLocale()), count: false },
      { label: t('form.area'), value: countInput(area), count: true },
      { label: t('form.builtYear'), value: countInput(builtYear), count: true },
      ...(sheetField ? [{ label: t(`sheet.${sheetField.key}`), value: NaN, ...sheetField }] : []),
      { label: t('edit.principal'), value: decimalNumber(principal, activeLocale()), count: false },
      { label: t('edit.rate'), value: decimalNumber(rate, activeLocale()), count: false },
      { label: t('edit.term'), value: countInput(term), count: true },
    ].find((f) => Number.isNaN(f.value));
    if (unreadable) {
      const sentence = unreadable.count ? 'common:field.notACount' : 'common:field.notANumber';
      return refuse(t(sentence, { field: unreadable.label }));
    }
    const writesALoan = Boolean(p?.loan) || decimalInput(principal, activeLocale()) !== undefined;
    const asked: [string, { day: string; refusal: DateRefusal | undefined }][] = [
      ['real_estate', opened],
    ];
    if (writesALoan) asked.push(['loan', loanStart]);

    for (const [type, entry] of asked) {
      if (!entry.refusal) continue;
      const sentence =
        entry.refusal === 'noSuchDay'
          ? 'accounts.settings.openedAtNotADay'
          : 'accounts.settings.openedAtEmptyField';
      return refuse(tWealth(sentence, { date: dateLabel(type) }));
    }
    for (const [type, entry] of asked) {
      const problem = entry.day ? openingDateProblem(type, entry.day) : null;
      if (problem) return refuse(tWealth(problem, { date: dateLabel(type) }));
    }
    mut.mutate();
  };

  const actions = (
    <div className="dialog-actions mt-5 flex justify-end gap-3">
      <Button variant="outline" onClick={onClose} disabled={mut.isPending}>
        {unstated ? t('edit.close') : t('edit.cancel')}
      </Button>
      <Button type="submit" busy={mut.isPending}>
        {mut.isPending ? t('edit.saving') : unstated ? t('edit.retry') : t('edit.save')}
      </Button>
    </div>
  );

  // The fields are gone once the property is written: they would no longer be sent, and a
  // box still offering to correct the name over a saved property says so.
  const fields = unstated ? (
    <>
      <p role="alert" className="measure-line text-sm text-negative">
        {t('create.openingBalanceUnstated')}
      </p>
      {actions}
    </>
  ) : (
    <>
      {isCreate && <p className="mb-3 text-xs text-ink-faint">{t('create.requiredNote')}</p>}
      <div className="flex flex-col gap-3">
        <TextField
          id="pe-name"
          label={`${t('edit.name')} *`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
        <TextField
          id="pe-inst"
          label={t('edit.institution')}
          value={institution}
          onChange={(e) => setInstitution(e.target.value)}
        />
        {!isScpi && (
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-ink-soft">{t('form.kind')}</span>
            <Select
              fullWidth
              value={kind}
              onChange={setKind}
              ariaLabel={t('form.kind')}
              options={[
                { value: '', label: t('form.kindNone') },
                ...REAL_ESTATE_KINDS.map((k) => ({ value: k, label: t(`kind.${k}`) })),
              ]}
            />
          </label>
        )}
        <TextField
          id="pe-value"
          inputMode="decimal"
          label={t('edit.value')}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <DateField
          id="pe-opened"
          label={dateLabel('real_estate')}
          value={opened.day}
          onChange={opened.onChange}
        />
        {!isScpi && (
          <PropertySheet
            sheet={sheet}
            onChange={patchSheet}
            address={address}
            onAddressChange={setAddress}
            area={area}
            onAreaChange={setArea}
            builtYear={builtYear}
            onBuiltYearChange={setBuiltYear}
          />
        )}

        {(isCreate || p?.loan) && (
          <div className="mt-1 flex flex-col gap-3 border-t border-line pt-4">
            <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">
              {t('edit.loanTitle')}
              {isCreate && (
                <span className="ml-2 lowercase text-ink-faint">{t('create.loanOptional')}</span>
              )}
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <TextField
                id="pe-principal"
                inputMode="decimal"
                label={t('edit.principal')}
                value={principal}
                onChange={(e) => setPrincipal(e.target.value)}
              />
              <TextField
                id="pe-rate"
                inputMode="decimal"
                label={t('edit.rate')}
                value={rate}
                onChange={(e) => setRate(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <TextField
                id="pe-term"
                inputMode="numeric"
                label={t('edit.term')}
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
              <DateField
                id="pe-start"
                label={dateLabel('loan')}
                value={loanStart.day}
                onChange={loanStart.onChange}
              />
            </div>
          </div>
        )}
      </div>
      {error && <Refusal className="mt-3">{error}</Refusal>}
      {actions}
    </>
  );
  const body = (
    <form
      ref={form}
      onSubmit={(e) => {
        e.preventDefault();
        if (!mut.isPending) submit();
      }}
    >
      {fields}
    </form>
  );

  // Inline: full-width form inside the "add" hub sub-page (no backdrop/title chrome).
  if (inline) {
    return (
      <div className="w-full max-w-3xl rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]">
        {body}
      </div>
    );
  }

  return (
    <DialogShell onClose={onClose} aria-labelledby={titleId}>
      <div className="w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]">
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 id={titleId} className="font-display text-lg tracking-tight">
            {isCreate ? t('create.title') : t('edit.title')}
          </h2>
          <button
            type="button"
            data-dismiss
            aria-label={tCommon('close')}
            className="-mr-1 inline-flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] p-1 text-ink-faint hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9 pointer-coarse:min-w-9"
          >
            <IconClose width={18} height={18} />
          </button>
        </div>
        {body}
      </div>
    </DialogShell>
  );
}

/**
 * One date of this dialog: the day it reads, and what is wrong with the text when it reads
 * none.
 *
 * The distinction is the whole point, because this form sends an empty date as an order
 * to erase the column. `DateField` answers `''` both for a field left blank and for one
 * still being typed, so the two gestures arrived here as one and the second erased.
 */
function useTypedDate(initial: string) {
  const [day, setDay] = useState(initial);
  const [refusal, setRefusal] = useState<DateRefusal | undefined>(undefined);
  return {
    day,
    refusal,
    onChange: (iso: string, typed: string) => {
      setDay(iso);
      setRefusal(iso === '' && typed.trim() !== '' ? dateRefusal(typed) : undefined);
    },
  };
}
