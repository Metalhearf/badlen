import { useRef, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { multiplyToCents, openingDateWord } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { decimalInput, decimalNumber, optionalDecimalInput } from '../../lib/decimal';
import { activeLocale } from '../../lib/format';
import { Button, Card, DateField, Select, TextField } from '../ui';
import { ACCOUNTS_PATH } from '../../lib/wealthAddress';

// Stored `details.category` values, not identifiers: they live in the database.
const OBJECT_CATEGORIES = ['metaux', 'montres', 'art', 'collection', 'vehicule', 'autre'];

/** Add a physical/collectible asset (gold, watches, cards...) as a manual account.
 * Value = quantity x estimated unit value, entered by hand and revised any time. */
export function AddObjectCard({
  onDone,
  presetCategory,
}: {
  onDone: () => void;
  presetCategory?: string;
}) {
  const { t } = useTranslation('wealth');
  const form = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState(presetCategory ?? 'metaux');
  const [purchaseDate, setPurchaseDate] = useState('');
  // Same answer the ETF and crypto forms already give: the thing just created, named.
  const [added, setAdded] = useState<string | null>(null);
  // Kept across presses: an object written before its value was refused is finished, not doubled.
  const created = useRef<string | null>(null);
  const mut = useMutation({
    mutationFn: async (body: {
      name: string;
      quantity: string;
      unitValue: string;
      purchasePrice?: string;
      note?: string;
    }) => {
      // The purchase date travels WITH the creation, in the same request as the name and
      // the type. Sent in the PATCH that follows, a mistyped year, 2027 for 2026, was
      // refused by the route over an account that already existed: a nameless coin with
      // no value, no details and no date, and a second attempt left a second one. Nothing
      // exists now when the date is refused.
      //
      // A retry resumes on the account already written, and carries what may have been
      // corrected since: everything after the creation is a rewrite.
      const fields = { name: body.name, ...(purchaseDate ? { openedAt: purchaseDate } : {}) };
      const resumed = created.current !== null;
      created.current ??= (
        await api.post<{ id: string }>('/accounts', { ...fields, type: 'object' })
      ).id;
      const id = created.current;
      await api.patch(`/accounts/${id}`, {
        ...(resumed ? fields : {}),
        details: {
          category,
          quantity: body.quantity,
          unitValue: body.unitValue,
          ...(body.note ? { note: body.note } : {}),
        },
        ...(body.purchasePrice !== undefined ? { costBasis: body.purchasePrice } : {}),
      });
      // The one multiplication the browser does on money: a count of objects times
      // what one is worth. Through floats, 3 x 0,10 is 0,30000000000000004.
      await api.post(`/accounts/${id}/balance`, {
        balance: multiplyToCents(body.quantity, body.unitValue),
      });
      created.current = null;
    },
    onSuccess: (_res, body) => {
      setError(null);
      // Emptied here and not on submit: a refusal, a date the route will not take, a
      // name too long, is met with everything still typed, so the reader corrects the
      // one field instead of filling the form in again.
      form.current?.reset();
      setPurchaseDate('');
      setAdded(body.name);
      onDone();
    },
    onError: (e) => {
      if (created.current) onDone();
      setError(e instanceof ApiError ? e.message : t('common:actionError'));
    },
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setAdded(null);
    const f = new FormData(e.currentTarget);
    // Refused here: three writes follow, and the first creates the account.
    const unreadable = (['quantity', 'unitValue', 'purchasePrice'] as const).find((k) =>
      Number.isNaN(decimalNumber(String(f.get(k) ?? ''), activeLocale())),
    );
    if (unreadable) {
      return setError(t('common:field.notANumber', { field: t(`add.addObject.${unreadable}`) }));
    }
    const purchasePrice = optionalDecimalInput(
      String(f.get('purchasePrice') ?? ''),
      activeLocale(),
    );
    if (purchasePrice !== undefined && !/^\d+(\.\d{1,2})?$/.test(purchasePrice)) {
      const field = t('add.addObject.purchasePrice');
      return setError(t('common:field.notAnAmount', { field }));
    }
    mut.mutate({
      name: String(f.get('name')),
      quantity: decimalInput(String(f.get('quantity') ?? ''), activeLocale()) ?? '1',
      unitValue: decimalInput(String(f.get('unitValue') ?? ''), activeLocale()) ?? '0',
      purchasePrice,
      note: String(f.get('note') ?? '') || undefined,
    });
  }

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">
        {t(`add.tiles.${presetCategory === 'metaux' ? 'metals' : 'exotic'}.title`)}
      </h2>
      <form ref={form} onSubmit={submit} className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField
            id="o-name"
            name="name"
            label={t('add.addObject.name')}
            placeholder={t('add.addObject.namePlaceholder')}
            required
          />
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
              {t('add.addObject.category')}
            </span>
            <Select
              fullWidth
              value={category}
              onChange={setCategory}
              ariaLabel={t('add.addObject.category')}
              options={OBJECT_CATEGORIES.map((c) => ({
                value: c,
                label: t(`add.addObject.cat.${c}`),
              }))}
            />
          </label>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField
            id="o-qty"
            name="quantity"
            inputMode="decimal"
            label={t('add.addObject.quantity')}
            placeholder="1"
            defaultValue="1"
          />
          <TextField
            id="o-unit"
            name="unitValue"
            inputMode="decimal"
            label={t('add.addObject.unitValue')}
            placeholder={t('add.addObject.unitValuePlaceholder')}
            required
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField
            id="o-buy"
            name="purchasePrice"
            inputMode="decimal"
            label={t('add.addObject.purchasePrice')}
            placeholder={t('add.addObject.purchasePricePlaceholder')}
          />
          <DateField
            id="o-date"
            label={t('add.addObject.purchaseDate', {
              date: t(`accounts.settings.dates.${openingDateWord('object')}.label`),
            })}
            value={purchaseDate}
            onChange={setPurchaseDate}
          />
        </div>
        <TextField
          id="o-note"
          name="note"
          label={t('add.addObject.note')}
          placeholder={t('add.addObject.notePlaceholder')}
        />
        {error && (
          <p role="alert" className="text-sm text-negative">
            {error}
          </p>
        )}
        {added && !error && (
          <p role="status" className="text-sm text-brand">
            {t('addManual.added', { name: added })}{' '}
            <Link to={ACCOUNTS_PATH} className="underline">
              {t('addManual.addedLink')}
            </Link>
          </p>
        )}
        <p className="text-xs text-ink-faint">{t('add.addObject.hint')}</p>
        <Button type="submit" busy={mut.isPending} className="mt-1 self-start">
          {t('add.addObject.submit')}
        </Button>
      </form>
    </Card>
  );
}
