import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../auth/AuthProvider';
import { Button, Card, TextField } from '../../components/ui';
import { DemoLock } from '../../components/DemoLock';
import { PasswordRule } from '../../components/PasswordRule';
import { PASSWORD_MIN_LENGTH, passwordLength } from '@badlen/shared';

export function PasswordCard() {
  const { t } = useTranslation('settings');
  const { user } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: () => api.post('/auth/password', { currentPassword: current, newPassword: next }),
    onSuccess: () => {
      setErr(null);
      setCurrent('');
      setNext('');
      setConfirm('');
      setMsg(t('password.changed'));
    },
    onError: (e) => {
      setMsg(null);
      setErr(e instanceof ApiError ? e.message : t('common:actionError'));
    },
  });

  const mismatch = confirm.length > 0 && next !== confirm;
  // `passwordLength` and not `.length`: the server counts code points, and a pre-check
  // counting UTF-16 units lights the button up for a password of emoji four short of the
  // minimum, then lets the refusal arrive from somewhere else entirely.
  const canSubmit =
    current.length > 0 &&
    passwordLength(next) >= PASSWORD_MIN_LENGTH &&
    next === confirm &&
    !mut.isPending;

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('password.title')}</h2>
      <DemoLock>
        <div className="grid grid-cols-3 gap-4 max-sm:grid-cols-1">
          <TextField
            id="pw-cur"
            label={t('password.current')}
            type="password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            autoComplete="current-password"
          />
          <TextField
            id="pw-new"
            label={t('password.new')}
            type="password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            minLength={PASSWORD_MIN_LENGTH}
            aria-describedby="pw-rule"
            autoComplete="new-password"
          />
          <TextField
            id="pw-cfm"
            label={t('password.confirm')}
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            minLength={PASSWORD_MIN_LENGTH}
            autoComplete="new-password"
          />
        </div>
        {/* Under the row rather than under the middle field: at one column the three
          boxes stack, and a rule sitting between "new" and "confirm" would read as
          belonging to whichever one the eye landed on. */}
        <PasswordRule id="pw-rule" password={next} owner={user ?? undefined} />
        <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
          {mismatch && (
            <span role="alert" className="text-sm text-negative">
              {t('password.mismatch')}
            </span>
          )}
          {msg && (
            <span role="status" className="text-sm text-positive">
              {msg}
            </span>
          )}
          {err && (
            <span role="alert" className="text-sm text-negative">
              {err}
            </span>
          )}
          <Button onClick={() => mut.mutate()} disabled={!canSubmit}>
            {mut.isPending ? '…' : t('password.submit')}
          </Button>
        </div>
      </DemoLock>
    </Card>
  );
}
