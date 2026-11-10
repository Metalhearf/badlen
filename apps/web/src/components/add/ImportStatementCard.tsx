import { useRef, useState, type ChangeEvent, type DragEvent, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import {
  accountCategoryOf,
  STATEMENT_MAX_BYTES,
  type StatementFormat,
  type StatementTemplate,
} from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import type { AccountRow } from '../../lib/accounts';
import { formatEur } from '../../lib/format';
import { formatDate } from '../../lib/preferences';
import { Money } from '../../lib/privacy';
import { invalidateAccount, invalidateOperation } from '../../lib/invalidate';
import { qk } from '../../lib/queryKeys';
import { accountTabPath } from '../../lib/wealthScreen';
import { Button, Card, Loading, PendingRows, Refusal, Saved, Select, Switch } from '../ui';
import { IconFileUp } from '../icons';
import { NoTargetNotice, TargetAccountField } from './targetAccount';

interface PreviewLine {
  date: string;
  amount: string;
  label: string;
  isDuplicate: boolean;
  isDeleted: boolean;
}

/** What `POST /import/statement/preview` answers: the file as read, and the dry run of it. */
interface Preview {
  format: StatementFormat;
  columns: string[] | null;
  template: StatementTemplate | null;
  dateOrder: DateOrder | null;
  /** False when no date in the file says whether the day comes before the month. */
  dateOrderSettled: boolean;
  decimalSettled: boolean;
  unread: number;
  unreadNamed: string[];
  total: number;
  new: number;
  duplicates: number;
  deleted: number;
  range: { from: string | null; to: string | null };
  /** The statement starts on or before the newest operation the account holds. */
  overlap: boolean;
  relabeled: number;
  lines: PreviewLine[];
}

interface Imported {
  imported: number;
  categorized: number;
  duplicates: number;
  deleted: number;
  unread: number;
}

const MAX_MB = STATEMENT_MAX_BYTES / 1024 / 1024;
const DELIMITERS = { ';': 'semicolon', ',': 'comma', '\t': 'tab', '|': 'bar' } as const;
const ORDERS = ['dmy', 'mdy', 'ymd'] as const;
type DateOrder = StatementTemplate['dateOrder'];

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? '');
    reader.onerror = () => reject(reader.error ?? new Error('read'));
    reader.readAsDataURL(file);
  });
}

/**
 * A bank's statement file into one account: read by the API, shown line by line with what
 * the account already holds, and written only on the reader's say-so.
 */
