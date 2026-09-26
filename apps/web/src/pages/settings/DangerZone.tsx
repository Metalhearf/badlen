import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { useAuth } from '../../auth/AuthProvider';
import { downloadBlob } from '../../lib/download';
import { backupFileName } from '../../lib/backup';
import { resetAchievements, useAchievements } from '../../lib/achievements';
import {
  readCount,
  resetCourseProgress,
  useCourseSync,
  useProgress,
} from '../../lib/courseProgress';
import { COURSE_OUTLINE, COURSE_SECTIONS } from '../../lib/courseOutline';
import { Button, Card, TextField } from '../../components/ui';
import { TierRing, tierMedal } from '../../components/progress/TierRing';
import { DemoLock } from '../../components/DemoLock';
import { SecondFactorFields, useSecondFactor, useTotpEnabled } from './SecondFactor';

/**
 * Signed up, and nothing more: this one is ticked for every account that exists, so
 * counting it would let a reader who has done nothing yet see a ring at 4% and a
 * first achievement they never worked for.
 */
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

/**
 * What a confirmation asks for on top of the click that opened it. `confirm` is not one
 * of them and is never declared: it is what a row with no demand at all still gets, and
 * the reason no button on this card destroys anything on a single press.
 */
type Demand = 'password' | 'username' | 'secondFactor';

/** The body an action's request carries: whatever its own demands produced, and nothing else. */
interface Proof {
  password?: string;
  code?: string;
  recoveryCode?: string;
}

/**
 * One destructive gesture, as data.
 *
 * The whole card is a list of these and reads nothing else, which is the point: a fifth
 * thing that destroys something is an entry in the array below, not a component. What a
 * row owes the reader is fixed here — what disappears, what stays, what it will ask for,
 * and how to do it — so no future entry can quietly ship without one of them.
 */
