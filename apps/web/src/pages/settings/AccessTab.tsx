import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { API_KEY_SCOPES, API_KEY_SCOPE_LABELS, type ApiKeyScope } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { useAuth } from '../../auth/AuthProvider';
import { formatDate } from '../../lib/preferences';
import { copyText } from '../../lib/clipboard';
import { Button, Card, DateField, Refusal, TextField } from '../../components/ui';
import { useRefusalFocus } from '../../lib/useRefusalFocus';
import { LoadError } from '../../components/LoadError';
import { ConfirmDeleteDialog } from '../../components/ConfirmDeleteDialog';
import { DemoLock } from '../../components/DemoLock';
import { useBankSync } from '../../components/BankSync';
import { IconCheck, IconEdit, IconEye, IconFileUp } from '../../components/icons';

interface CredentialInfo {
  provider: string;
  label: string | null;
  hint: string | null;
  configured: boolean;
  readable: boolean;
  updatedAt: string;
}

/**
 * One card, because one key is read. A field for CoinGecko or OpenFIGI stored what the
 * reader pasted and handed it to nobody: those two APIs are reached with
 * COINGECKO_DEMO_KEY and OPENFIGI_API_KEY from the environment, and both answer without
 * a key at all. Mirrors `CREDENTIAL_PROVIDERS`, which is what the API accepts.
 */
const PROVIDER_KEYS = ['moralis'] as const;

/**
 * "Access": every key that crosses the boundary of this instance, in both directions, and
 * nothing else.
 *
 * A tab of its own and not the bottom of "Security": those cards answer "is my account
 * mine", these answer "what can reach my figures, and how far in". Both are credentials,
 * but a reader does not arrive looking for a credential, they arrive looking for the key
 * they gave a script.
 *
 * The programmatic keys come first because they are the ones a reader comes here to make
 * or revoke; the provider key follows, being set once and forgotten.
 */
export function AccessTab() {
  const { t } = useTranslation('settings');
  const { data: creds } = useQuery({
    queryKey: qk.credentials(),
    queryFn: () => api.get<CredentialInfo[]>('/credentials'),
  });
  const bankSync = useBankSync();
  const keys = bankSync?.enabled ? [...PROVIDER_KEYS, 'enablebanking'] : PROVIDER_KEYS;
  return (
    <div className="flex flex-col gap-4">
      {/* Two halves, each named, because "a key" means two opposite things on this page
          and a reader who mixes them up types a provider key into a field that hashes it.
          The headings say the direction rather than the object.

          Text and not `<h2>`: the cards below each carry one already. */}
      <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">
        {t('access.inboundSection')}
      </p>
      <ApiKeysCard />
      <div className="mt-2">
        <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">
          {t('access.outboundSection')}
        </p>
        <p className="mt-2 text-sm text-ink-soft">{t('access.outboundHelp')}</p>
        {/* Above the provider card and not at the top of the tab, because the
            sentence is about these rows only: the API keys above are hashed rather than
            encrypted and no backup carries them, while `exportSecrets` decrypts these into
            a sealed backup. */}
        <p className="mt-2 text-sm text-ink-soft">{t('providers.encryption')}</p>
      </div>
      {keys.map((key) => (
        <CredentialCard
          key={key}
          providerKey={key}
          current={creds?.find((c) => c.provider === key)}
        />
      ))}
    </div>
  );
}

interface ApiKeyInfo {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}
interface CreatedApiKey extends ApiKeyInfo {
  key: string;
}

/**
 * A scope either reads or writes, and the suffix is the whole test: the shared list in
 * api-keys.ts spells every one of them `<subject>:read` or `<subject>:write`. Splitting on
 * the suffix rather than on a second hand-kept list is what makes a scope added there turn
 * up in the right group here.
 */
const isWriteScope = (scope: string) => scope.endsWith(':write');
const READ_SCOPES = API_KEY_SCOPES.filter((s) => !isWriteScope(s));
const WRITE_SCOPES = API_KEY_SCOPES.filter(isWriteScope);

/**
 * What a key is allowed to do, in one line, before its scopes are read one by one: read
 * scopes and write scopes drawn as the same grey pill make answering "is this key
 * read-only" a matter of knowing which labels mean writing, and a key whose reach cannot
 * be read is a key nobody dares use.
 *
 * The two states differ by shape first, an eye against a pencil, which survives greyscale
 * and colour blindness, with the colour seconding it. `--negative` is the ink with no
 * filled pill under it, for the reason measured in AdminTab.tsx. Red is not saying "wrong"
 * here, it is saying "this is the one whose leak writes into your accounts".
 */