export function ImportStatementCard({
  accounts,
  presetAccountId,
}: {
  /** Undefined while the account list is still on the wire, never an empty one. */
  accounts: AccountRow[] | undefined;
  presetAccountId?: string;
}) {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();
  const targets = (accounts ?? []).filter((a) => !a.archived);
  const [accountId, setAccountId] = useState(presetAccountId ?? '');
  const acctId = targets.some((a) => a.id === accountId)
    ? accountId
    : targets.length === 1
      ? targets[0]!.id
      : '';
  const picks = useRef(0);
  const [file, setFile] = useState<{ id: number; name: string; data: string } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [template, setTemplate] = useState<StatementTemplate | null>(null);
  // A QIF has no template; the date order is the one thing the reader may settle on it.
  const [qifOrder, setQifOrder] = useState<DateOrder | null>(null);
  const [dragging, setDragging] = useState(false);
  const [done, setDone] = useState<{ res: Imported; account: AccountRow } | null>(null);

  const body =
    acctId && file
      ? { accountId: acctId, file: file.data, dateOrder: qifOrder ?? undefined }
      : null;
  const preview = useQuery({
    queryKey: qk.statementPreview(acctId, file?.id ?? 0, [template, qifOrder]),
    queryFn: () =>
      api.post<Preview>('/import/statement/preview', { ...body, template: template ?? undefined }),
    enabled: body !== null,
    // A mapping changed keeps the table it is changing on screen until the new one is read.
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: Infinity,
  });
  // keepPreviousData ends on a refusal, which would take away the controls that undo it.
  const readKey = `${acctId}:${file?.id}`;
  const [lastRead, setLastRead] = useState<{ key: string; preview: Preview } | null>(null);
  const fresh = body ? preview.data : undefined;
  if (fresh && !preview.isPlaceholderData && fresh !== lastRead?.preview)
    setLastRead({ key: readKey, preview: fresh });
  const data = fresh ?? (body && lastRead?.key === readKey ? lastRead.preview : undefined);
  const shape = template ?? data?.template ?? null;
  // Only worth saying when something is about to be written over that period.
  const overlap = data?.overlap && data.new > 0 && data.range.from;

  const commit = useMutation({
    mutationFn: (_written: number) =>
      api.post<Imported>('/import/statement', { ...body, template: shape ?? undefined }),
    onSuccess: (res, written) => {
      setDone({ res, account: targets.find((a) => a.id === acctId)! });
      // A file picked while this one was being written is the reader's next one.
      if (picks.current === written) cancel();
      invalidateOperation(qc);
      invalidateAccount(qc, acctId);
    },
  });

  function cancel() {
    setFile(null);
    setTemplate(null);
    setQifOrder(null);
    commit.reset();
  }

  async function pick(chosen: File | undefined) {
    if (!chosen) return;
    setDone(null);
    setFileError(null);
    cancel();
    if (chosen.size > STATEMENT_MAX_BYTES) {
      setFileError(t('statement.tooLarge', { mb: MAX_MB }));
      return;
    }
    try {
      setFile({ id: ++picks.current, name: chosen.name, data: await readAsBase64(chosen) });
    } catch {
      setFileError(t('statement.unreadableFile'));
    }
  }

  const onInput = (e: ChangeEvent<HTMLInputElement>) => {
    void pick(e.target.files?.[0]);
    e.target.value = '';
  };
  const onDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragging(false);
    void pick(e.dataTransfer.files[0]);
  };

  const remap = (patch: Partial<StatementTemplate>) => shape && setTemplate({ ...shape, ...patch });
  const refusal = (e: unknown) => (e instanceof ApiError ? e.message : t('common:actionError'));

  if (accounts == null)
    return (
      <Card className="animate-rise">
        <PendingRows label={t('addLine.loadingAccounts')} rows={3} />
      </Card>
    );
  if (targets.length === 0)
    return (
      <Card className="animate-rise">
        <NoTargetNotice
          message={t('statement.noTarget')}
          links={[
            { to: '/ajouter/courant', label: t('add.tiles.checking.title') },
            { to: '/ajouter/epargne', label: t('add.tiles.savings.title') },
          ]}
        />
      </Card>
    );

  return (
    <>
      <Card className="animate-rise flex flex-col gap-4">
        <TargetAccountField
          id="statement-account"
          accounts={targets}
          value={acctId}
          onChange={(id) => {
            setAccountId(id);
            setTemplate(null);
          }}
        />
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={clsx(
            'flex cursor-pointer flex-col items-center gap-1.5 rounded-card border border-dashed px-4 py-8 text-center hover:bg-surface-2',
            'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand',
            dragging && 'bg-surface-2 ring-2 ring-brand',
          )}
        >
          <IconFileUp width={24} height={24} aria-hidden className="text-brand" />
          <span className="text-sm font-medium text-ink">{file?.name ?? t('statement.drop')}</span>
          <span className="text-xs text-ink-faint">{t('statement.dropHint', { mb: MAX_MB })}</span>
          <input
            type="file"
            accept=".ofx,.qfx,.qif,.csv,.txt"
            onChange={onInput}
            className="sr-only"
          />
        </label>
        {fileError && <Refusal>{fileError}</Refusal>}
        {file && !acctId && <p className="text-sm text-ink-soft">{t('statement.chooseAccount')}</p>}
        {done && (
          <div className="flex flex-col gap-1">
            <Saved>
              {t('statement.done', {
                count: done.res.imported,
                categorized: done.res.categorized,
              })}
              {done.res.duplicates + done.res.deleted > 0 &&
                ` ${t('statement.doneSkipped', { count: done.res.duplicates + done.res.deleted })}`}
            </Saved>
            <Link
              to={accountTabPath(accountCategoryOf(done.account), done.account.id, 'mouvements')}
              className="w-fit text-sm text-brand underline-offset-2 hover:underline pointer-coarse:min-h-9"
            >
              {t('statement.seeMovements', { name: done.account.name })}
            </Link>
          </div>
        )}
      </Card>

      {body && (
        <Card className="animate-rise flex flex-col gap-4" aria-busy={preview.isFetching}>
          <h2 className="font-display text-lg tracking-tight">{t('statement.previewTitle')}</h2>
          {preview.isError && <Refusal>{refusal(preview.error)}</Refusal>}
          {!data && preview.isFetching && <Loading label={t('statement.reading')} />}
          {data && (
            <>
              <p className="text-sm text-ink-soft">
                {data.range.from && data.range.to
                  ? t('statement.read', {
                      count: data.total,
                      format: data.format.toUpperCase(),
                      from: formatDate(data.range.from),
                      to: formatDate(data.range.to),
                    })
                  : t('statement.readNone', { format: data.format.toUpperCase() })}
              </p>

              {data.format === 'csv' && shape && data.columns && (
                <Mapping columns={data.columns} shape={shape} onChange={remap} />
              )}
              {data.format === 'qif' && data.dateOrder && (
                <div className="flex max-w-sm flex-col gap-1.5">
                  <span
                    aria-hidden
                    className="text-xs font-medium uppercase tracking-wider text-ink-faint"
                  >
                    {t('statement.map.order')}
                  </span>
                  <Select
                    fullWidth
                    value={data.dateOrder}
                    onChange={setQifOrder}
                    options={ORDERS.map((o) => ({
                      value: o,
                      label: t(`statement.map.orders.${o}`),
                    }))}
                    ariaLabel={t('statement.map.order')}
                  />
                </div>
              )}

              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {(
                  [
                    ['new', data.new],
                    ['duplicates', data.duplicates],
                    ['deleted', data.deleted],
                    ['unread', data.unread],
                  ] as const
                ).map(([key, n]) => (
                  <div key={key} className="rounded-[var(--radius-sm)] bg-surface-2 px-3 py-2">
                    <dt className="text-xs text-ink-soft">{t(`statement.counts.${key}`)}</dt>
                    <dd className="tnum font-display text-xl">{n}</dd>
                  </div>
                ))}
              </dl>

              {(overlap ||
                !data.dateOrderSettled ||
                !data.decimalSettled ||
                data.relabeled > 0 ||
                data.unreadNamed.length > 0) && (
                <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-ink-soft">
                  {!data.dateOrderSettled && data.total > 0 && (
                    <li>{t('statement.dateOrderOpen')}</li>
                  )}
                  {!data.decimalSettled && data.total > 0 && <li>{t('statement.decimalOpen')}</li>}
                  {overlap && <li>{t('statement.overlap', { from: formatDate(overlap) })}</li>}
                  {data.relabeled > 0 && (
                    <li>{t('statement.relabeled', { count: data.relabeled })}</li>
                  )}
                  {data.unreadNamed.map((u) => (
                    <li key={u}>{u}</li>
                  ))}
                  {data.unread > data.unreadNamed.length && (
                    <li>
                      {t('statement.moreUnread', { count: data.unread - data.unreadNamed.length })}
                    </li>
                  )}
                </ul>
              )}

              {data.lines.length > 0 && (
                <div>
                  <ul className="max-h-96 divide-y divide-line overflow-y-auto rounded-[var(--radius-sm)] shadow-[inset_0_0_0_1px_var(--line)]">
                    {data.lines.map((line, i) => (
                      <li
                        key={i}
                        className={clsx(
                          'flex items-start justify-between gap-3 px-3 py-2',
                          (line.isDuplicate || line.isDeleted) && 'text-ink-faint',
                        )}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm">{line.label}</p>
                          <p className="text-xs text-ink-faint">
                            <span className="tnum">{formatDate(line.date)}</span>
                            {line.isDuplicate && ` · ${t('statement.lineDuplicate')}`}
                            {!line.isDuplicate &&
                              line.isDeleted &&
                              ` · ${t('statement.lineDeleted')}`}
                          </p>
                        </div>
                        <span
                          className={clsx(
                            'tnum shrink-0 text-sm',
                            !line.isDuplicate &&
                              !line.isDeleted &&
                              (line.amount.startsWith('-') ? 'text-negative' : 'text-positive'),
                          )}
                        >
                          <Money>{formatEur(line.amount)}</Money>
                        </span>
                      </li>
                    ))}
                  </ul>
                  {data.total > data.lines.length && (
                    <p className="mt-2 text-xs text-ink-faint">
                      {t('statement.firstLines', { shown: data.lines.length, total: data.total })}
                    </p>
                  )}
                </div>
              )}

              {commit.isError && <Refusal>{refusal(commit.error)}</Refusal>}
              <div className="flex flex-wrap gap-3">
                <Button
                  onClick={() => commit.mutate(file!.id)}
                  busy={commit.isPending}
                  disabled={data.new === 0 || preview.isFetching || preview.isError}
                >
                  {data.new === 0
                    ? t('statement.nothingNew')
                    : t('statement.import', { count: data.new })}
                </Button>
                <Button variant="ghost" onClick={cancel} disabled={commit.isPending}>
                  {t('statement.cancel')}
                </Button>
              </div>
            </>
          )}
        </Card>
      )}
    </>
  );
}

