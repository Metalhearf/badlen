import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { api, ApiError } from '../../lib/api';
import { composing } from '../../lib/ime';
import { qk } from '../../lib/queryKeys';
import { useAuth } from '../../auth/AuthProvider';
import { downloadBlob } from '../../lib/download';
import { backupFileName } from '../../lib/backup';
import { resetAchievements, useAchievements } from '../../lib/achievements';
import {
  lessonsDone,
  resetCourseProgress,
  useCourseSync,
  useProgress,
} from '../../lib/courseProgress';
import { COURSE_LESSONS, COURSE_OUTLINE } from '../../lib/courseOutline';
import { Button, Card, Refusal, Spinner, TextField } from '../../components/ui';
import { useRefusalFocus } from '../../lib/useRefusalFocus';
import { TierRing } from '../../components/progress/TierRing';
import { DemoLock } from '../../components/DemoLock';
import { STATIC_DEMO } from '../../demo/staticDemo';
import { SecondFactorFields, useSecondFactor, useTotpEnabled } from './SecondFactor';

/** Given to every account on sign-up, so it is not counted as progress. */
const GIVEN_ON_SIGN_UP = 'account_created';

/** What DELETE /data/financial answers with: what went, table by table. */
interface WipeReport {
  deleted: Record<string, number>;
}

/** The server's answer to whether this account may delete itself. */
interface AccountDeletion {
  allowed: boolean;
  blockedBy?: 'demo' | 'lastAdmin';
  lastRealUser: boolean;
}

/** What a confirmation asks for beyond the click; a row with none still confirms. */
type Demand = 'password' | 'username' | 'secondFactor';

/** The body an action's request carries: whatever its own demands produced, and nothing else. */
interface Proof {
  password?: string;
  code?: string;
  recoveryCode?: string;
}

/** One destructive gesture: what it erases, what it keeps, what it asks for, and the call. */
interface DangerAction {
  id: string;
  /** The name of the gesture, and the label of the button that opens it. */
  title: string;
  action: string;
  /** What disappears and what survives: the second is how a reader picks a row. */
  loses: string;
  keeps: string;
  /** Announced on the row, before anything is opened. */
  demands: Demand[];
  /** Prose inside the confirmation, above the fields. */
  notes: string[];
  /** Said in the ink of a refusal inside the confirmation, and announced. */
  warning?: string;
  /** Shown inside the confirmation: the figures this gesture is about to take. */
  recap?: ReactNode;
  /** Offer a full backup at the moment of the gesture, not only at the top of the tab. */
  offersBackup: boolean;
  /** The label of the button that finishes it. */
  confirmAction: string;
  /** A reason this row cannot be offered at all, in place of its button. */
  blocked?: string;
  /** Still deciding whether it may be offered: the button is drawn, and shut. */
  pending?: boolean;
  /** Does it. Answers with the sentence to show afterwards, or null when the page leaves. */
  run: (proof: Proof) => Promise<string | null>;
}

/**
 * The reader's progress, shown inside the confirmation that would erase it. Course counts
 * come from `courseOutline.ts` so the settings chunk does not pull in the course.
 */
function ProgressRecap() {
  const { t } = useTranslation('settings');
  const { t: tp } = useTranslation('progress');
  const { data } = useAchievements();
  const progress = useProgress();
  // The course position mirrors to the API; without this a second device shows it empty.
  useCourseSync();

  if (!data) return null;

  const lessonsRead = COURSE_OUTLINE.reduce((n, c) => n + lessonsDone(progress, c.lessons), 0);
  const earned = data.tiers
    .flatMap((x) => x.achievements)
    .filter((a) => a.done && a.key !== GIVEN_ON_SIGN_UP).length;

  // A sentence, not an empty ring that reads as a failed load.
  if (!earned && !lessonsRead) {
    return (
      <p className="mt-3 w-fit max-w-full rounded-[var(--radius-sm)] bg-surface px-3 py-2.5 text-sm text-ink-soft">
        {t('danger.recapEmpty')}
      </p>
    );
  }

  return (
    <div className="mt-3 flex w-fit max-w-full items-center gap-4 rounded-[var(--radius-sm)] bg-surface px-3 py-2.5">
      <TierRing pct={data.pct} size={48} stroke={4}>
        <span className="tnum text-[0.72rem] text-ink max-md:text-xs">
          {tp('percent', { pct: data.pct })}
        </span>
      </TierRing>
      <div className="min-w-0 flex-1">
        <p className="font-medium text-[0.7rem] tracking-wider text-ink-faint uppercase max-md:text-xs">
          {data.reachedTier > 0
            ? tp('currentTier', { name: tp(`tiers.${data.reachedTier}.name`) })
            : tp('noTierYet')}
        </p>
        <p className="mt-0.5 text-sm text-ink">
          {tp('overall', { done: data.done, total: data.total })}
        </p>
        <p className="text-sm text-ink-soft">
          {t('danger.recapCourse', { count: lessonsRead, total: COURSE_LESSONS })}
        </p>
      </div>
    </div>
  );
}

