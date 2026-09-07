import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { multiplyToCents } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { decimalInput, optionalDecimalInput } from '../../lib/decimal';
import { Button, Card, DateField, Select, TextField } from '../ui';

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
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState(presetCategory ?? 'metaux');
  const [purchaseDate, setPurchaseDate] = useState('');
  // Same answer the ETF and crypto forms already give: the thing just created, named.
  const [added, setAdded] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async (body: {
      name: string;
      quantity: string;
      unitValue: string;
      purchasePrice?: string;
      note?: string;
    }) => {
      const account = await api.post<{ id: string }>('/accounts', {
        name: body.name,
        type: 'object',
      });
      await api.patch(`/accounts/${account.id}`, {
        details: {
          category,
          quantity: body.quantity,
          unitValue: body.unitValue,
          ...(body.note ? { note: body.note } : {}),
        },
        ...(body.purchasePrice !== undefined ? { costBasis: body.purchasePrice } : {}),
        ...(purchaseDate ? { openedAt: purchaseDate } : {}),
      });
      // The one multiplication the browser does on money: a count of objects times
      // what one is worth. Through floats, 3 x 0,10 is 0,30000000000000004.
      await api.post(`/accounts/${account.id}/balance`, {
        balance: multiplyToCents(body.quantity, body.unitValue),
      });
    },
    onSuccess: (_res, body) => {
      setError(null);
      setPurchaseDate('');
      setAdded(body.name);
      onDone();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setAdded(null);
    const f = new FormData(e.currentTarget);
    mut.mutate({
      name: String(f.get('name')),
      quantity: decimalInput(String(f.get('quantity') ?? '')) ?? '1',
      unitValue: decimalInput(String(f.get('unitValue') ?? '')) ?? '0',
      purchasePrice: optionalDecimalInput(String(f.get('purchasePrice') ?? '')),
      note: String(f.get('note') ?? '') || undefined,
    });
    e.currentTarget.reset();
  }

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">
        {t(`add.tiles.${presetCategory === 'metaux' ? 'metals' : 'exotic'}.title`)}
      </h2>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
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
              options={OBJECT_CATEGORIES.map((c) => ({
                value: c,
                label: t(`add.addObject.cat.${c}`),
              }))}
            />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <TextField
            id="o-qty"
            name="quantity"
            type="number"
            step="any"
            label={t('add.addObject.quantity')}
            placeholder="1"
            defaultValue="1"
          />
          <TextField
            id="o-unit"
            name="unitValue"
            type="number"
            step="0.01"
            label={t('add.addObject.unitValue')}
            placeholder={t('add.addObject.unitValuePlaceholder')}
            required
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <TextField
            id="o-buy"
            name="purchasePrice"
            type="number"
            step="0.01"
            label={t('add.addObject.purchasePrice')}
            placeholder="0.00"
          />
          <DateField
            id="o-date"
            label={t('add.addObject.purchaseDate')}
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
            <Link to="/patrimoine" className="underline">
              {t('addManual.addedLink')}
            </Link>
          </p>
        )}
        <p className="text-xs text-ink-faint">{t('add.addObject.hint')}</p>
        <Button type="submit" disabled={mut.isPending} className="mt-1 self-start">
          {t('add.addObject.submit')}
        </Button>
      </form>
    </Card>
  );
}