interface DangerAction {
  id: string;
  /** The name of the gesture, and the label of the button that opens it. */
  title: string;
  action: string;
  /** What disappears, and what survives. Both, always: the second is why a reader picks
   *  one row over the one below it. */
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
 * Where the reader stands, inside the confirmation that would erase it. Nobody decides to
 * start over without knowing how far they had got.
 *
 * It shows what those two rows touch and nothing else: the tier reached, the share of
 * achievements, and the place in the course. Their "what stays" line promises that
 * accounts, transactions and settings are untouched, and a recap that spoke of them would
 * make that promise read as a warning about figures that are not at risk.
 *
 * The ring is the one the sidebar chip and the progression page already draw, at the size
 * that page uses. This is deliberately the third place a reader meets the same object
 * rather than a third way of drawing the same idea, and the two lines beside it are that
 * page's summary card, minus the next step, plus the course.
 *
 * The course counts come from `courseOutline.ts` rather than from the course text: this
 * card is not in the Learn area and must not pull a quarter of a megabyte of prose into
 * the settings chunk to divide by 48.
 *
 * It hangs inside the open confirmation rather than on the row, and that moved with the
 * merge: four rows each carrying a ring would be a dashboard where the reader is meant to
 * be comparing four sentences, and the figures matter at the moment of the decision
 * rather than while the list is being read.
 */
function ProgressRecap() {
  const { t } = useTranslation('settings');
  const { t: tp } = useTranslation('progress');
  const { data } = useAchievements();
  const { read } = useProgress();
  // The place in the course lives in this browser and mirrors to the API. A reader who
  // lands here without opening Learn first would otherwise be shown their local copy
  // alone, which on a second device is an empty course they did read.
  useCourseSync();

  if (!data) return null;

  const sectionsRead = COURSE_OUTLINE.reduce((n, c) => n + readCount(read, c.slug, c.total), 0);
  const earned = data.tiers
    .flatMap((x) => x.achievements)
    .filter((a) => a.done && a.key !== GIVEN_ON_SIGN_UP).length;

  // Nothing started is a sentence, not a ring at nothing: an empty arc above a
  // destructive button reads as a panel that failed to load. Same box either way, so the
  // recap is one object a reader learns once rather than two.
  if (!earned && !sectionsRead) {
    return (
      <p className="mt-3 w-fit max-w-full rounded-[var(--radius-sm)] bg-surface px-3 py-2.5 text-sm text-ink-soft">
        {t('danger.recapEmpty')}
      </p>
    );
  }

  // `w-fit`, so the recap stays the small object it is: stretched to the panel it became
  // a band of empty surface on a wide screen, which is the shape a dashboard has and this
  // block must not grow into.
  return (
    <div className="mt-3 flex w-fit max-w-full items-center gap-4 rounded-[var(--radius-sm)] bg-surface px-3 py-2.5">
      <TierRing pct={data.pct} size={48} stroke={4}>
        <span className="font-mono text-[0.72rem] text-ink max-md:text-xs">
          {tp('percent', { pct: data.pct })}
        </span>
      </TierRing>
      <div className="min-w-0 flex-1">
        <p className="font-mono text-[0.7rem] tracking-wide text-ink-faint uppercase max-md:text-xs">
          {data.reachedTier > 0
            ? tp('currentTier', {
                medal: tierMedal(data.reachedTier),
                name: tp(`tiers.${data.reachedTier}.name`),
              })
            : tp('noTierYet')}
        </p>
        <p className="mt-0.5 text-sm text-ink">
          {tp('overall', { done: data.done, total: data.total })}
        </p>
        <p className="text-sm text-ink-soft">
          {t('danger.recapCourse', { count: sectionsRead, total: COURSE_SECTIONS })}
        </p>
      </div>
    </div>
  );
}

/**
 * The second half of every gesture on this card: what the row announced, now asked for.
 *
 * One component for all of them, driven by `action.demands`, and that is what keeps the
 * gradation honest. The old three cards each wrote their own confirmation, so the lightest
 * of them ended up with a browser `window.confirm()` — a native box, in the system font,
 * that a single Enter dismisses — while the two below it asked for a password and a code.
 * Here the panel is the same object every time and a row can only differ in what it
 * declares, so nothing can be forgotten by being written somewhere else.
 *
 * It is mounted only while its row is open, which is the whole of the "one row at a time"
 * rule: opening another row unmounts this one, and the password, the typed name and the
 * one-time code go with it. A confirmation that kept its fields behind a closed row would
 * leave a password sitting in a panel nobody can see.
 *
 * A disclosure and not a modal. The reader is comparing four rows and the decision is
 * *which* of them, so the confirmation opens where the row is rather than covering the
 * comparison it came from. `Escape` still closes it and hands focus back to the button
 * that opened it, because a keyboard visitor tries that key on anything that opened.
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
  // Asked for only by the rows that declare it. A row that does not gets `enabled` false
  // whatever the account carries, so no code is demanded and none is sent.
  const needs = (d: Demand) => action.demands.includes(d);
  const factor = useSecondFactor(needs('secondFactor'));

  // The same full-scope backup the export card offers, at the moment it is most wanted,
  // and so under the same name: the bytes are the same, and the name says what the file
  // holds rather than which button took it.
  async function downloadBackup() {
    setError(null);
    try {
      const data = await api.get<unknown>('/data/export?scope=full');
      downloadBlob(backupFileName(), JSON.stringify(data, null, 2), 'application/json');
      setBackedUp(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('common.failure'));
    }
  }

  const run = useMutation({
    mutationFn: () =>
      action.run({
        ...(needs('password') ? { password } : {}),
        ...factor.proof,
      }),
    onSuccess: (message) => onDone(message),
    onError: (e) => setError(e instanceof ApiError ? e.message : t('common.failure')),
  });

  const ready =
    (!needs('password') || password.length > 0) &&
    (!needs('username') || confirmName === user?.username) &&
    factor.ready;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      id={panelId}
      // `bg-surface-2` at full strength and not a wash of it: a translucent tint over
      // the card has no measured ground of its own, and every ink in this app sits at
      // its floor on `--surface-2` already.
      className="mt-4 rounded-[var(--radius-sm)] border border-line bg-surface-2 p-4"
    >
      {action.notes.map((note) => (
        <p key={note} className="text-sm text-ink-soft [&+p]:mt-2">
          {note}
        </p>
      ))}
      {/* Nobody else to strand, so this one is warned rather than refused. Announced: it
          is the one sentence of this panel that must be heard. */}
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
          onClick={downloadBackup}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-[var(--radius-sm)] border px-4 py-2.5 text-sm text-ink-soft hover:bg-surface hover:text-ink pointer-coarse:min-h-11"
        >
          {backedUp ? t('danger.backedUp') : t('danger.backup')}
        </button>
      )}

      {/* Every field of a confirmation in one box, never one screen each: an extra step
          gets clicked through, a field where somebody is already thinking gets read. */}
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
            <TextField
              id={`${action.id}-confirm`}
              label={t('danger.confirmLabel', { username: user?.username ?? '' })}
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              spellCheck={false}
              autoComplete="off"
            />
          )}
          {/* The password says somebody knew a secret once; the code says somebody is
              here now. Renders nothing for an account that carries no second factor. */}
          <SecondFactorFields id={action.id} state={factor} />
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 text-sm text-negative">
          {error}
        </p>
      )}

      <div className="mt-4 flex flex-wrap justify-end gap-3">
        <Button variant="outline" onClick={onClose} disabled={run.isPending}>
          {t('danger.cancel')}
        </Button>
        <button
          onClick={() => run.mutate()}
          disabled={!ready || run.isPending}
          className="rounded-[var(--radius-sm)] bg-negative px-4 py-2.5 text-sm font-medium text-paper hover:opacity-90 disabled:opacity-40 pointer-coarse:min-h-11"
        >
          {run.isPending ? '…' : action.confirmAction}
        </button>
      </div>
    </div>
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