const DANGER_RUN = ['danger-zone-run'];

/**
 * Every row's confirmation, driven by `action.demands`. Mounted only while its row is open,
 * so a closed row's password and code are discarded rather than kept hidden.
 */
function DangerConfirm({
  action,
  panelId,
  onClose,
  onDone,
}: {
  action: DangerAction;
  panelId: string;
  onClose: () => void;
  onDone: (message: string | null) => void;
}) {
  const { t } = useTranslation('settings');
  const { user } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmName, setConfirmName] = useState('');
  const [backedUp, setBackedUp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, refused] = useRefusalFocus();
  const needs = (d: Demand) => action.demands.includes(d);
  const factor = useSecondFactor(needs('secondFactor'));

  // The export card's full-scope backup, under the same name.
  async function downloadBackup() {
    setError(null);
    try {
      const data = await api.get<unknown>('/data/export?scope=full');
      downloadBlob(backupFileName(), JSON.stringify(data, null, 2), 'application/json');
      setBackedUp(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('common:actionError'));
    }
  }

  const run = useMutation({
    mutationKey: DANGER_RUN,
    mutationFn: () =>
      action.run({
        ...(needs('password') ? { password } : {}),
        ...factor.proof,
      }),
    onSuccess: (message) => onDone(message),
    onError: (e) => {
      setError(e instanceof ApiError ? e.message : t('common:actionError'));
      refused();
    },
  });

  const typedName = confirmName.trim();
  const nameMatches = typedName === user?.username;
  // Said once the box is as long as the name, so typing it is not scolded letter by letter.
  const nameRefused = typedName.length >= (user?.username.length ?? 0) && !nameMatches;

  const ready =
    (!needs('password') || password.length > 0) &&
    (!needs('username') || nameMatches) &&
    factor.ready;

  const sending = run.isPending;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !composing(e) && !sending) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, sending]);

  return (
    <form
      ref={form}
      id={panelId}
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !run.isPending) run.mutate();
      }}
      // Full `--surface-2`: a translucent wash has no measured ground.
      className="mt-4 rounded-[var(--radius-sm)] border border-line bg-surface-2 p-4"
    >
      {action.notes.map((note) => (
        <p key={note} className="text-sm text-ink-soft [&+p]:mt-2">
          {note}
        </p>
      ))}
      {action.warning && (
        <p
          role="alert"
          className="mt-3 rounded-[var(--radius-sm)] border border-line bg-surface p-3 text-sm text-negative"
        >
          {action.warning}
        </p>
      )}
      {action.recap}

      {action.offersBackup && (
        <button
          type="button"
          onClick={downloadBackup}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-[var(--radius-sm)] border px-4 py-2.5 text-sm text-ink-soft hover:bg-surface hover:text-ink pointer-coarse:min-h-9"
        >
          {backedUp ? t('danger.backedUp') : t('danger.backup')}
        </button>
      )}

      {action.demands.length > 0 && (
        <div className="mt-4 flex flex-col gap-3">
          {needs('password') && (
            <TextField
              id={`${action.id}-pw`}
              type="password"
              label={t('danger.passwordLabel')}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
            />
          )}
          {needs('username') && (
            <div>
              {/* Beside the field and not in its label, which the page draws in capitals. */}
              <p className="mb-2 text-sm text-ink-soft">
                {t('danger.confirmShown')}{' '}
                <strong className="font-mono font-medium text-ink">{user?.username}</strong>
              </p>
              <TextField
                id={`${action.id}-confirm`}
                label={t('danger.confirmLabel')}
                error={nameRefused ? t('danger.confirmMismatch') : null}
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
                spellCheck={false}
                autoCapitalize="none"
                autoComplete="off"
              />
            </div>
          )}
          <SecondFactorFields id={action.id} state={factor} />
        </div>
      )}

      {error && <Refusal className="mt-3">{error}</Refusal>}

      <div className="mt-4 flex flex-wrap justify-end gap-3">
        <Button variant="outline" onClick={onClose} disabled={run.isPending}>
          {t('danger.cancel')}
        </Button>
        {/* Greyed until confirmed, which is the protection; never while sending (focus). */}
        <button
          type="submit"
          disabled={!ready}
          aria-disabled={run.isPending || undefined}
          className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] bg-negative px-4 py-2.5 text-sm font-medium text-paper hover:opacity-90 disabled:opacity-40 aria-disabled:opacity-70 pointer-coarse:min-h-9"
        >
          {run.isPending && <Spinner />}
          {action.confirmAction}
        </button>
      </div>
    </form>
  );
}