function KeyReach({ scopes, className }: { scopes: string[]; className?: string }) {
  const { t } = useTranslation('settings');
  const writes = scopes.some(isWriteScope);
  const Icon = writes ? IconEdit : IconEye;
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium',
        writes ? 'text-negative' : 'text-ink-soft',
        className,
      )}
    >
      <Icon width={13} height={13} aria-hidden="true" />
      {writes ? t('apiKeys.reachWrite') : t('apiKeys.reachRead')}
    </span>
  );
}

function ApiKeysCard() {
  const { t } = useTranslation('settings');
  const qc = useQueryClient();
  const {
    data: keys,
    isError: keysFailed,
    isFetching: keysFetching,
    refetch: refetchKeys,
  } = useQuery({
    queryKey: qk.apiKeys(),
    queryFn: () => api.get<ApiKeyInfo[]>('/api-keys'),
  });

  // Creation form state.
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<ApiKeyScope[]>([]);
  const [expiresAt, setExpiresAt] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [scopesMissing, setScopesMissing] = useState(false);
  const [form, refused] = useRefusalFocus();
  // The freshly minted raw key, shown once until dismissed.
  const [fresh, setFresh] = useState<CreatedApiKey | null>(null);
  const [copied, setCopied] = useState(false);
  const [toRevoke, setToRevoke] = useState<ApiKeyInfo | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  const invalidate = () => qc.invalidateQueries({ queryKey: qk.apiKeys() });

  const create = useMutation({
    mutationFn: () =>
      api.post<CreatedApiKey>('/api-keys', {
        name: name.trim(),
        scopes,
        ...(expiresAt ? { expiresAt: new Date(expiresAt).toISOString() } : {}),
      }),
    onSuccess: (k) => {
      setFresh(k);
      setCreating(false);
      setName('');
      setScopes([]);
      setExpiresAt('');
      setError(null);
      setCopied(false);
      void invalidate();
    },
    onError: (e) => {
      setError(e instanceof ApiError ? e.message : t('common:actionError'));
      refused();
    },
  });

  const revoke = useMutation({
    mutationFn: (id: string) => api.del(`/api-keys/${id}`),
    onSuccess: () => {
      setToRevoke(null);
      void invalidate();
    },
    onError: (e) => setRevokeError(e instanceof ApiError ? e.message : t('common:actionError')),
  });

  function toggleScope(s: ApiKeyScope) {
    setScopes((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));
  }

  async function copyFresh() {
    if (!fresh) return;
    setCopied(await copyText(fresh.key));
  }

  const { user } = useAuth();
  const isDemo = user?.isDemo ?? false;
  function submit() {
    setError(null);
    setScopesMissing(scopes.length === 0);
    if (scopes.length === 0) return refused();
    create.mutate();
  }

  /** Written once, drawn at the right of the heading or inside the veil. */
  const newKeyButton =
    !creating && !fresh ? (
      <Button className="ml-auto" onClick={() => setCreating(true)}>
        {t('apiKeys.new')}
      </Button>
    ) : null;

  const scopeBox = (s: ApiKeyScope) => (
    <label
      key={s}
      className="flex cursor-pointer items-start gap-3 rounded-[var(--radius-sm)] border border-line px-3 py-2 hover:bg-surface-2 pointer-coarse:min-h-9"
    >
      <input
        type="checkbox"
        // The scope it stands for, so the box says which permission it is in the
        // form data and not only in the label beside it.
        value={s}
        className="mt-0.5 accent-[var(--color-brand)]"
        checked={scopes.includes(s)}
        onChange={() => {
          setScopesMissing(false);
          toggleScope(s);
        }}
        aria-invalid={scopesMissing || undefined}
        aria-describedby={scopesMissing ? 'apikey-scopes-missing' : undefined}
      />
      <span className="min-w-0">
        {/* The label a reader recognises, and the name every other page calls this
            permission by. The documentation asks for a key carrying `dashboard:read`
            and this form offered nine boxes marked Comptes, Synthèse, Positions and so
            on, with the technical name written nowhere on the screen — so the one step
            whose own warning says a missing box is only noticed later, as a 403, was
            also the step where the reader had to guess which box was meant. */}
        <span className="block text-sm font-medium">
          {API_KEY_SCOPE_LABELS[s].label}{' '}
          <code className="font-mono text-xs font-normal text-ink-faint">{s}</code>
        </span>
        <span className="block text-xs text-ink-faint">{API_KEY_SCOPE_LABELS[s].help}</span>
      </span>
    </label>
  );

  return (
    <Card className="animate-rise">
      {/* `sm:flex-1` on the text and `ml-auto` on the button, which are two halves of
          one rule: from `sm` up the description shrinks rather than pushing the action
          onto a line of its own, and below it the row wraps, where `ml-auto` keeps the
          action at the right edge instead of falling back to the left. Not `flex-1` at
          every width: on a phone it left the description a narrow column beside an
          empty half-row. */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 sm:flex-1">
          <h2 className="font-display text-lg tracking-tight">{t('apiKeys.title')}</h2>
          <p className="mt-1 text-sm text-ink-soft">{t('apiKeys.description')}</p>
        </div>
        {!isDemo && newKeyButton}
      </div>

      {/* A key minted on the demonstration would open an API that lives in the visitor's
          tab and nowhere else. So the whole of the card under its heading goes behind the
          veil, the button moving out of the heading row to join it. */}
      <DemoLock className="mt-4">
        {isDemo && newKeyButton && <div className="mb-4 flex">{newKeyButton}</div>}

        {/* Freshly created key: shown exactly once. */}
        {fresh && (
          <div className="mt-4 rounded-[var(--radius-sm)] border bg-brand-soft p-4">
            <p className="text-sm font-medium text-brand">{t('apiKeys.copyNow')}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 break-all rounded-[var(--radius-sm)] bg-surface px-3 py-2 font-mono text-sm">
                {fresh.key}
              </code>
              <Button onClick={copyFresh}>
                {copied ? t('apiKeys.copied') : t('apiKeys.copy')}
              </Button>
            </div>
            {/* The one moment this sentence is worth reading is the one moment the
              secret is on screen. It was written for this card and rendered nowhere
              until now. */}
            <p className="mt-3 text-xs text-ink-soft">{t('apiKeys.warning')}</p>
            <div className="mt-3 flex justify-end">
              <Button variant="ghost" onClick={() => setFresh(null)}>
                {t('apiKeys.copiedDone')}
              </Button>
            </div>
          </div>
        )}

        {/* Creation form. */}
        {creating && (
          <form
            ref={form}
            onSubmit={(e) => {
              e.preventDefault();
              if (!create.isPending) submit();
            }}
            className="mt-4 flex flex-col gap-4 border-t border-line pt-4"
          >
            <TextField
              id="apikey-name"
              label={t('apiKeys.nameLabel')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('apiKeys.namePlaceholder')}
              spellCheck={false}
              autoComplete="off"
              required
            />
            {/* The two groups are the answer to the same question the list of keys
              answers above: which of these lets the holder change something. They are
              named and separated rather than mixed into one column of nine identical
              boxes, so the choice is made knowingly instead of by reading nine help
              lines to the end. The write heading is not conditional: it says what the
              group costs before anything in it is ticked. */}
            <fieldset className="min-w-0">
              <legend className="mb-2 block text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('apiKeys.scopesLabel')}
              </legend>
              {scopesMissing && (
                <p id="apikey-scopes-missing" role="alert" className="mb-2 text-sm text-negative">
                  {t('apiKeys.scopesMissing')}
                </p>
              )}
              <p className="mb-2 text-sm font-medium">{t('apiKeys.readGroup')}</p>
              <div className="flex flex-col gap-2">{READ_SCOPES.map(scopeBox)}</div>
              <p className="mt-4 mb-1 flex items-center gap-1.5 text-sm font-medium text-negative">
                <IconEdit width={14} height={14} aria-hidden="true" />
                {t('apiKeys.writeGroup')}
              </p>
              <p className="mb-2 text-xs text-ink-soft">{t('apiKeys.writeGroupHelp')}</p>
              <div className="flex flex-col gap-2">{WRITE_SCOPES.map(scopeBox)}</div>
            </fieldset>
            <div className="sm:max-w-xs">
              <DateField
                id="apikey-expiry"
                label={t('apiKeys.expiryLabel')}
                value={expiresAt}
                onChange={setExpiresAt}
              />
            </div>
            {/* Cancel then create, at the right edge of the card like every other action
              row in the settings, and the refusal to their left rather than past them. */}
            <div className="flex flex-wrap items-center justify-end gap-3">
              {error && <Refusal>{error}</Refusal>}
              <Button
                variant="ghost"
                onClick={() => {
                  setCreating(false);
                  setError(null);
                }}
              >
                {t('apiKeys.cancel')}
              </Button>
              <Button type="submit" busy={create.isPending}>
                {t('apiKeys.create')}
              </Button>
            </div>
          </form>
        )}

        {/* Existing keys. */}
        <div className="mt-4 border-t border-line pt-4">
          {keys && keys.length > 0 ? (
            <ul className="flex flex-col divide-y divide-line">
              {keys.map((k) => (
                <li key={k.id} className="flex items-start justify-between gap-3 py-3 first:pt-0">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      {k.name}
                      <span className="ml-2 font-mono text-xs text-ink-faint">{k.prefix}…</span>
                    </p>
                    {/* The reach leads the row of scopes rather than sitting beside the
                      name: on a 390px screen the name and its prefix already fill their
                      line, and a reader scanning several keys wants the one-word answer
                      in the same column each time. The scopes that write follow it in
                      the same ink, so the summary and the detail cannot disagree. */}
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                      <KeyReach scopes={k.scopes} />
                      {[...k.scopes]
                        .sort((a, b) => Number(isWriteScope(b)) - Number(isWriteScope(a)))
                        .map((s) => (
                          <span
                            key={s}
                            className={clsx(
                              'rounded-full px-2 py-0.5 text-xs',
                              isWriteScope(s)
                                ? 'border text-negative'
                                : 'bg-surface-2 text-ink-soft',
                            )}
                          >
                            {API_KEY_SCOPE_LABELS[s as ApiKeyScope]?.label ?? s}{' '}
                            {/* The name itself, beside its label here too: a reader
                                checking whether a key already carries the permission a
                                page asked for by name has nothing else to compare. */}
                            <span className="font-mono opacity-70">{s}</span>
                          </span>
                        ))}
                    </div>
                    <p className="mt-1 text-xs text-ink-faint">
                      {k.lastUsedAt
                        ? t('apiKeys.lastUsed', { date: formatDate(k.lastUsedAt) })
                        : t('apiKeys.neverUsed')}
                      {' · '}
                      {k.expiresAt
                        ? t('apiKeys.expiresOn', { date: formatDate(k.expiresAt) })
                        : t('apiKeys.neverExpires')}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setRevokeError(null);
                      setToRevoke(k);
                    }}
                    aria-label={t('apiKeys.revokeNamed', { name: k.name })}
                    className="shrink-0 text-xs text-ink-faint hover:text-negative"
                  >
                    {t('apiKeys.revoke')}
                  </button>
                </li>
              ))}
            </ul>
          ) : keysFailed ? (
            /* "Aucune clé pour l'instant" over a list that could not be read is how a
            reader concludes their keys were revoked and mints new ones. */
            <LoadError inline onRetry={() => void refetchKeys()} retrying={keysFetching} />
          ) : (
            <p className="text-sm text-ink-faint">{t('apiKeys.empty')}</p>
          )}
        </div>
      </DemoLock>
      {/* On the body: the card's entrance transform would otherwise contain the fixed
          backdrop and clip the dialog to the card. */}
      {toRevoke &&
        createPortal(
          <ConfirmDeleteDialog
            title={t('apiKeys.revokeTitle')}
            name={toRevoke.name}
            facts={`${toRevoke.prefix}… · ${
              toRevoke.lastUsedAt
                ? t('apiKeys.lastUsed', { date: formatDate(toRevoke.lastUsedAt) })
                : t('apiKeys.neverUsed')
            }`}
            bodySuffix={t('apiKeys.revokeBody')}
            confirmLabel={t('apiKeys.revoke')}
            pendingLabel={t('apiKeys.revoking')}
            error={revokeError}
            pending={revoke.isPending}
            onCancel={() => setToRevoke(null)}
            onConfirm={() => revoke.mutate(toRevoke.id)}
          />,
          document.body,
        )}
    </Card>
  );
}

function CredentialCard({
  providerKey,
  current,
}: {
  providerKey: string;
  current?: CredentialInfo;
}) {
  const { t } = useTranslation('settings');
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
          <p className="mt-1 text-sm text-ink-soft">{t(`providers.${providerKey}.help`)}</p>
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
