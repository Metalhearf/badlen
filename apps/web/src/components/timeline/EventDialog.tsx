import { useState, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  LIFE_EVENT_NOTE_MAX,
  LIFE_EVENT_TYPE_KEYS,
  lifeEventShape,
  timelineCategoryOf,
  type DatePrecision,
  type TimelineItem,
  type TimelineResponse,
} from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import type { AccountRow } from '../../lib/accounts';
import { formatPrecise, typeLabel } from '../../lib/timeline';
import { dateLocale } from '../../lib/preferences';
import { useDialogFocus } from '../../lib/useDialogFocus';
import { useRefusalFocus } from '../../lib/useRefusalFocus';
import { Button, Chip, DateField, DialogShell, Refusal, Select, Switch, TextField } from '../ui';

/** The lanes a reader can state something in; the others are derived. */
const STATED_CATEGORIES = [...new Set(LIFE_EVENT_TYPE_KEYS.map(timelineCategoryOf))];
const PRECISIONS: DatePrecision[] = ['day', 'month', 'year'];
const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));

interface StatedDate {
  precision: DatePrecision;
  /** Day mode: what DateField read. Month and year modes: the parts typed. */
  day: string;
  month: string;
  year: string;
}

const fromIso = (iso: string | null, precision: DatePrecision): StatedDate => ({
  precision,
  day: precision === 'day' && iso ? iso : '',
  month: iso ? iso.slice(5, 7) : '01',
  year: iso ? iso.slice(0, 4) : '',
});

/** The first day of what was stated, or null while it says nothing yet. */
function toIso(d: StatedDate): string | null {
  if (d.precision === 'day') return d.day || null;
  if (!/^\d{4}$/.test(d.year.trim())) return null;
  return `${d.year.trim()}-${d.precision === 'month' ? d.month : '01'}-01`;
}

/**
 * The form a stated event is written and corrected in. The type fixes whether it is a moment
 * or a period; a period is given an end or left running.
 */