/**
 * The danger zone: everything on this instance that destroys something, in one list.
 *
 * It was three cards — reset the progress, erase the figures, delete the account — sitting
 * one under the other and looking like three unrelated features. They are one family, and
 * the reader's real question is which of the three they want, so the answer has to be
 * readable by comparing them. A list does that and three cards did not: the "what stays"
 * line runs down the same column and shrinks as you go, from *your accounts and
 * transactions are untouched* to *the account itself stays and you are not signed out* to
 * *nothing*, and that gradation is the whole of what a reader is here to weigh.
 *
 * ## The floor rises, no ceiling drops
 *
 * The merge was allowed to make the lightest gesture harder and forbidden to make any of
 * them easier. Deleting the account still wants the password, the account name typed out
 * and the one-time code; erasing the figures still wants the password and the code; the
 * difference in weight between those two is still the typed name, and it is still there
 * because that one leaves the reader able to sign in and restore the file they just took.
 * What changed is the progress reset, which used to be a browser `window.confirm()`: one
 * native box, one Enter, and the course was gone. It now unfolds the same confirmation
 * every other row does, and no native dialog is left on this card.
 *
 * ## One row at a time
 *
 * Opening a row closes whichever was open, and the closed one is unmounted rather than
 * hidden, so its password, its typed name and its code are gone rather than kept. A
 * confirmation half-filled behind a row nobody can see is a trap: the reader believes they
 * cancelled, and a secret is sitting in the page.
 *
 * ## Adding a fifth
 *
 * Everything about a gesture is one `DangerAction` in the array below. A new one is an
 * entry: its title, what it takes, what it leaves, what it demands, and the call that does
 * it. There is no component to write, and the demands it declares are the demands the
 * confirmation asks for, so the two cannot drift apart.
 */
export function DangerZoneCard() {
  const { t } = useTranslation('settings');
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: string; message: string } | null>(null);
  const isDemo = user?.isDemo ?? false;
  const triggers = useRef<Record<string, HTMLButtonElement | null>>({});
  const baseId = useId();

  // Announced on the rows that will ask for it, before anything opens: a row promising a
  // code to an account that carries none would be describing somebody else's dialog.
  const hasTotp = useTotpEnabled(!isDemo);

  // Asked here rather than discovered on submit: whether this account may go is a
  // question about the whole instance, which the session alone cannot answer.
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
      demands: asked(['password', 'secondFactor']),
      notes: [t('danger.list.financial.note'), t('danger.list.financial.notePrices')],
      offersBackup: true,
      confirmAction: t('danger.list.financial.confirmAction'),
      run: async (proof) => {
        const report = await api.del<WipeReport>('/data/financial', proof);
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
    // The panel goes away with the focus inside it, and a focus that falls to the body
    // sends the reader back to the top of the document.
    if (id) triggers.current[id]?.focus();
  }

  function toggle(id: string) {
    setDone(null);
    if (openId === id) {
      close();
      return;
    }
    // Whatever was open closes here, and its fields die with it: the panel is unmounted,
    // not hidden.
    setOpenId(id);
  }

  return (
    <Card className="animate-rise">
      <h2 className="font-display text-lg tracking-tight text-negative">{t('danger.title')}</h2>
      <p className="mt-1 text-sm text-ink-soft">{t('danger.description')}</p>
      {/* The sentence this card printed here — "Le compte de démonstration ne peut rien
          détruire." — is gone, and the veil below says the same thing in the same words
          as every other locked setting. Keeping both would have the page say it twice
          in two shapes, which is worse than the silence this replaced. The four action
          buttons come back with it: a list of four gestures with an empty right-hand
          column showed nothing of what this card is for. */}
      <DemoLock className="mt-4">
        <ul>
          {actions.map((a) => {
            const panelId = `${baseId}-${a.id}`;
            const open = openId === a.id;
            return (
              <li
                key={a.id}
                data-action={a.id}
                className="border-t border-line py-4 first:border-t-0 first:pt-0"
              >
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
                        // The ink of a refusal, on the house control boundary. `danger`
                        // draws no fill and no line of its own, which is right beside two
                        // other buttons and wrong here: four bare labels down the right of
                        // a list read as links, and the thing a reader must not press by
                        // accident is the last one to leave looking unpressable. The ring
                        // is an inset shadow and not a border because `* { border-color }`
                        // in the stylesheet outranks every border colour utility, so a
                        // bordered spelling would silently paint `--line` instead.
                        className="shadow-[inset_0_0_0_1px_var(--line-strong)]"
                        ref={(el) => {
                          triggers.current[a.id] = el;
                        }}
                        aria-expanded={open}
                        aria-controls={open ? panelId : undefined}
                        disabled={a.pending}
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
              </li>
            );
          })}
        </ul>
      </DemoLock>
    </Card>
  );
}
