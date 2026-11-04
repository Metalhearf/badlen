import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { useAuth } from '../../auth/AuthProvider';
import { Button, Card, Refusal, TextField } from '../../components/ui';
import { useRefusalFocus } from '../../lib/useRefusalFocus';
import { ConfirmDeleteDialog } from '../../components/ConfirmDeleteDialog';
import { DemoLock } from '../../components/DemoLock';
import { IconCheck, IconFileUp } from '../../components/icons';

export interface CredentialInfo {
  provider: string;
  label: string | null;
  hint: string | null;
  configured: boolean;
  readable: boolean;
  updatedAt: string;
}

/** A key this instance reads a source with, stored encrypted: Moralis, or the bank reading key. */
export function CredentialCard({
  providerKey,
  current,
}: {
  providerKey: string;
  current?: CredentialInfo;
}) {
  const { t, i18n } = useTranslation('settings');
  const { user } = useAuth();
  const isDemo = user?.isDemo ?? false;
  const qc = useQueryClient();
  const [value, setValue] = useState('');
  // The bank key is a file, and the application it belongs to is named beside it.
  const pem = providerKey === 'enablebanking';
  const [appId, setAppId] = useState('');
  const [file, setFile] = useState<{ name: string; ok: boolean } | null>(null);
  const [replacing, setReplacing] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [form, refused] = useRefusalFocus();
  const invalidate = () => qc.invalidateQueries({ queryKey: qk.credentials() });

  const save = useMutation({
    mutationFn: () =>
      api.put(`/credentials/${providerKey}`, pem ? { value, label: appId.trim() } : { value }),
    onSuccess: () => {
      setValue('');
      setAppId('');
      setFile(null);
      setReplacing(false);
      setSaved(true);
      setError(null);
      void invalidate();
    },
    onError: (e) => {
      setError(e instanceof ApiError ? e.message : t('common:actionError'));
      refused();
    },
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/credentials/${providerKey}`),
    onSuccess: () => {
      setRemoving(false);
      void invalidate();
    },
    onError: (e) => setRemoveError(e instanceof ApiError ? e.message : t('common:actionError')),
  });

  /** Written once, drawn at the right of the heading or inside the veil below it. */
  const removeButton = current ? (
    <button
      onClick={() => {
        setRemoveError(null);
        setRemoving(true);
      }}
      className="ml-auto text-xs text-ink-faint hover:text-negative"
    >
      {t('credential.remove')}
    </button>
  ) : null;

  /**
   * Three states, not two. A row can be there and still be unopenable: the hint is
   * written in the clear beside the ciphertext, so an instance restored under another
   * SECRET_ENCRYPTION_KEY would otherwise print the same reassuring `••••3456` about a
   * key nothing can decrypt. The third state says so, and says what to do about it.
   */
  const badge = !current
    ? { className: 'bg-surface-2 text-ink-faint', text: t('credential.notConfigured'), note: '' }
    : current.readable
      ? {
          className: 'bg-brand-soft font-medium text-brand',
          text: current.hint
            ? t('credential.configured', { hint: current.hint })
            : t('credential.configuredBare'),
          note: '',
        }
      : {
          className: 'bg-surface-2 font-medium text-negative',
          text: current.hint
            ? t('credential.unreadable', { hint: current.hint })
            : t('credential.unreadableBare'),
          note: t('credential.unreadableHelp'),
        };

  return (
    <Card className="animate-rise">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 sm:flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg tracking-tight">
              {t(`providers.${providerKey}.name`)}
            </h2>
            <span className={clsx('rounded-full px-2 py-0.5 text-xs', badge.className)}>
              {badge.text}
            </span>
          </div>
          <p className="mt-1 text-sm text-ink-soft">
            {t(`providers.${providerKey}.help`)}
            {pem && (
              <>
                {' '}
                <a
                  href={`https://docs.badlen.fr/${i18n.language === 'fr' ? 'fr/' : ''}getting-data-in/from-your-bank/`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-brand underline-offset-2 hover:underline"
                >
                  {t('credential.guide')}
                </a>
              </>
            )}
          </p>
          {badge.note && (
            <p role="status" className="mt-1 text-sm text-negative">
              {badge.note}
            </p>
          )}
        </div>
        {!isDemo && removeButton}
      </div>
      {/* The field below takes a real provider key, typed by a real reader. On the
          demonstration it would be a real secret typed into a sample account, so this is
          the one lock here that is about the visitor's own secret rather than about the
          demonstration's data. */}
      <DemoLock className="mt-4">
        {isDemo && removeButton && <div className="mb-3 flex">{removeButton}</div>}
        {pem && current?.readable && !replacing ? (
          <div className="flex flex-col gap-3 text-sm">
            <dl className="grid gap-y-1 sm:grid-cols-[auto_1fr] sm:gap-x-4">
              <dt className="text-ink-soft">{t('credential.appId')}</dt>
              <dd className="min-w-0 break-all font-medium">{current.label}</dd>
              <dt className="text-ink-soft">{t('credential.pemKey')}</dt>
              <dd className="min-w-0">{t('credential.pemStored')}</dd>
            </dl>
            {saved && (
              <p role="status" className="flex items-center gap-1.5 text-positive">
                <IconCheck width={16} height={16} aria-hidden className="shrink-0" />
                {t('credential.pemSaved')}
              </p>
            )}
            <Button
              variant="outline"
              className="w-fit"
              onClick={() => {
                setSaved(false);
                setAppId(current.label ?? '');
                setReplacing(true);
              }}
            >
              {t('credential.replace')}
            </Button>
          </div>
        ) : (
          <form
            ref={form}
            onSubmit={(e) => {
              e.preventDefault();
              if (!save.isPending && (!pem || file?.ok)) save.mutate();
            }}
            className="flex flex-wrap items-end gap-3"
          >
            {pem && (
              <>
                <div className="min-w-0 flex-1 basis-56">
                  <TextField
                    id="cred-enablebanking-app"
                    label={t('credential.appId')}
                    value={appId}
                    onChange={(e) => setAppId(e.target.value)}
                    placeholder={current?.label ?? undefined}
                    spellCheck={false}
                    autoComplete="off"
                    required
                  />
                </div>
                <label className="inline-flex min-w-0 cursor-pointer items-center text-sm text-ink-soft has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand">
                  <span className="inline-flex min-w-0 items-center gap-2 rounded-[var(--radius-sm)] border px-4 py-2.5 hover:bg-surface-2 pointer-coarse:min-h-9">
                    <IconFileUp width={16} height={16} aria-hidden className="shrink-0" />
                    <span className="truncate">{file?.name ?? t('credential.pemChoose')}</span>
                  </span>
                  <input
                    type="file"
                    accept=".pem"
                    required
                    className="sr-only"
                    onChange={(e) => {
                      const picked = e.target.files?.[0];
                      if (!picked) return;
                      void picked.text().then((text) => {
                        const ok = /-----BEGIN (RSA |EC )?PRIVATE KEY-----/.test(text);
                        setValue(ok ? text : '');
                        setFile({ name: picked.name, ok });
                      });
                    }}
                  />
                </label>
                {file && (
                  <p role="status" className="basis-full text-sm">
                    {file.ok ? (
                      <span className="flex items-center gap-1.5 text-ink-soft">
                        <IconCheck width={16} height={16} aria-hidden className="shrink-0" />
                        {t('credential.pemReady')}
                      </span>
                    ) : (
                      <span className="text-negative">{t('credential.pemNotKey')}</span>
                    )}
                  </p>
                )}
              </>
            )}
            {!pem && (
              <div className="min-w-0 flex-1">
                <TextField
                  id={`cred-${providerKey}`}
                  label={current ? t('credential.replaceKey') : t('credential.key')}
                  type="password"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder={t('credential.placeholder')}
                  spellCheck={false}
                  autoComplete="off"
                  required
                />
              </div>
            )}
            <Button type="submit" busy={save.isPending} disabled={pem && !file?.ok}>
              {save.isPending ? t('credential.saving') : t('credential.save')}
            </Button>
            {replacing && (
              <Button
                variant="ghost"
                onClick={() => {
                  setReplacing(false);
                  setFile(null);
                  setValue('');
                  setError(null);
                }}
              >
                {t('apiKeys.cancel')}
              </Button>
            )}
            {error && <Refusal className="basis-full">{error}</Refusal>}
          </form>
        )}
      </DemoLock>
      {/* On the body, for the reason given on the API key's. */}
      {removing &&
        createPortal(
          <ConfirmDeleteDialog
            title={t('credential.removeTitle')}
            name={t(`providers.${providerKey}.name`)}
            facts={badge.text}
            bodySuffix={t('credential.removeBody')}
            confirmLabel={t('credential.remove')}
            pendingLabel={t('credential.removing')}
            error={removeError}
            pending={remove.isPending}
            onCancel={() => setRemoving(false)}
            onConfirm={() => remove.mutate()}
          />,
          document.body,
        )}
    </Card>
  );
}
