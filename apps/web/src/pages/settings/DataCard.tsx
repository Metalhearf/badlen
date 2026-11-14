import { useReducer, useState, type ChangeEvent, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../auth/AuthProvider';
import { downloadBlob } from '../../lib/download';
import { backupFileName } from '../../lib/backup';
import { rememberDemoAchievement } from '../../lib/achievements';
import { Button, Card, TextField } from '../../components/ui';
import { DemoLock } from '../../components/DemoLock';
import { SecondFactorFields, useSecondFactor } from './SecondFactor';

/** What POST /data/import wrote, table by table, and what it declined to write and why. */
interface RestoreReport {
  schemaVersion: number;
  scope: string;
  /** Which of the two shapes the restore received: a plain file, or a sealed one. */
  encryption: 'none' | 'passphrase';
  restored: Record<string, number>;
  skipped: Array<{ what: string; count: number; reason: string }>;
}

type ExportStep =
  { at: 'idle' } | { at: 'running' } | { at: 'refused'; on: 'passphrase' | 'card'; msg: string };
/** `sealed` is the chosen sealed file, kept until it opens or the reader puts it away. */
type RestoreStep =
  | { at: 'idle' }
  | { at: 'awaiting'; sealed: object }
  | { at: 'restoring'; sealed: object | null }
  | { at: 'done'; report: RestoreReport }
  | { at: 'failed'; msg: string; sealed: object | null };
interface Steps {
  export: ExportStep;
  restore: RestoreStep;
}
type Move = { export: ExportStep } | { restore: RestoreStep };

/** Moving one path on drops the other's refusal: the card speaks of one thing at a time. */
function move(s: Steps, m: Move): Steps {
  if ('export' in m) {
    const r = s.restore;
    return {
      export: m.export,
      restore:
        r.at !== 'failed' ? r : r.sealed ? { at: 'awaiting', sealed: r.sealed } : { at: 'idle' },
    };
  }
  return { export: s.export.at === 'refused' ? { at: 'idle' } : s.export, restore: m.restore };
}

/** Tells a sealed backup from a plain export, on the key only the sealed one carries. */
function isSealed(file: unknown): file is object {
  return (
    typeof file === 'object' &&
    file !== null &&
    (file as { badlenEncryptedBackup?: unknown }).badlenEncryptedBackup === 1
  );
}

/**
 * One backup option and the radio that picks it: a real radio in a real label, for the
 * keyboard contract. The `+`/`-` glyphs mean present/absent, never good/bad, and stay drawn
 * so the lists differ without colour.
 */
function BackupChoice({
  id,
  title,
  has,
  lacks,
  note,
  selected,
  onSelect,
  children,
}: {
  /** Names the option and every part of it, so the radio can point at each by id. */
  id: string;
  title: string;
  has: string[];
  lacks: string[];
  note: string;
  /** The picked option is lifted; the other is never dimmed. */
  selected: boolean;
  onSelect: () => void;
  /** What belongs to this option and to no other. The passphrase field, for one. */
  children?: ReactNode;
}) {
  const { t } = useTranslation('settings');
  const list = (sign: '+' | '-', heading: string, items: string[]) => (
    <>
      <p className="mt-3 text-xs font-medium uppercase tracking-wider text-ink-faint">{heading}</p>
      <ul className="mt-1.5 space-y-1.5">
        {items.map((item) => (
          <li key={item} className="flex gap-2 text-sm text-ink-soft">
            <span
              aria-hidden
              className={clsx(
                'mt-px grid h-4 w-4 shrink-0 place-items-center rounded-[3px] font-mono text-xs leading-none',
                // Contrast figures: backupChoiceContrast.test.ts.
                selected
                  ? clsx('text-surface', sign === '+' ? 'bg-positive' : 'bg-negative')
                  : 'bg-surface-2 text-ink',
              )}
            >
              {sign}
            </span>
            <span className="min-w-0">{item}</span>
          </li>
        ))}
      </ul>
    </>
  );
  return (
    <div
      data-shape={id}
      style={{
        // Inline: the unlayered border rule in index.css beats `border-brand`.
        borderColor: selected ? 'var(--brand)' : undefined,
        // A ring doubling the border, so the choice is not hue alone; no reflow, unlike `border-2`.
        boxShadow: selected ? '0 0 0 1px var(--brand)' : undefined,
      }}
      className={clsx(
        'flex h-full min-w-0 flex-col rounded-[var(--radius-sm)] border',
        'transition-[border-color,box-shadow] duration-[160ms] motion-reduce:transition-none',
        // The radio is one invisible pixel, so the box wears its focus ring.
        'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand',
      )}
    >
      <label className="flex grow cursor-pointer flex-col p-4">
        <input
          type="radio"
          name="backup-shape"
          className="sr-only"
          checked={selected}
          onChange={onSelect}
          // Named by the title alone; the ten lines of detail are the description.
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-lists ${id}-note`}
        />
        {/* Takes the slack, so both notes align. */}
        <div className="grow">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h3
              id={`${id}-title`}
              className={clsx(
                'font-display text-sm tracking-tight',
                selected ? 'font-semibold text-ink' : 'font-medium text-ink-soft',
              )}
            >
              {title}
            </h3>
            {/* The word, so which option is picked does not rest on a border alone. */}
            {selected && (
              <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand">
                {t('data.boxActive')}
              </span>
            )}
          </div>
          <div id={`${id}-lists`}>
            {list('+', t('data.boxHas'), has)}
            {list('-', t('data.boxLacks'), lacks)}
          </div>
        </div>
        <p id={`${id}-note`} className="mt-3 border-t border-line pt-3 text-xs text-ink-soft">
          {note}
        </p>
      </label>
      {/* Outside the label, which may wrap only one control. */}
      {children}
    </div>
  );
}

/** The API's body limit (`main.ts`), named in the refusal. */
const MAX_IMPORT_MB = 25;
const MAX_IMPORT_BYTES = MAX_IMPORT_MB * 1024 * 1024;

/** Fixed ids: the refusal's focus move finds the field from outside React. */
const SHAPE_LEGEND_ID = 'data-shape-legend';
const PASSPHRASE_ID = 'data-passphrase';
const PASSPHRASE_ERROR_ID = 'data-passphrase-error';

/** The bar an account password clears on the server (`password-strength.ts`). */
const PASSPHRASE_MIN_SCORE = 4;
const loadScorer = () => import('../../lib/zxcvbn');

export function DataCard() {
  const { t } = useTranslation('settings');
  const { user } = useAuth();
  const qc = useQueryClient();
  const isDemo = user?.isDemo ?? false;
  const [steps, go] = useReducer(move, { export: { at: 'idle' }, restore: { at: 'idle' } });
  const exp = steps.export;
  const restore = steps.restore;
  // Chosen, never inferred from an empty field; starts on the plain file.
  const [encrypt, setEncrypt] = useState(false);
  const refusedPassphrase = exp.at === 'refused' && exp.on === 'passphrase';
  const [passphrase, setPassphrase] = useState('');
  // The sealed file carries the provider keys, so it is handed out against the password.
  const [password, setPassword] = useState('');
  const factor = useSecondFactor(encrypt);
  // A sealed file waiting for its passphrase: read from disk, not yet sent anywhere.
  const sealed =
    restore.at === 'awaiting' || restore.at === 'restoring' || restore.at === 'failed'
      ? restore.sealed
      : null;
  const restoring = restore.at === 'restoring';
  const [openWith, setOpenWith] = useState('');

  /**
   * Leaving the sealed option clears the passphrase, so no hidden secret disagrees with the
   * screen. No focus move into the field: it would break the radio group's arrow keys.
   */
  function chooseShape(next: boolean) {
    setEncrypt(next);
    if (exp.at === 'refused') go({ export: { at: 'idle' } });
    // Fetched while the reader types, so the export does not wait on it.
    if (next) loadScorer().catch(() => undefined);
    if (!next) {
      setPassphrase('');
      setPassword('');
      factor.reset();
    }
  }

  async function exportData() {
    // Sealed with an empty field must never yield a plain file, which the server would
    // serve as a valid request. Whitespace counts as empty; anything else is sent untouched.
    if (encrypt && passphrase.trim() === '') {
      go({ export: { at: 'refused', on: 'passphrase', msg: t('data.passphraseRequired') } });
      document.getElementById(PASSPHRASE_ID)?.focus();
      return;
    }
    go({ export: { at: 'running' } });
    try {
      const score = encrypt
        ? (await loadScorer()).scorePassphrase(passphrase)
        : PASSPHRASE_MIN_SCORE;
      if (score < PASSPHRASE_MIN_SCORE) {
        go({
          export: {
            at: 'refused',
            on: 'passphrase',
            msg: t('data.passphraseWeak', { score, max: PASSPHRASE_MIN_SCORE }),
          },
        });
        document.getElementById(PASSPHRASE_ID)?.focus();
        return;
      }
      // The full scope: snapshots, prices and achievement dates do not recompute identically.
      // In a body, never a query string, which would log the passphrase.
      const data = await api.post<unknown>('/data/export', {
        scope: 'full',
        ...(encrypt ? { passphrase, password, ...factor.proof } : {}),
      });
      downloadBlob(
        backupFileName({ encrypted: encrypt }),
        JSON.stringify(data, null, 2),
        'application/json',
      );
      // The API records this milestone itself, except for the demo, which keeps it in the browser.
      if (isDemo) rememberDemoAchievement('data_exported');
      go({ export: { at: 'idle' } });
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : t('data.exportFailed');
      go({ export: { at: 'refused', on: 'card', msg } });
    }
  }

  const importMut = useMutation({
    mutationFn: ({ data }: { data: unknown; sealed: object | null }) =>
      api.post<RestoreReport>('/data/import', data as Record<string, unknown>),
    onMutate: ({ sealed }) => go({ restore: { at: 'restoring', sealed } }),
    onSuccess: (report) => {
      go({ restore: { at: 'done', report } });
      setOpenWith('');
      void qc.invalidateQueries();
    },
    onError: (e, { sealed }) =>
      go({
        restore: {
          at: 'failed',
          msg: e instanceof ApiError ? e.message : t('data.importFailed'),
          sealed,
        },
      }),
  });

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    go({ restore: { at: 'idle' } });
    setOpenWith('');
    const file = e.target.files?.[0];
    if (!file) return;
    const fail = (msg: string) => go({ restore: { at: 'failed', msg, sealed: null } });
    // Before reading: a file this size freezes the tab, then meets the API's limit anyway.
    if (file.size > MAX_IMPORT_BYTES) {
      fail(t('data.fileTooLarge', { limit: MAX_IMPORT_MB }));
      e.target.value = '';
      return;
    }
    try {
      const parsed: unknown = JSON.parse(await file.text());
      // A sealed file waits for its passphrase, which is never in the file.
      if (isSealed(parsed)) go({ restore: { at: 'awaiting', sealed: parsed } });
      else importMut.mutate({ data: parsed, sealed: null });
    } catch {
      fail(t('data.invalidJson'));
    }
    e.target.value = '';
  }

  const report = restore.at === 'done' ? restore.report : null;
  // The skipped count joins the announced sentence, the only one a screen reader hears;
  // nothing is appended when nothing was skipped.
  const summary = report && t('data.imported', report.restored);
  const result =
    report && report.skipped.length > 0
      ? `${summary} ${t('data.importedSkipped', { count: report.skipped.length })}`
      : summary;
  const error =
    restore.at === 'failed'
      ? restore.msg
      : exp.at === 'refused' && exp.on === 'card'
        ? exp.msg
        : null;

  /** Written once, drawn in the action row or inside the veil under it. */
  const importControl = (
    // `sr-only`, not `hidden`, keeps the input a tab stop. `inline-flex` gives the label the
    // span's box, for the ring the one-pixel input cannot draw.
    <label className="inline-flex cursor-pointer items-center text-sm text-ink-soft has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand">
      <span className="inline-flex items-center rounded-[var(--radius-sm)] border px-4 py-2.5 hover:bg-surface-2 pointer-coarse:min-h-9">
        {restoring ? t('data.importing') : t('data.import')}
      </span>
      <input
        type="file"
        accept=".json"
        onChange={onFile}
        disabled={restoring}
        className="sr-only"
      />
    </label>
  );

  return (
    <Card className="animate-rise">
      <h2 className="font-display text-lg tracking-tight">{t('data.title')}</h2>
      <p className="mt-1 text-sm text-ink-soft">{t('data.description')}</p>
      {/* Shown, not folded: a plain file holds far more than a short claim would admit. */}
      <fieldset
        // A bare fieldset is a plain group; `radiogroup` makes the pair one choice.
        role="radiogroup"
        aria-labelledby={SHAPE_LEGEND_ID}
        className="mt-4 min-w-0"
      >
        <legend id={SHAPE_LEGEND_ID} className="font-display text-sm font-medium tracking-tight">
          {t('data.shapeLegend')}
        </legend>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <BackupChoice
            id="backup-plain"
            title={t('data.plainTitle')}
            // Wallet addresses first: carried in plain files, and never revocable once seen.
            has={[
              t('data.plainHas1'),
              t('data.plainHas2'),
              t('data.plainHas3'),
              t('data.plainHas4'),
              t('data.plainHas5'),
            ]}
            lacks={[t('data.plainLacks1'), t('data.plainLacks2')]}
            note={t('data.plainNote')}
            selected={!encrypt}
            onSelect={() => chooseShape(false)}
          />
          {/* Secrets travel decrypted inside the envelope, so they depend on the passphrase,
              not on this instance's key. Veiled on the demo, whose argon2 is a stand-in. */}
          <DemoLock className="h-full">
            <BackupChoice
              id="backup-sealed"
              title={t('data.sealedTitle')}
              has={[t('data.sealedHas1'), t('data.sealedHas2'), t('data.sealedHas3')]}
              lacks={[t('data.sealedLacks1')]}
              note={t('data.sealedNote')}
              selected={encrypt}
              onSelect={() => chooseShape(true)}
            >
              {encrypt && (
                <form
                  className="border-t border-line p-4 pt-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (exp.at !== 'running') void exportData();
                  }}
                >
                  <TextField
                    id={PASSPHRASE_ID}
                    label={t('data.passphraseLabel')}
                    type="password"
                    autoComplete="new-password"
                    value={passphrase}
                    aria-invalid={refusedPassphrase ? true : undefined}
                    aria-describedby={refusedPassphrase ? PASSPHRASE_ERROR_ID : undefined}
                    onChange={(e) => {
                      setPassphrase(e.target.value);
                      if (refusedPassphrase) go({ export: { at: 'idle' } });
                    }}
                  />
                  {refusedPassphrase && (
                    <p
                      id={PASSPHRASE_ERROR_ID}
                      role="alert"
                      className="mt-1.5 text-sm text-negative"
                    >
                      {exp.msg}
                    </p>
                  )}
                  <p className="mt-3 text-sm text-ink-soft">{t('data.sealedPasswordWhy')}</p>
                  <div className="mt-2">
                    <TextField
                      id="data-export-password"
                      label={t('profile.currentPassword')}
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>
                  <SecondFactorFields
                    id="data-export"
                    state={factor}
                    why={t('data.sealedSecondFactor')}
                  />
                </form>
              )}
            </BackupChoice>
          </DemoLock>
        </div>
      </fieldset>
      <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
        <Button onClick={exportData} busy={exp.at === 'running'}>
          {t('data.export')}
        </Button>
        {!isDemo && importControl}
      </div>
      {/* On the demo, only the restore is locked: exporting is something a visitor should try. */}
      {isDemo && <DemoLock className="mt-4 flex flex-col items-end">{importControl}</DemoLock>}
      {/* A sealed file that has been chosen and not yet opened. */}
      {sealed !== null && (
        <form
          className="mt-4 max-w-md rounded-[var(--radius-sm)] border border-line p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (openWith && !restoring)
              importMut.mutate({ data: { ...sealed, passphrase: openWith }, sealed });
          }}
        >
          <p className="text-sm text-ink-soft">{t('data.sealedFileChosen')}</p>
          <div className="mt-3">
            <TextField
              label={t('data.openPassphraseLabel')}
              type="password"
              autoComplete="off"
              value={openWith}
              onChange={(e) => setOpenWith(e.target.value)}
            />
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              className="text-sm text-ink-soft hover:text-ink disabled:opacity-50"
              disabled={restoring}
              onClick={() => {
                go({ restore: { at: 'idle' } });
                setOpenWith('');
              }}
            >
              {t('data.cancelSealed')}
            </button>
            <Button type="submit" disabled={!openWith || restoring}>
              {restoring ? t('data.importing') : t('data.openAndRestore')}
            </Button>
          </div>
        </form>
      )}
      {result && (
        <p role="status" className="mt-3 text-sm text-positive">
          {result}
        </p>
      )}
      {report && (
        <p className="mt-1 text-sm text-ink-soft">
          {report.encryption === 'passphrase' ? t('data.restoredSealed') : t('data.restoredPlain')}
        </p>
      )}
      {report && report.skipped.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm text-ink-soft">
          {report.skipped.map((s, i) => (
            <li key={`${s.what}-${i}`}>
              <span className="text-ink">{s.what}</span>
              {s.count > 0 && <span className="tnum"> ({s.count})</span>} {s.reason}
            </li>
          ))}
        </ul>
      )}
      {/* The passphrase refusal speaks beside its field instead. */}
      {error && (
        <p role="alert" className="mt-3 text-sm text-negative">
          {error}
        </p>
      )}
    </Card>
  );
}
