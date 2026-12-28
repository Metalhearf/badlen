import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { HAND_OVER_FIELD_MAX } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import type { AccountRow } from '../../lib/accounts';
import { accountTypeLabel } from '../../lib/assetClasses';
import { activeLocale, formatEur } from '../../lib/format';
import { spellDate } from '../../lib/date';
import { MoneyText } from '../../lib/privacy';
import { useRefusalFocus } from '../../lib/useRefusalFocus';
import { Button, Card, CardSkeleton, Refusal, Saved, Switch } from '../../components/ui';
import { IconPrinter } from '../../components/icons';
import { DemoLock } from '../../components/DemoLock';
import { failureOf, LoadError } from '../../components/LoadError';
import { STATIC_DEMO } from '../../demo/staticDemo';

interface Letter {
  note: string;
  contacts: string;
  papers: string;
  untracked: string;
  showAmounts: boolean;
  excluded: string[];
  updatedAt: string | null;
}

const FIELDS = ['note', 'contacts', 'papers', 'untracked'] as const;

// The order the boxes were ticked in is no change to the letter.
const same = (a: Letter, b: Letter) =>
  JSON.stringify({ ...a, excluded: [...a.excluded].sort() }) ===
  JSON.stringify({ ...b, excluded: [...b.excluded].sort() });

