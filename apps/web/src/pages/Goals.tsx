import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../lib/api';
import { qk } from '../lib/queryKeys';
import type { AccountRow } from '../lib/accounts';
import {
  fundingOf,
  GOAL_ORDERS,
  monthsToReach,
  orderGoals,
  sumFunded,
  type Goal,
  type GoalOrder,
  type GoalsResponse,
} from '../lib/goals';
import type { ProfileData } from '../lib/profile';
import { formatEur } from '../lib/format';
import { MoneyText } from '../lib/privacy';
import { Button, Card, CardSkeleton, Select } from '../components/ui';
import { failureOf, LoadError } from '../components/LoadError';
import { IconPlus } from '../components/icons';
import { CushionCard } from '../components/goals/CushionCard';
import { CushionDialog } from '../components/goals/CushionDialog';
import { GoalRow } from '../components/goals/GoalRow';
import { GoalDialog, type GoalDraft } from '../components/goals/GoalDialog';
import { EXAMPLE_GOALS } from '../components/goals/examples';
import { GoalGlyph } from '../components/goals/goalIcons';

/** The fragment `/objectifs/matelas` is redirected to; App.tsx holds the other half. */
const CUSHION_ANCHOR = 'matelas';

/**
 * One screen: the safety cushion at its head, the projects under it.
 *
 * The cushion is a goal like any other and only differs in how its target is produced,
 * and it comes first because the rule the page states under every project, that an
 * account funds one goal at a time, is about both ends at once. Two tabs put those two
 * ends on two screens that were never seen together, and left the cushion's own screen
 * half empty.
 */
