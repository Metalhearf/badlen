import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../lib/api';
import { spellDate } from '../lib/date';
import { downloadBlob } from '../lib/download';
import { Button, Spinner, TextField } from '../components/ui';
import { AuthCard } from './PasswordReset';

// The pages the relay's mails lead to. A link only shows a page: every act is a pressed
// button, because some mail filters open links on their own to inspect them.

function useLink() {
  const [params] = useSearchParams();
  return params.get('jeton') ?? '';
}

function useAct() {
  const { t } = useTranslation('settings');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 410
          ? t('relayPage.linkInvalid')
          : e instanceof ApiError
            ? e.message
            : t('common:actionError'),
      );
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, act };
}

function Failure({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="mb-4 text-sm text-negative">
      {text}
    </p>
  ) : null;
}

/** "I am here", from a reminder. */
export function AliveLink() {
  const { t } = useTranslation('settings');
  const token = useLink();
  const { busy, error, act } = useAct();
  const [done, setDone] = useState(false);
  return (
    <AuthCard>
      <h1 className="font-display text-2xl tracking-tight">{t('relayPage.aliveTitle')}</h1>
      {done ? (
        <p role="status" className="mt-2 text-sm text-ink-soft">
          {t('relayPage.aliveDone')}
        </p>
      ) : (
        <>
          <p className="mb-8 mt-1 text-sm text-ink-soft">{t('relayPage.aliveBody')}</p>
          <Failure text={error} />
          <Button
            className="w-full"
            busy={busy}
            onClick={async () => {
              if (await act(() => api.post('/hand-over/alive/link', { token }))) setDone(true);
            }}
          >
            {t('relayPage.aliveButton')}
          </Button>
        </>
      )}
    </AuthCard>
  );
}

/** The relative confirms their address, or declines the role. */
export function RelativeConfirm() {
  const { t } = useTranslation('settings');
  const token = useLink();
  const { busy, error, act } = useAct();
  const [done, setDone] = useState<'confirm' | 'decline' | null>(null);
  const [pressed, setPressed] = useState<'confirm' | 'decline' | null>(null);
  const answer = async (choice: 'confirm' | 'decline') => {
    setPressed(choice);
    if (await act(() => api.post(`/hand-over/relay/${choice}`, { token }))) setDone(choice);
  };
  return (
    <AuthCard>
      <h1 className="font-display text-2xl tracking-tight">{t('relayPage.confirmTitle')}</h1>
      {done ? (
        <p role="status" className="mt-2 text-sm text-ink-soft">
          {t(done === 'confirm' ? 'relayPage.confirmed' : 'relayPage.declined')}
        </p>
      ) : (
        <>
          <p className="mb-8 mt-1 text-sm text-ink-soft">{t('relayPage.confirmBody')}</p>
          <Failure text={error} />
          <Button
            className="w-full"
            busy={busy && pressed === 'confirm'}
            disabled={busy && pressed !== 'confirm'}
            onClick={() => void answer('confirm')}
          >
            {t('relayPage.confirmButton')}
          </Button>
          <Button
            variant="ghost"
            className="mt-3 w-full"
            busy={busy && pressed === 'decline'}
            disabled={busy && pressed !== 'decline'}
            onClick={() => void answer('decline')}
          >
            {t('relayPage.declineButton')}
          </Button>
        </>
      )}
    </AuthCard>
  );
}

interface Dossier {
  holder: string;
  until: string;
  needsCode: boolean;
}

/** The relative's online copy: what to do first, then the letter itself, behind the code. */
export function RelativeDossier() {
  const { t } = useTranslation('settings');
  const token = useLink();
  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [code, setCode] = useState('');
  const { busy, error, act } = useAct();

  useEffect(() => {
    void act(() => api.post<Dossier>('/hand-over/dossier', { token }).then(setDossier));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one request per link: `act` is a new function every render
  }, [token]);

  const download = async (e: FormEvent) => {
    e.preventDefault();
    await act(async () => {
      const pdf = await api.postForFile('/hand-over/dossier/letter', {
        token,
        ...(dossier?.needsCode && { code }),
      });
      downloadBlob(t('relayPage.filename'), pdf);
    });
  };

  return (
    <AuthCard>
      <h1 className="font-display text-2xl tracking-tight">{t('relayPage.dossierTitle')}</h1>
      {!dossier ? (
        busy ? (
          <Spinner />
        ) : (
          <Failure text={error} />
        )
      ) : (
        <form onSubmit={(e) => void download(e)} className="mt-1 flex flex-col gap-4">
          <p className="text-sm text-ink-soft">
            {t('relayPage.dossierBy', {
              holder: dossier.holder,
              date: spellDate(dossier.until),
            })}
          </p>
          <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm text-ink-soft">
            <li>{t('relayPage.first')}</li>
            <li>{t('relayPage.second')}</li>
            <li>{t('relayPage.third', { holder: dossier.holder })}</li>
          </ol>
          {dossier.needsCode && (
            <TextField
              id="dossier-code"
              label={t('relayPage.code')}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              className="font-mono uppercase"
            />
          )}
          <Failure text={error} />
          <Button type="submit" busy={busy} disabled={dossier.needsCode && !code.trim()}>
            {t('relayPage.download')}
          </Button>
          <p className="text-xs text-ink-faint">
            {t('relayPage.logged', { holder: dossier.holder })}
          </p>
        </form>
      )}
    </AuthCard>
  );
}