export function LetterCard() {
  const saved = useQuery({ queryKey: qk.handOver(), queryFn: () => api.get<Letter>('/hand-over') });
  const accounts = useQuery({
    queryKey: qk.accounts(),
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  const failure = failureOf(saved) ?? failureOf(accounts);
  if (failure) return <LoadError {...failure} />;
  if (!saved.data || !accounts.data) return <CardSkeleton lines={6} />;
  return <LetterForm saved={saved.data} accounts={accounts.data} />;
}

function LetterForm({ saved, accounts }: { saved: Letter; accounts: AccountRow[] }) {
  const { t } = useTranslation('settings');
  const qc = useQueryClient();
  // Unsaved typing survives a tab change in the query cache, which logout empties.
  const [draft, setDraft] = useState(() => qc.getQueryData<Letter>(qk.handOverDraft()) ?? saved);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [form, refused] = useRefusalFocus();

  const save = useMutation({
    mutationFn: ({ updatedAt: _, ...letter }: Letter) => api.put<Letter>('/hand-over', letter),
    onSuccess: (letter) => {
      qc.setQueryData(qk.handOver(), letter);
      setDraft(letter);
      setErr(null);
    },
    onError: (e) => {
      setMsg(null);
      setErr(e instanceof ApiError ? e.message : t('common:actionError'));
      refused();
    },
  });

  const dirty = !same(draft, saved);
  // On every keystroke: an unmount cleanup is not reliable for this.
  useEffect(() => {
    qc.setQueryDefaults(qk.handOverDraft(), { gcTime: Infinity });
    if (dirty) qc.setQueryData(qk.handOverDraft(), draft);
    else qc.removeQueries({ queryKey: qk.handOverDraft() });
  }, [qc, dirty, draft]);
  const listed = accounts.filter((a) => !a.archived);
  const set = (patch: Partial<Letter>) => {
    setMsg(null);
    setDraft({ ...draft, ...patch });
  };
  const toggle = (id: string) =>
    set({
      excluded: draft.excluded.includes(id)
        ? draft.excluded.filter((x) => x !== id)
        : [...draft.excluded, id],
    });

  // The tab opens on the click, before any await, or a browser takes it for a pop-up. The
  // request before it renews an expired session, which the PDF's own address cannot do.
  // A navigation carries no Accept-Language of the app's choosing, so the language rides along.
  const open = async () => {
    const url = `/api/hand-over/letter?lang=${activeLocale()}`;
    const tab = window.open('', '_blank');
    try {
      if (dirty) await save.mutateAsync(draft);
      else await api.get('/hand-over');
      if (tab) tab.location.href = url;
      else window.location.assign(url);
    } catch {
      tab?.close();
    }
  };

  return (
    <Card className="animate-rise">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="font-display text-lg tracking-tight">{t('letter.title')}</h2>
        {draft.updatedAt && (
          <span className="text-xs text-ink-faint">
            {t('letter.reviewed', { date: spellDate(draft.updatedAt) })}
          </span>
        )}
      </div>
      <p className="text-sm text-ink-soft">{t('letter.intro')}</p>

      <DemoLock className="mt-4">
        <form
          ref={form}
          className="mt-4 flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (dirty && !save.isPending)
              save.mutate(draft, { onSuccess: () => setMsg(t('letter.saved')) });
          }}
        >
          <p className="rounded-[var(--radius-sm)] bg-surface-2 p-4 text-sm text-ink-soft">
            {t('letter.rules')}
          </p>
          {FIELDS.map((field) => (
            <label key={field} className="flex flex-col gap-1.5" htmlFor={`letter-${field}`}>
              <span className="text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t(`letter.${field}`)}
              </span>
              <textarea
                id={`letter-${field}`}
                rows={3}
                maxLength={HAND_OVER_FIELD_MAX}
                placeholder={t(`letter.${field}Placeholder`)}
                value={draft[field]}
                onChange={(e) => set({ [field]: e.target.value })}
                className="rounded-[var(--radius-sm)] border border-line bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-faint"
              />
            </label>
          ))}

          <div className="flex flex-wrap items-center justify-end gap-3">
            {dirty && !msg && (
              <span className="text-xs text-ink-faint">{t('profile:situation.unsaved')}</span>
            )}
            {msg && <Saved>{msg}</Saved>}
            {err && <Refusal>{err}</Refusal>}
            <Button type="submit" disabled={!dirty} busy={save.isPending}>
              {t('letter.save')}
            </Button>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 id="letter-accounts" className="font-display text-sm font-medium tracking-tight">
                {t('letter.accounts')}
              </h3>
              <p className="text-xs text-ink-faint">{t('letter.accountsHint')}</p>
            </div>
            <span className="flex items-center gap-2 text-sm text-ink-soft">
              <span id="letter-amounts">{t('letter.showAmounts')}</span>
              <Switch
                checked={draft.showAmounts}
                onChange={(showAmounts) => set({ showAmounts })}
                labelledBy="letter-amounts"
              />
            </span>
          </div>
          {listed.length === 0 ? (
            <p className="text-sm text-ink-faint">{t('letter.noAccounts')}</p>
          ) : (
            <ul aria-labelledby="letter-accounts" className="flex flex-col gap-1.5">
              {listed.map((a) => (
                <li key={a.id}>
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-[var(--radius-sm)] border border-line px-3 py-2 text-sm hover:bg-surface-2 pointer-coarse:min-h-11">
                    <input
                      type="checkbox"
                      className="mt-0.5 accent-[var(--brand)]"
                      checked={!draft.excluded.includes(a.id)}
                      onChange={() => toggle(a.id)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-ink">{a.name}</span>
                      <span className="block text-xs text-ink-faint">
                        {[a.institution, accountTypeLabel(a.type)].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    {draft.showAmounts && (
                      <span className="tnum shrink-0 text-ink-soft">
                        <MoneyText>{formatEur(a.valueEur)}</MoneyText>
                      </span>
                    )}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </form>
      </DemoLock>

      {/* The PDF is a page the browser opens itself, which the static demonstration cannot answer. */}
      {!STATIC_DEMO && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <p className="min-w-0 flex-1 basis-60 text-xs text-ink-faint">{t('letter.printHint')}</p>
          <Button variant="outline" onClick={() => void open()}>
            <IconPrinter width={16} height={16} aria-hidden />
            {t('letter.open')}
          </Button>
        </div>
      )}
    </Card>
  );
}