export function EventDialog({
  event,
  accounts,
  onClose,
  onSaved,
}: {
  /** The stated item being corrected, a draft (empty key) to start from, or null. */
  event: TimelineItem | null;
  accounts: AccountRow[];
  onClose: () => void;
  onSaved: (fresh: TimelineResponse) => void;
}) {
  const { t } = useTranslation('timeline');
  const [type, setType] = useState(event?.type ?? 'family.child_birth');
  const [note, setNote] = useState(event?.note ?? '');
  const [start, setStart] = useState(fromIso(event?.date ?? null, event?.precision ?? 'day'));
  const [approximate, setApproximate] = useState(event?.approximate ?? false);
  const [end, setEnd] = useState(fromIso(event?.end ?? null, event?.endPrecision ?? 'month'));
  const [ongoing, setOngoing] = useState(event?.key ? event.ongoing : true);
  const [accountId, setAccountId] = useState(event?.accountId ?? '');
  const [onCharts, setOnCharts] = useState(event?.onCharts ?? true);
  const [error, setError] = useState<string | null>(null);

  const category = timelineCategoryOf(type);
  const period = lifeEventShape(type) === 'period';
  const startsOn = toIso(start);

  const [form, refused] = useRefusalFocus();
  const save = useMutation({
    mutationFn: () => {
      const endsOn = period && !ongoing ? toIso(end) : null;
      const body = {
        type,
        note: note.trim() || null,
        startsOn,
        precision: start.precision,
        approximate,
        endsOn,
        endPrecision: endsOn ? end.precision : null,
        accountId: accountId || null,
        onCharts,
      };
      const id = event?.key.replace(/^event:/, '');
      return id
        ? api.put<TimelineResponse>(`/timeline/events/${id}`, body)
        : api.post<TimelineResponse>('/timeline/events', body);
    },
    onSuccess: (fresh) => {
      onSaved(fresh);
      onClose();
    },
    onError: (e) => {
      setError(e instanceof ApiError ? e.message : t('common:actionError'));
      refused();
    },
  });

  const titleId = 'event-dialog-title';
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
        <h2 id={titleId} className="font-display text-lg tracking-tight">
          {t(event?.key ? 'form.editTitle' : 'form.createTitle')}
        </h2>
        <p className="mt-1 mb-4 text-sm text-ink-soft">{t('form.lead')}</p>

        <form
          ref={form}
          onSubmit={(e) => {
            e.preventDefault();
            if (save.isPending) return;
            setError(null);
            save.mutate();
          }}
          className="flex flex-col gap-4"
        >
          <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
            <Field label={t('form.category')}>
              <Select
                fullWidth
                ariaLabel={t('form.category')}
                value={category}
                onChange={(c) => setType(LIFE_EVENT_TYPE_KEYS.find((k) => k.startsWith(`${c}.`))!)}
                options={STATED_CATEGORIES.map((c) => ({ value: c, label: t(`category.${c}`) }))}
              />
            </Field>
            <Field label={t('form.type')}>
              <Select
                fullWidth
                ariaLabel={t('form.type')}
                value={type}
                onChange={setType}
                options={LIFE_EVENT_TYPE_KEYS.filter((k) => k.startsWith(`${category}.`)).map(
                  (k) => ({ value: k, label: typeLabel(t, k) }),
                )}
              />
            </Field>
          </div>

          <TextField
            id="event-note"
            label={t('form.note')}
            placeholder={t('form.notePlaceholder')}
            value={note}
            maxLength={LIFE_EVENT_NOTE_MAX}
            onChange={(e) => setNote(e.target.value)}
            trailing={
              <span className="text-xs text-ink-faint tnum">
                {[...note].length}/{LIFE_EVENT_NOTE_MAX}
              </span>
            }
          />

          <DatePart
            id="event-start"
            label={t(period ? 'form.start' : 'form.date')}
            value={start}
            onChange={setStart}
          />
          <label className="-mt-2 flex items-center gap-2 text-sm text-ink-soft pointer-coarse:min-h-11">
            <input
              type="checkbox"
              className="accent-[var(--brand)]"
              checked={approximate}
              onChange={(e) => setApproximate(e.target.checked)}
            />
            {t('form.approximate')}
          </label>

          {period && (
            <>
              <label className="flex items-center gap-2 text-sm text-ink-soft pointer-coarse:min-h-11">
                <input
                  type="checkbox"
                  className="accent-[var(--brand)]"
                  checked={ongoing}
                  onChange={(e) => setOngoing(e.target.checked)}
                />
                {t('form.ongoing')}
              </label>
              {!ongoing && (
                <DatePart id="event-end" label={t('form.end')} value={end} onChange={setEnd} />
              )}
            </>
          )}

          <Field label={t('form.account')}>
            <Select
              fullWidth
              ariaLabel={t('form.account')}
              value={accountId}
              onChange={setAccountId}
              options={[
                { value: '', label: t('form.noAccount') },
                ...accounts.map((a) => ({ value: a.id, label: a.name })),
              ]}
            />
          </Field>

          <div className="flex items-center justify-between gap-3">
            <span id="event-charts" className="text-sm text-ink">
              {t('form.onCharts')}
            </span>
            <Switch checked={onCharts} onChange={setOnCharts} labelledBy="event-charts" />
          </div>

          {error && <Refusal>{error}</Refusal>}

          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              {t('form.cancel')}
            </Button>
            <Button type="submit" busy={save.isPending} disabled={!startsOn}>
              {t('form.save')}
            </Button>
          </div>
        </form>
      </div>
    </DialogShell>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium tracking-wider text-ink-faint uppercase">{label}</span>
      {children}
    </div>
  );
}

/** A date stated as a day, a month or a year, and the reading of it the charts will use. */
function DatePart({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: StatedDate;
  onChange: (next: StatedDate) => void;
}) {
  const { t } = useTranslation('timeline');
  const iso = toIso(value);
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="sr-only">{label}</legend>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span aria-hidden className="text-xs font-medium tracking-wider text-ink-faint uppercase">
          {label}
        </span>
        <div role="group" aria-label={t('form.precision')} className="flex gap-1">
          {PRECISIONS.map((p) => (
            <Chip
              key={p}
              active={value.precision === p}
              aria-pressed={value.precision === p}
              onClick={() => onChange({ ...value, precision: p })}
            >
              {t(`form.by.${p}`)}
            </Chip>
          ))}
        </div>
      </div>
      {value.precision === 'day' ? (
        <DateField
          id={id}
          label={t('form.day')}
          value={value.day}
          onChange={(day) => onChange({ ...value, day })}
        />
      ) : (
        <div className="flex gap-3">
          {value.precision === 'month' && (
            <Select
              ariaLabel={t('form.month')}
              value={value.month}
              onChange={(month) => onChange({ ...value, month })}
              options={MONTHS.map((m) => ({
                value: m,
                label: new Intl.DateTimeFormat(dateLocale(), {
                  month: 'long',
                  timeZone: 'UTC',
                }).format(Date.UTC(2000, Number(m) - 1, 1)),
              }))}
            />
          )}
          <TextField
            id={`${id}-year`}
            label={t('form.year')}
            inputMode="numeric"
            maxLength={4}
            value={value.year}
            onChange={(e) => onChange({ ...value, year: e.target.value })}
          />
        </div>
      )}
      {iso && value.precision !== 'day' && (
        <p className="text-xs text-ink-faint">
          {t(`form.read.${value.precision}`, { date: formatPrecise(iso, value.precision) })}
        </p>
      )}
    </fieldset>
  );
}