/** Which column carries what, for a CSV; each change reads the file again. */
function Mapping({
  columns,
  shape,
  onChange,
}: {
  columns: string[];
  shape: StatementTemplate;
  onChange: (patch: Partial<StatementTemplate>) => void;
}) {
  const { t } = useTranslation('wealth');
  const options = columns.map((c, i) => ({
    value: String(i),
    label: shape.header
      ? c || t('statement.map.column', { n: i + 1 })
      : t('statement.map.columnSample', { n: i + 1, sample: c }),
  }));
  const split = shape.amount === null;
  const field = (label: string, control: ReactNode) => (
    <div className="flex flex-col gap-1.5">
      <span aria-hidden className="text-xs font-medium uppercase tracking-wider text-ink-faint">
        {label}
      </span>
      {control}
    </div>
  );
  const column = (
    key: 'date' | 'label' | 'amount' | 'debit' | 'credit' | 'fee',
    optional = false,
  ) =>
    field(
      t(`statement.map.${key}`),
      <Select
        fullWidth
        value={optional && shape[key] == null ? 'none' : String(shape[key] ?? '')}
        onChange={(v) => onChange({ [key]: v === 'none' ? null : Number(v) })}
        options={
          optional ? [{ value: 'none', label: t('statement.map.none') }, ...options] : options
        }
        placeholder={t('common:field.choose')}
        ariaLabel={t(`statement.map.${key}`)}
      />,
    );

  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="mb-1 text-sm text-ink-soft">{t('statement.map.legend')}</legend>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {column('date')}
        {field(
          t('statement.map.order'),
          <Select
            fullWidth
            value={shape.dateOrder}
            onChange={(v) => onChange({ dateOrder: v })}
            options={ORDERS.map((o) => ({ value: o, label: t(`statement.map.orders.${o}`) }))}
            ariaLabel={t('statement.map.order')}
          />,
        )}
        {column('label')}
        {field(
          t('statement.map.amounts'),
          <Select
            fullWidth
            value={split ? 'split' : 'signed'}
            onChange={(v) =>
              onChange(
                v === 'split'
                  ? {
                      amount: null,
                      debit: shape.debit ?? shape.amount ?? 0,
                      credit: shape.credit ?? 0,
                    }
                  : { amount: shape.amount ?? shape.debit ?? 0, debit: null, credit: null },
              )
            }
            options={(['signed', 'split'] as const).map((o) => ({
              value: o,
              label: t(`statement.map.amountsKind.${o}`),
            }))}
            ariaLabel={t('statement.map.amounts')}
          />,
        )}
        {split ? (
          <>
            {column('debit')}
            {column('credit')}
          </>
        ) : (
          column('amount')
        )}
        {column('fee', true)}
        {field(
          t('statement.map.decimal'),
          <Select
            fullWidth
            value={shape.decimal}
            onChange={(v) => onChange({ decimal: v })}
            options={(
              [
                [',', 'comma'],
                ['.', 'point'],
              ] as const
            ).map(([value, key]) => ({ value, label: t(`statement.map.decimals.${key}`) }))}
            ariaLabel={t('statement.map.decimal')}
          />,
        )}
        {field(
          t('statement.map.delimiter'),
          <Select
            fullWidth
            value={shape.delimiter}
            onChange={(v) => onChange({ delimiter: v })}
            options={Object.entries(DELIMITERS).map(([value, key]) => ({
              value: value as StatementTemplate['delimiter'],
              label: t(`statement.map.delimiters.${key}`),
            }))}
            ariaLabel={t('statement.map.delimiter')}
          />,
        )}
      </div>
      <div className="flex items-center gap-3">
        <Switch
          checked={shape.header}
          onChange={(header) => onChange({ header })}
          labelledBy="map-header"
        />
        <span id="map-header" className="text-sm text-ink-soft">
          {t('statement.map.header')}
        </span>
      </div>
    </fieldset>
  );
}