export function Goals() {
  const { hash } = useLocation();
  const { t } = useTranslation('goals');
  const qc = useQueryClient();

  const goalsQuery = useQuery({
    queryKey: qk.goals(),
    queryFn: () => api.get<GoalsResponse>('/goals'),
  });
  const { data } = goalsQuery;
  const { data: accounts } = useQuery({
    queryKey: qk.accounts(),
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  // The cushion form opens on the months the situation comes to, and says so: the same
  // query the Synthèse tile reads, so the estimate on both screens is one figure. Only
  // the cushion band waits for it, below.
  const profileQuery = useQuery({
    queryKey: qk.profile(),
    queryFn: () => api.get<ProfileData>('/profile'),
  });
  const { data: profile } = profileQuery;

  const [cushionOpen, setCushionOpen] = useState(false);
  const [draft, setDraft] = useState<GoalDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<GoalOrder>('urgency');

  // The band is what an old `/objectifs/matelas` bookmark is redirected to, and it is
  // not in the document until the two queries behind it have answered, which is why the
  // data is a dependency rather than the fragment alone.
  useEffect(() => {
    if (hash.slice(1) !== CUSHION_ANCHOR) return;
    document.getElementById(CUSHION_ANCHOR)?.scrollIntoView({ block: 'start' });
  }, [hash, data, profile]);

  const refresh = () => {
    setError(null);
    // This key also feeds the Synthèse tile, which reads the cushion and the account
    // funding it to state the months covered: invalidating it is what makes a cushion
    // saved here show up there, with no reload beyond the refetch that follows.
    void qc.invalidateQueries({ queryKey: qk.goals() });
    // The reader's target months live on the cushion row, and GET /profile reads them
    // off it: a saved cushion changes what that endpoint answers, so its cache goes too.
    void qc.invalidateQueries({ queryKey: qk.profile() });
  };

  const removeCushion = useMutation({
    mutationFn: () => api.del('/goals/cushion'),
    onSuccess: refresh,
    onError: (e) => setError(e instanceof ApiError ? e.message : t('common:actionError')),
  });
  const removeGoal = useMutation({
    mutationFn: (id: string) => api.del(`/goals/${id}`),
    onSuccess: refresh,
    onError: (e) => setError(e instanceof ApiError ? e.message : t('common:actionError')),
  });

  const rows = accounts ?? [];
  const cushion = data?.cushion ?? null;
  const goals = data?.goals ?? [];
  // Everything the picker has to know about to name a claimed account, whichever end
  // of the page the reader is on.
  const everyGoal: Goal[] = cushion ? [cushion, ...goals] : goals;

  const goalsFailure = failureOf(goalsQuery);
  if (goalsFailure) return <LoadError {...goalsFailure} />;
  const profileFailure = failureOf(profileQuery);

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="font-display text-2xl tracking-tight">{t('title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('subtitle')}</p>
      </header>

      {error && (
        <p role="alert" className="text-sm text-negative">
          {error}
        </p>
      )}

      {/* The cushion waits for the questionnaire too, since its form opens on the
          estimate derived from it and a slider cannot start on a figure that has not
          arrived. The projects do not, so nothing else on the page pays for that. */}
      {profileFailure ? (
        <LoadError {...profileFailure} />
      ) : !data || !profile ? (
        <CardSkeleton lines={4} />
      ) : cushion ? (
        <CushionCard
          id={CUSHION_ANCHOR}
          cushion={cushion}
          accounts={rows}
          onEdit={() => setCushionOpen(true)}
          onDelete={() => removeCushion.mutate()}
          deleting={removeCushion.isPending}
        />
      ) : (
        <Card id={CUSHION_ANCHOR} className="animate-rise">
          <h2 className="font-display text-lg tracking-tight">{t('cushion.title')}</h2>
          <p className="mt-1 text-sm text-ink-soft">{t('cushion.lead')}</p>
          <Button className="mt-4" onClick={() => setCushionOpen(true)}>
            <IconPlus width={16} height={16} />
            {t('cushion.empty.invite')}
          </Button>
          <p className="mt-2 text-xs text-ink-faint">{t('cushion.empty.help')}</p>
        </Card>
      )}

      {!data ? (
        <CardSkeleton lines={5} />
      ) : (
        <div className="flex flex-col gap-4">
          {/* The invitation and the action are one thing while there is nothing to show,
              so the empty card carries the button itself, the way the cushion's does.
              Once a goal exists the card is gone and the button takes the top right,
              beside the total: one button, moving with the state, and no state in which
              a reader cannot add a goal. */}
          {goals.length > 0 && (
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                {/* The projects, and only them: the cushion is a card of its own above,
                    under its own title, and a line sitting under this heading that
                    silently added it would state a sum nothing on the page adds up to.
                    `everyGoal` stays what the picker reads, since naming a claimed
                    account has to know about both ends. */}
                <h2 className="font-display text-lg tracking-tight">{t('goal.section')}</h2>
                <p className="mt-0.5 text-sm text-ink-soft">
                  <MoneyText>
                    {t('goal.total.projects', { amount: formatEur(sumFunded(goals, rows)) })}
                  </MoneyText>
                </p>
                {goals.some((g) => monthsToReach(g, fundingOf(g, rows)) !== null) && (
                  <p className="mt-0.5 text-xs text-ink-faint">
                    {t('goal.card.projectionAssumption')}
                  </p>
                )}
              </div>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                {/* Nothing to order while there is one row, and the list already arrives
                    in the order it asks to be read: the control appears when the reader
                    has a choice to make. */}
                {goals.length > 1 && (
                  <>
                    <span className="text-xs uppercase tracking-wider text-ink-faint">
                      {t('common:sort.by')}
                    </span>
                    <Select
                      value={order}
                      onChange={setOrder}
                      ariaLabel={t('common:sort.by')}
                      align="right"
                      options={GOAL_ORDERS.map((key) => ({
                        value: key,
                        label: t(`goal.order.${key}`),
                      }))}
                    />
                  </>
                )}
                <Button
                  onClick={() =>
                    setDraft({ mode: 'create', name: '', icon: null, targetAmount: '' })
                  }
                >
                  <IconPlus width={16} height={16} />
                  {t('goal.add')}
                </Button>
              </div>
            </div>
          )}

          {goals.length === 0 ? (
            <Card className="animate-rise">
              <h2 className="font-display text-lg tracking-tight">{t('goal.empty.title')}</h2>
              <p className="mt-1 text-sm text-ink-soft">{t('goal.empty.help')}</p>
              <Button
                className="mt-4"
                onClick={() => setDraft({ mode: 'create', name: '', icon: null, targetAmount: '' })}
              >
                <IconPlus width={16} height={16} />
                {t('goal.add')}
              </Button>
              <p className="mt-5 text-xs font-medium tracking-wider text-ink-faint uppercase">
                {t('goal.empty.examplesTitle')}
              </p>
              {/* The examples are a way in, not a template: picking one opens the same
                  form with the name and the mark already filled, and every field still
                  editable. Nothing is created until the reader saves. Each wears the
                  mark it prefills, so the choice is shown rather than described.

                  They are deliberately a size below the button above them, glyph
                  included: at the same height as the call to action the eye read four
                  peers, where there is one action and three suggestions. */}
              <div className="mt-2 flex flex-wrap gap-2">
                {EXAMPLE_GOALS.map((example) => (
                  <Button
                    key={example.key}
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setDraft({
                        mode: 'create',
                        name: t(`goal.examples.${example.key}`),
                        icon: example.icon,
                        targetAmount: '',
                      })
                    }
                  >
                    <GoalGlyph icon={example.icon} size={14} />
                    {t(`goal.examples.${example.key}`)}
                  </Button>
                ))}
              </div>
            </Card>
          ) : (
            // One card holding one row per project, in the order they ask to be read.
            // Two columns of cards forced each pair to the height of the taller one and
            // started their bars in two different places.
            <ul className="overflow-hidden rounded-card border border-line bg-surface shadow-[var(--shadow-card)]">
              {orderGoals(goals, rows, new Date(), order).map((goal) => (
                <GoalRow
                  key={goal.id}
                  goal={goal}
                  funding={fundingOf(goal, rows)}
                  onEdit={() => setDraft({ mode: 'edit', goal })}
                  onDelete={() => removeGoal.mutate(goal.id)}
                  deleting={removeGoal.isPending}
                />
              ))}
            </ul>
          )}
        </div>
      )}

      {cushionOpen && profile && (
        <CushionDialog
          cushion={cushion}
          accounts={rows}
          otherGoals={goals}
          profile={profile}
          onClose={() => setCushionOpen(false)}
          onSaved={refresh}
        />
      )}
      {draft && (
        <GoalDialog
          draft={draft}
          accounts={rows}
          otherGoals={everyGoal.filter((g) => !(draft.mode === 'edit' && g.id === draft.goal.id))}
          onClose={() => setDraft(null)}
          onSaved={refresh}
        />
      )}
    </div>
  );
}