/** The row's own line of chips: what it will ask for, or the bare confirmation it still is. */
function Demands({ demands }: { demands: Demand[] }) {
  const { t } = useTranslation('settings');
  const asks = demands.length > 0 ? demands : (['confirm'] as const);

  return (
    <ul className="mt-2 flex flex-wrap items-center gap-1.5">
      <li className="text-xs text-ink-faint">{t('danger.willAsk')}</li>
      {asks.map((ask) => (
        <li
          key={ask}
          className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-ink-soft shadow-[inset_0_0_0_1px_var(--line)]"
        >
          {t(`danger.needs.${ask}`)}
        </li>
      ))}
    </ul>
  );
}

/** The one the seed hashes (apps/api demo-seed.service.ts); the API still checks it. */
const DEMO_PASSWORD = 'demo';

/**
 * Everything that destroys something, as one list so the rows can be compared. Each row
 * asks at least as much as the one above it, and opens one at a time.
 */
export function DangerZoneCard() {
  const { t } = useTranslation('settings');
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  // A row switched mid-request would unmount the panel that has to say how it ended.
  const sending = useIsMutating({ mutationKey: DANGER_RUN }) > 0;
  const [done, setDone] = useState<{ id: string; message: string } | null>(null);
  const isDemo = user?.isDemo ?? false;
  const triggers = useRef<Record<string, HTMLButtonElement | null>>({});
  const baseId = useId();

  const hasTotp = useTotpEnabled(!isDemo);
  // The static demo's resets touch only the visitor's own tab, so no password is asked.
  const ownTab = isDemo && STATIC_DEMO;

  // Whether this account may go depends on the whole instance.
  const deletion = useQuery({
    queryKey: qk.accountDeletion(),
    queryFn: () => api.get<AccountDeletion>('/auth/me/deletion'),
    enabled: !isDemo,
  });

  /** A row's demands, minus the code for the accounts that carry no second factor. */
  const asked = (demands: Demand[]) =>
    demands.filter((d) => d !== 'secondFactor' || hasTotp) as Demand[];

  const actions: DangerAction[] = [
    {
      id: 'achievements',
      title: t('danger.list.achievements.title'),
      action: t('danger.list.achievements.action'),
      loses: t('danger.list.achievements.loses'),
      keeps: t('danger.list.achievements.keeps'),
      demands: [],
      notes: [t('danger.list.achievements.note')],
      recap: <ProgressRecap />,
      offersBackup: false,
      confirmAction: t('danger.list.achievements.confirmAction'),
      run: async () => {
        await resetAchievements();
        return t('danger.list.achievements.done');
      },
    },
    {
      id: 'course',
      title: t('danger.list.course.title'),
      action: t('danger.list.course.action'),
      loses: t('danger.list.course.loses'),
      keeps: t('danger.list.course.keeps'),
      demands: [],
      notes: [t('danger.list.course.note')],
      recap: <ProgressRecap />,
      offersBackup: false,
      confirmAction: t('danger.list.course.confirmAction'),
      run: async () => {
        await resetCourseProgress();
        return t('danger.list.course.done');
      },
    },
    {
      id: 'financial',
      title: t('danger.list.financial.title'),
      action: t('danger.list.financial.action'),
      loses: t('danger.list.financial.loses'),
      keeps: t('danger.list.financial.keeps'),
      demands: ownTab ? [] : asked(['password', 'secondFactor']),
      notes: [t('danger.list.financial.note'), t('danger.list.financial.notePrices')],
      offersBackup: true,
      confirmAction: t('danger.list.financial.confirmAction'),
      run: async (proof) => {
        const report = await api.del<WipeReport>(
          '/data/financial',
          ownTab ? { password: DEMO_PASSWORD } : proof,
        );
        // Every screen of the app is now looking at figures that are gone.
        void qc.invalidateQueries();
        return t('danger.list.financial.done', report.deleted);
      },
    },
    {
      id: 'account',
      title: t('danger.list.account.title'),
      action: t('danger.list.account.action'),
      loses: t('danger.list.account.loses'),
      keeps: t('danger.list.account.keeps'),
      demands: asked(['password', 'username', 'secondFactor']),
      notes: [t('danger.list.account.note')],
      warning: deletion.data?.lastRealUser ? t('danger.lastUserWarning') : undefined,
      offersBackup: true,
      confirmAction: t('danger.list.account.confirmAction'),
      blocked: deletion.data?.allowed === false ? t('danger.lastAdminBlocked') : undefined,
      pending: deletion.isPending,
      run: async (proof) => {
        await api.del('/auth/me', proof);
        await logout();
        navigate('/connexion', { replace: true });
        return null;
      },
    },
  ];

  function close() {
    const id = openId;
    setOpenId(null);
    // The panel leaves with the focus inside it; give it back to its trigger.
    if (id) triggers.current[id]?.focus();
  }

  function toggle(id: string) {
    setDone(null);
    if (openId === id) {
      close();
      return;
    }
    setOpenId(id);
  }

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight text-negative">
        {t('danger.title')}
      </h2>
      <DemoLock className="mt-4" local>
        <ul>
          {actions.map((a) => {
            const panelId = `${baseId}-${a.id}`;
            const open = openId === a.id;
            // In the static demo only the account row is veiled; elsewhere the card-wide veil covers all.
            const Row = STATIC_DEMO && a.id === 'account' ? DemoLock : Fragment;
            return (
              <li
                key={a.id}
                data-action={a.id}
                className="border-t border-line py-4 first:border-t-0 first:pt-0"
              >
                <Row>
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                    <div className="min-w-0 flex-1 basis-72">
                      <h3 className="font-medium text-ink">{a.title}</h3>
                      <p className="mt-1 text-sm text-ink-soft">{a.loses}</p>
                      <p className="mt-1 text-sm text-ink-soft">
                        <span className="text-ink-faint">{t('danger.kept')}</span> {a.keeps}
                      </p>
                      <Demands demands={a.demands} />
                    </div>
                    <div className="shrink-0">
                      {a.blocked ? (
                        <p className="max-w-xs text-sm text-ink-faint">{a.blocked}</p>
                      ) : (
                        <Button
                          variant="danger"
                          // Inset ring, not a border, which the unlayered border rule would repaint.
                          className="shadow-[inset_0_0_0_1px_var(--line-strong)]"
                          ref={(el) => {
                            triggers.current[a.id] = el;
                          }}
                          aria-expanded={open}
                          aria-controls={open ? panelId : undefined}
                          disabled={a.pending || sending}
                          onClick={() => toggle(a.id)}
                        >
                          {a.action}
                        </Button>
                      )}
                    </div>
                  </div>

                  {open && (
                    <DangerConfirm
                      action={a}
                      panelId={panelId}
                      onClose={close}
                      onDone={(message) => {
                        setOpenId(null);
                        triggers.current[a.id]?.focus();
                        if (message) setDone({ id: a.id, message });
                      }}
                    />
                  )}

                  {done?.id === a.id && (
                    <p role="status" className="mt-3 text-sm text-positive">
                      {done.message}
                    </p>
                  )}
                </Row>
              </li>
            );
          })}
        </ul>
      </DemoLock>
    </Card>
  );
}
