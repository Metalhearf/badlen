import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../auth/AuthProvider';
import { Button, Card, Refusal, TextField } from '../../components/ui';
import { useRefusalFocus } from '../../lib/useRefusalFocus';
import { DemoLock } from '../../components/DemoLock';

export function ProfileCard() {
  const { t } = useTranslation('settings');
  const { user, refresh } = useAuth();
  const [username, setUsername] = useState(user?.username ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [form, refused] = useRefusalFocus();

  const mut = useMutation({
    mutationFn: () => api.patch('/auth/me', { username, email }),
    onSuccess: async () => {
      setErr(null);
      await refresh();
      setMsg(t('profile.saved'));
    },
    onError: (e) => {
      setMsg(null);
      setErr(e instanceof ApiError ? e.message : t('common:actionError'));
      refused();
    },
  });

  const dirty = username !== user?.username || email !== user?.email;

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('profile.title')}</h2>
      {/* The heading stays outside the veil: `inert` takes its subtree out of the
          accessibility tree along with the tab order, so the name comes first, then the
          sentence saying why the rest is locked. */}
      <DemoLock>
        <form
          ref={form}
          onSubmit={(e) => {
            e.preventDefault();
            if (dirty && !mut.isPending) mut.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
            <TextField
              id="p-username"
              label={t('profile.username')}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              spellCheck={false}
            />
            <TextField
              id="p-email"
              label={t('profile.email')}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              spellCheck={false}
            />
          </div>
          {/* The action sits at the right edge of the card, and whatever the card has to
          say about it stays to its left, in reading order: the answer is met on the way
          to the button rather than past it. */}
          <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
            {msg && (
              <span role="status" className="text-sm text-positive">
                {msg}
              </span>
            )}
            {err && <Refusal>{err}</Refusal>}
            <Button type="submit" disabled={!dirty} busy={mut.isPending}>
              {t('profile.save')}
            </Button>
          </div>
        </form>
      </DemoLock>
    </Card>
  );
}
