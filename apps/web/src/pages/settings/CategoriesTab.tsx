import {
  useCallback,
  type ComponentProps,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { invalidateOperation } from '../../lib/invalidate';
import { countInput } from '../../lib/decimal';
import { useRefusalFocus } from '../../lib/useRefusalFocus';
import { useAuth } from '../../auth/AuthProvider';
import {
  Button,
  Card,
  LoadMore,
  Select,
  TextField,
  useLot,
  type SelectOption,
} from '../../components/ui';
import { failureOf, LoadError, type LoadFailure } from '../../components/LoadError';
import { DemoLock } from '../../components/DemoLock';
import { ConfirmDeleteDialog } from '../../components/ConfirmDeleteDialog';
import { categoryOptions, groupCategories } from '../../lib/categoryTree';
import { ReviewDialog } from '../../components/accounts/operations/AutoCategorizeButton';
import { IconCaretUp, IconEdit, IconPlus, IconSearch, IconTrash } from '../../components/icons';

interface Category {
  id: string;
  name: string;
  parentId: string | null;
}

interface Rule {
  id: string;
  pattern: string;
  priority: number;
  categoryId: string;
  categoryName: string;
  parentName: string | null;
}

type RefileProposal = ComponentProps<typeof ReviewDialog>['proposals'][number];

interface AutoCategorizeResult {
  scanned: number;
  categorized: number;
  byCategory: Record<string, number>;
}

/** Lowercased and stripped of its accents, so `energie` finds `Énergie`. */
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/**
 * How this account files its own spending: the rules that do the filing, and the tree they
 * file into.
 *
 * The donut that answers "where does my money go" is analysis and lives in the synthesis;
 * these two answer "how should the app sort things", which is a setting the reader
 * chooses.
 *
 * The order is deliberate: the rules act, the tree is inventory, and rules sitting below
 * screens of inventory are rules nobody reaches.
 */
export function CategoriesTab() {
  const { t } = useTranslation('settings');
  const qc = useQueryClient();

  const cats = useQuery({
    queryKey: qk.categories(),
    queryFn: () => api.get<Category[]>('/categories'),
  });
  const rulesQuery = useQuery({
    queryKey: qk.categories('rules'),
    queryFn: () => api.get<Rule[]>('/categories/rules'),
  });
  const { data: categories, isLoading: catLoading } = cats;
  const { data: rules, isLoading: rulesLoading } = rulesQuery;

  /**
   * The one banner these cards answer with, for all their mutations alike. It carries
   * whether it is a refusal, a plain `div` announcing nothing: a failure speaks as `alert`
   * (interrupting), a success as `status` (polite).
   */
  const [toast, setToast] = useState<{ text: string; failed: boolean } | null>(null);
  const notify = useCallback(
    (text: string, failed = false) => setToast({ text, failed }),
    [setToast],
  );

  /* The variable is the notice the run follows: a new rule says it was added, and the
     result of the run it triggers would otherwise replace that sentence. */
  const autoCategorize = useMutation<AutoCategorizeResult, Error, string | undefined>({
    mutationFn: () => api.post<AutoCategorizeResult>('/transactions/auto-categorize', {}),
    onSuccess: (res, notice) => {
      notify(
        [
          notice,
          res.categorized > 0
            ? t('categories.toast.recategorized', { count: res.categorized })
            : t('categories.toast.recategorizeNone'),
        ]
          .filter(Boolean)
          .join(' · '),
      );
      // The same run as the one the operations page offers, so the same answers expire.
      // Expiring only the two obvious ones leaves the budget, the curve and the insight
      // cards showing the totals the run has just moved.
      invalidateOperation(qc);
    },
    onError: (e) => notify(e instanceof ApiError ? e.message : t('common:actionError'), true),
  });

  const grouped = useMemo(() => groupCategories(categories ?? []), [categories]);
  const catOptions = useMemo(() => categoryOptions(categories ?? []), [categories]);

  return (
    <>
      {toast && (
        <div
          role={toast.failed ? 'alert' : 'status'}
          className={clsx(
            'flex items-center justify-between rounded-[var(--radius-sm)] border px-4 py-2.5 text-sm',
            toast.failed ? 'bg-surface-2 text-negative' : 'border-line bg-surface-2 text-ink-soft',
          )}
        >
          <span>{toast.text}</span>
          <button
            onClick={() => setToast(null)}
            className="text-ink-faint hover:text-ink"
            aria-label={t('categories.close')}
          >
            ×
          </button>
        </div>
      )}

      <RulesCard
        rules={rules ?? []}
        loading={rulesLoading}
        failure={failureOf(rulesQuery)}
        catOptions={catOptions}
        categories={categories ?? []}
        onToast={notify}
        onRecategorize={(notice) => autoCategorize.mutate(notice)}
        recategorizing={autoCategorize.isPending}
      />

      <OrganisationCard
        grouped={grouped}
        loading={catLoading}
        failure={failureOf(cats)}
        onToast={notify}
      />
    </>
  );
}

function OrganisationCard({
  grouped,
  loading,
  failure,
  onToast,
}: {
  grouped: ReturnType<typeof groupCategories<Category>>;
  loading: boolean;
  failure: LoadFailure | null;
  onToast: (msg: string, failed?: boolean) => void;
}) {
  const { t } = useTranslation('settings');
  const qc = useQueryClient();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [addingFor, setAddingFor] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [moveTo, setMoveTo] = useState('');

  const rename = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      api.patch(`/categories/${id}`, { name }),
    onSuccess: () => {
      setRenaming(null);
      onToast(t('categories.toast.renamed'));
      void qc.invalidateQueries({ queryKey: qk.categories() });
    },
    onError: (e) => onToast(e instanceof ApiError ? e.message : t('common:actionError'), true),
  });

  const addSub = useMutation({
    mutationFn: ({ name, parentId }: { name: string; parentId: string }) =>
      api.post('/categories', { name, parentId }),
    onSuccess: () => {
      setAddingFor(null);
      onToast(t('categories.toast.subAdded'));
      void qc.invalidateQueries({ queryKey: qk.categories() });
    },
    onError: (e) => onToast(e instanceof ApiError ? e.message : t('common:actionError'), true),
  });

  // Leaving them uncategorized is the default: a destination is an answer only the reader gives.
  const remove = useMutation({
    mutationFn: ({ id, to }: { id: string; to: string }) =>
      api.del(`/categories/${id}${to ? `?moveTo=${encodeURIComponent(to)}` : ''}`),
    onSuccess: () => {
      setDeleting(null);
      setRenaming(null);
      onToast(t('categories.toast.deleted'));
      void qc.invalidateQueries({ queryKey: qk.categories() });
      invalidateOperation(qc);
    },
  });
  const branch = deleting ? grouped.find((g) => g.parent.id === deleting.id)?.children : undefined;
  const destinations = useMemo(() => {
    if (!deleting) return [];
    const gone = new Set([deleting.id, ...(branch ?? []).map((c) => c.id)]);
    return categoryOptions(grouped.flatMap((g) => [g.parent, ...g.children])).filter(
      (o) => !gone.has(o.value),
    );
  }, [deleting, branch, grouped]);

  const total = useMemo(() => grouped.reduce((n, g) => n + 1 + g.children.length, 0), [grouped]);

  /**
   * What the search leaves standing. A parent whose own name matches keeps all of its
   * children, since the reader asked for that branch; a parent kept only because a
   * child matched shows that child alone, which is what makes 87 sub-categories
   * findable without reading them.
   */
  const shown = useMemo(() => {
    const needle = fold(query.trim());
    if (!needle) return grouped;
    return grouped.flatMap(({ parent, children }) => {
      if (fold(parent.name).includes(needle)) return [{ parent, children }];
      const hits = children.filter((c) => fold(c.name).includes(needle));
      return hits.length ? [{ parent, children: hits }] : [];
    });
  }, [grouped, query]);

  const searching = query.trim().length > 0;
  const shownCount = useMemo(() => shown.reduce((n, g) => n + 1 + g.children.length, 0), [shown]);

  /**
   * A category's name, or the field that repairs it. A function rather than a nested
   * component: a component declared here would be a fresh type on every render of the
   * card, and the field would lose what was being typed into it whenever the list
   * refetched.
   */
  const renameForm = (category: Category) => (
    <form
      onSubmit={(e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const name = String(new FormData(e.currentTarget).get('name')).trim();
        if (name) rename.mutate({ id: category.id, name });
      }}
      className="flex flex-col gap-2 py-1"
    >
      <TextField
        id={`rename-${category.id}`}
        name="name"
        label={t('categories.rename.label')}
        defaultValue={category.name}
        autoFocus
        required
      />
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="danger"
          className="mr-auto"
          onClick={() => {
            remove.reset();
            setMoveTo('');
            setDeleting(category);
          }}
        >
          {t('categories.delete.open')}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setRenaming(null)}>
          {t('categories.cancel')}
        </Button>
        <Button type="submit" busy={rename.isPending}>
          {t('categories.rename.save')}
        </Button>
      </div>
    </form>
  );

  return (
    <Card className="@container animate-rise">
      <div className="mb-4">
        <h2 className="font-display text-lg tracking-tight">
          {t('categories.organisation.title')}
        </h2>
        <p className="text-xs text-ink-faint">{t('categories.organisation.desc')}</p>
      </div>

      {/* The search goes under the veil with the list rather than staying live above
          it: every name in this card is a rename target and every parent carries an
          add, so there is no line of it a demonstration visitor could act on. A search
          box that filters a blur would be the one control on the card that answers,
          and it would answer by moving something nobody may touch. */}
      <DemoLock local>
        {!loading && grouped.length > 0 && (
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <TextField
              id="category-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
              label={t('categories.search.label')}
              placeholder={t('categories.search.placeholder')}
              /* `no-native-clear` for the reason index.css gives: a search box draws a
               cross of its own in the browser's colours, and it lands exactly where
               the magnifier sits. `pr-9` keeps a long name out from under it. */
              className="no-native-clear w-64 pr-9 max-sm:w-full"
              trailing={
                <IconSearch width={15} height={15} aria-hidden className="text-ink-faint" />
              }
            />
            <p className="pb-2.5 text-xs text-ink-faint">
              {searching
                ? t('categories.search.matches', { count: shownCount, total })
                : t('categories.search.total', { count: total })}
            </p>
          </div>
        )}

        {failure ? (
          <LoadError inline {...failure} />
        ) : loading ? (
          <p className="py-6 text-sm text-ink-faint">{t('categories.loading')}</p>
        ) : grouped.length === 0 ? (
          <p className="py-6 text-sm text-ink-faint">{t('categories.organisation.empty')}</p>
        ) : shown.length === 0 ? (
          <p className="py-6 text-sm text-ink-faint">{t('categories.search.none')}</p>
        ) : (
          /* Short names in a wide page: one column left about sixty percent of it empty
           and made the list four screens long. Parents start folded, so the reader sees
           nineteen headings rather than a hundred and six lines. */
          <ul className="grid items-start gap-x-6 gap-y-1 @min-[30rem]:grid-cols-2 @min-[48rem]:grid-cols-3">
            {shown.map(({ parent, children }) => {
              // A search result opens itself: hiding the child that matched behind a
              // fold would make the search useless.
              const expanded = searching || open.has(parent.id);
              return (
                <li key={parent.id} className="min-w-0 border-b border-line py-1.5">
                  {renaming === parent.id ? (
                    renameForm(parent)
                  ) : (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-expanded={expanded}
                        /* Read from the content, the two spans give "Logement3": they
                         are adjacent elements and nothing puts a space between them.
                         Spelt out here instead, and it still opens on the visible
                         name, which is what a voice-control user will say. */
                        aria-label={t('categories.parentToggle', {
                          name: parent.name,
                          count: children.length,
                        })}
                        onClick={() =>
                          setOpen((prev) => {
                            const next = new Set(prev);
                            if (next.has(parent.id)) next.delete(parent.id);
                            else next.add(parent.id);
                            return next;
                          })
                        }
                        className="flex min-w-0 flex-1 items-center gap-1.5 rounded-[var(--radius-sm)] px-1 py-1 text-left text-sm font-medium hover:bg-surface-2 pointer-coarse:min-h-9"
                      >
                        <IconCaretUp
                          width={13}
                          height={13}
                          className={clsx(
                            'shrink-0 text-ink-faint transition-transform',
                            !expanded && 'rotate-180',
                          )}
                        />
                        <span className="min-w-0 truncate" title={parent.name}>
                          {parent.name}
                        </span>
                        {children.length > 0 && (
                          <span className="shrink-0 tnum text-xs text-ink-faint">
                            {children.length}
                          </span>
                        )}
                      </button>
                      {/* Both controls beside the name they act on: at the right edge of a
                        full-width row the add sits 500 px from its parent. */}
                      <button
                        type="button"
                        onClick={() => setRenaming(parent.id)}
                        aria-label={t('categories.renameOne', { name: parent.name })}
                        title={t('categories.renameOne', { name: parent.name })}
                        className="shrink-0 rounded p-1.5 text-ink-faint hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9 pointer-coarse:min-w-9"
                      >
                        <IconEdit width={14} height={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAddingFor(addingFor === parent.id ? null : parent.id);
                          setOpen((prev) => new Set(prev).add(parent.id));
                        }}
                        aria-label={t('categories.addSubTo', { name: parent.name })}
                        title={t('categories.addSubTo', { name: parent.name })}
                        className="shrink-0 rounded p-1.5 text-ink-faint hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9 pointer-coarse:min-w-9"
                      >
                        <IconPlus width={14} height={14} />
                      </button>
                    </div>
                  )}

                  {expanded && children.length > 0 && (
                    <ul className="mb-1 ml-2.5 mt-1 space-y-0.5 border-l border-line pl-3">
                      {children.map((c) => (
                        <li key={c.id} className="text-sm text-ink-soft">
                          {renaming === c.id ? (
                            renameForm(c)
                          ) : (
                            /* A child row has nothing to expand, so its name stays the
                             rename target it has always been rather than growing a
                             button of its own on eighty-seven rows. */
                            <button
                              type="button"
                              onClick={() => setRenaming(c.id)}
                              title={t('categories.renameOne', { name: c.name })}
                              className="block w-full truncate rounded-[var(--radius-sm)] px-1 py-0.5 text-left hover:bg-surface-2 pointer-coarse:min-h-9"
                            >
                              {c.name}
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {addingFor === parent.id && (
                    <form
                      onSubmit={(e: FormEvent<HTMLFormElement>) => {
                        e.preventDefault();
                        const name = String(new FormData(e.currentTarget).get('name')).trim();
                        if (name) addSub.mutate({ name, parentId: parent.id });
                      }}
                      className="ml-2.5 mt-1 flex flex-col gap-2 border-l border-line pb-1 pl-3"
                    >
                      <TextField
                        id={`sub-${parent.id}`}
                        name="name"
                        label={t('categories.subName.label')}
                        placeholder={t('categories.subName.placeholder')}
                        autoFocus
                        required
                      />
                      <div className="flex justify-end gap-2">
                        <Button type="button" variant="ghost" onClick={() => setAddingFor(null)}>
                          {t('categories.cancel')}
                        </Button>
                        <Button type="submit" busy={addSub.isPending}>
                          {t('categories.add')}
                        </Button>
                      </div>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </DemoLock>
      {deleting && (
        <ConfirmDeleteDialog
          title={t('categories.delete.title')}
          name={deleting.name}
          bodySuffix={
            branch?.length
              ? t('categories.delete.bodyWithSubs', { count: branch.length })
              : t('categories.delete.body')
          }
          facts={
            /* Native, as the palette picker is: the slot is a paragraph, and the house
               Select is a box that cannot sit in one. */
            <label className="mt-2 flex flex-col gap-1.5">
              <span className="text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('categories.delete.moveTo')}
              </span>
              <select
                value={moveTo}
                onChange={(e) => setMoveTo(e.currentTarget.value)}
                className="w-full rounded-[var(--radius-sm)] border bg-surface px-3 py-2.5 text-sm text-ink pointer-coarse:min-h-9"
              >
                <option value="">{t('categories.delete.none')}</option>
                {destinations.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          }
          confirmLabel={t('categories.delete.confirm')}
          pendingLabel={t('categories.delete.pending')}
          error={
            remove.error
              ? remove.error instanceof ApiError
                ? remove.error.message
                : t('common:actionError')
              : null
          }
          pending={remove.isPending}
          onCancel={() => setDeleting(null)}
          onConfirm={() => remove.mutate({ id: deleting.id, to: moveTo })}
        />
      )}
    </Card>
  );
}

function RulesCard({
  rules,
  loading,
  failure,
  catOptions,
  categories,
  onToast,
  onRecategorize,
  recategorizing,
}: {
  rules: Rule[];
  loading: boolean;
  failure: LoadFailure | null;
  catOptions: SelectOption<string>[];
  categories: Category[];
  onToast: (msg: string, failed?: boolean) => void;
  onRecategorize: (notice?: string) => void;
  recategorizing: boolean;
}) {
  const { t } = useTranslation('settings');
  const qc = useQueryClient();
  const [categoryId, setCategoryId] = useState('');
  /** A refusal of the new rule, under the box it is about. */
  const [refusal, setRefusal] = useState<{
    on: 'pattern' | 'category' | 'priority';
    text: string;
  } | null>(null);
  const [formRef, refused] = useRefusalFocus();
  const refuse = (on: 'pattern' | 'category' | 'priority', text: string) => {
    setRefusal({ on, text });
    refused();
  };

  const invalidateRules = () => qc.invalidateQueries({ queryKey: qk.categories('rules') });

  /* What the new rule would move out of the categories its matches are filed in today.
     The run above only files what is filed nowhere, so without this question a rule that
     says "Carrefour is groceries" leaves every earlier Carrefour where it was. A failure
     says nothing: the rule is saved and the offer is a courtesy. */
  const [refile, setRefile] = useState<RefileProposal[] | null>(null);
  const offerRefile = useMutation({
    mutationFn: (ruleId: string) =>
      api.get<RefileProposal[]>(
        `/transactions/auto-categorize/preview?refileRule=${encodeURIComponent(ruleId)}`,
      ),
    onSuccess: (rows) => setRefile(rows.length > 0 ? rows : null),
  });

  const addRule = useMutation({
    mutationFn: (body: { pattern: string; categoryId: string; priority?: number }) =>
      api.post<Rule>('/categories/rules', body),
    onSuccess: (rule) => {
      void invalidateRules();
      onToast(t('categories.toast.ruleAdded'));
      // Re-run categorization so the user sees the rule take effect immediately.
      onRecategorize(t('categories.toast.ruleAdded'));
      offerRefile.mutate(rule.id);
    },
    onError: (e) => refuse('pattern', e instanceof ApiError ? e.message : t('common:actionError')),
  });

  // The deleted row takes its button and the focus with it: hand the focus to the next
  // row's button, or to the new rule's box once none is left.
  const deleted = useRef<{ id: string; at: number } | null>(null);
  /** The rule whose deletion is waiting for a second click. */
  const [confirming, setConfirming] = useState<string | null>(null);
  const table = useRef<HTMLUListElement>(null);
  const ruleLot = useLot(rules);
  const deleteRule = useMutation({
    mutationFn: (id: string) => api.del(`/categories/rules/${id}`),
    onSuccess: () => {
      void invalidateRules();
    },
    onError: (e) => {
      deleted.current = null;
      onToast(e instanceof ApiError ? e.message : t('common:actionError'), true);
    },
  });
  useEffect(() => {
    const gone = deleted.current;
    if (!gone || rules.some((r) => r.id === gone.id)) return;
    deleted.current = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    const left = table.current?.querySelectorAll<HTMLElement>('[data-delete-rule]') ?? [];
    (left[Math.min(gone.at, left.length - 1)] ?? document.getElementById('rule-pattern'))?.focus();
  }, [rules]);

  const [editing, setEditing] = useState<string | null>(null);
  // Back on the row's own edit button once the form closes, rather than on the page.
  const closeEdit = () => {
    const id = editing;
    setEditing(null);
    requestAnimationFrame(() => document.getElementById(`edit-rule-${id}`)?.focus());
  };

  const { user } = useAuth();
  const isDemo = user?.isDemo ?? false;

  /**
   * Written once and placed twice: at the right of the heading for an account that may
   * press it, and inside the locked region for the one that may not. The run files every
   * operation of the account that is filed nowhere, which is precisely the "tout casser
   * pour les autres" this card is being locked against.
   */
  const recategorizeButton = (
    <Button
      variant="outline"
      onClick={() => onRecategorize()}
      disabled={recategorizing}
      className="shrink-0"
    >
      {recategorizing ? t('categories.recategorizing') : t('categories.recategorize')}
    </Button>
  );

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const pattern = String(f.get('pattern')).trim();
    const priority = countInput(String(f.get('priority') ?? ''));
    if (addRule.isPending || !pattern) return;
    setRefusal(null);
    // No default: the first category of the list is an answer the reader never gave.
    if (!categoryId) {
      return refuse(
        'category',
        t('common:field.notChosen', { field: t('categories.table.category') }),
      );
    }
    if (Number.isNaN(priority)) {
      return refuse(
        'priority',
        t('common:field.notACount', { field: t('categories.table.priority') }),
      );
    }
    addRule.mutate(
      { pattern, categoryId, priority: priority || undefined },
      // Emptied on success only: a refusal leaves the pattern typed for the reader to correct.
      {
        onSuccess: () => {
          form.reset();
          setCategoryId('');
        },
      },
    );
  }

  return (
    // Raised while a rule's category list is open, or the next card paints over it.
    <Card className="relative animate-rise focus-within:z-10">
      {/* On the body: the card's entrance transform would otherwise hold `fixed` to it. */}
      {refile &&
        createPortal(
          <ReviewDialog
            refile
            proposals={refile}
            categories={categories}
            onClose={() => setRefile(null)}
            onApplied={({ categorized, stale }) => {
              setRefile(null);
              onToast(
                [
                  t('categories.toast.refiled', { count: categorized }),
                  stale > 0 && t('pages:transactions.autoResult.stale', { count: stale }),
                ]
                  .filter(Boolean)
                  .join(' · '),
              );
              invalidateOperation(qc);
            }}
          />,
          document.body,
        )}
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-3">
        <div>
          <h2 className="font-display text-lg tracking-tight">{t('categories.rules.title')}</h2>
          <p className="text-xs text-ink-faint">{t('categories.rules.desc')}</p>
        </div>
        {!isDemo && recategorizeButton}
      </div>

      <DemoLock local>
        {isDemo && <div className="mb-4 flex justify-end">{recategorizeButton}</div>}
        {failure ? (
          <LoadError inline {...failure} />
        ) : loading ? (
          <p className="py-6 text-sm text-ink-faint">{t('categories.loading')}</p>
        ) : rules.length === 0 ? (
          <p className="py-4 text-sm text-ink-faint">{t('categories.rules.empty')}</p>
        ) : (
          <>
            {/* A list rather than a table: a table needs 32rem, and in the scroller that bought
                it the open category list was clipped at every width. Each rule stacks below that. */}
            <div className="@container">
              <div
                aria-hidden
                className="hidden grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5rem_8rem] gap-x-4 border-b border-line py-2.5 text-xs font-medium uppercase tracking-wider text-ink-faint @min-[32rem]:grid"
              >
                <span>{t('categories.table.keyword')}</span>
                <span>{t('categories.table.category')}</span>
                <span className="text-right">{t('categories.table.priority')}</span>
                <span className="text-right">{t('categories.table.action')}</span>
              </div>
              <ul ref={table} className="text-sm">
                {ruleLot.shown.map((r, i) =>
                  editing === r.id ? (
                    <li key={r.id} className="border-b border-line py-3 last:border-0">
                      <p className="mb-2 font-medium break-words">{r.pattern}</p>
                      <RuleEditForm
                        rule={r}
                        catOptions={catOptions}
                        onDone={closeEdit}
                        onSaved={() => {
                          void invalidateRules();
                          onToast(t('categories.toast.ruleChanged'));
                          onRecategorize();
                        }}
                      />
                    </li>
                  ) : (
                    <li
                      key={r.id}
                      className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 border-b border-line py-3 last:border-0 hover:bg-surface-2 @min-[32rem]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5rem_8rem] @min-[32rem]:items-center"
                    >
                      <span className="font-medium break-words">{r.pattern}</span>
                      <span className="text-ink-soft">
                        {r.parentName ? `${r.parentName} / ${r.categoryName}` : r.categoryName}
                      </span>
                      <span className="tnum text-xs text-ink-faint @min-[32rem]:text-right @min-[32rem]:text-sm">
                        <span className="@min-[32rem]:sr-only">
                          {t('categories.table.priority')}{' '}
                        </span>
                        {r.priority}
                      </span>
                      <span className="col-start-2 row-span-3 row-start-1 self-start whitespace-nowrap text-right @min-[32rem]:col-start-auto @min-[32rem]:row-span-1 @min-[32rem]:row-start-auto @min-[32rem]:self-auto">
                        {confirming === r.id ? (
                          <span key="confirm" className="-my-1 inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (deleteRule.isPending) return;
                                setConfirming(null);
                                deleted.current = { id: r.id, at: i };
                                deleteRule.mutate(r.id);
                              }}
                              aria-label={t('categories.deleteRuleNamed', { pattern: r.pattern })}
                              className="rounded-[var(--radius-sm)] px-2 py-2.5 text-xs font-medium text-negative hover:underline"
                            >
                              {t('categories.deleteRuleYes')}
                            </button>
                            <button
                              type="button"
                              // Focus on the way back rather than on the deletion, so a
                              // second Enter by reflex does not confirm it.
                              autoFocus
                              onClick={() => setConfirming(null)}
                              className="rounded-[var(--radius-sm)] px-2 py-2.5 text-xs text-ink-faint hover:text-ink"
                            >
                              {t('categories.cancel')}
                            </button>
                          </span>
                        ) : (
                          <span key="actions" className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              id={`edit-rule-${r.id}`}
                              onClick={() => {
                                setConfirming(null);
                                setEditing(r.id);
                              }}
                              aria-label={t('categories.editRuleNamed', { pattern: r.pattern })}
                              title={t('categories.editRule')}
                              className="inline-flex items-center justify-center rounded p-2 text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9 pointer-coarse:min-w-9"
                            >
                              <IconEdit width={16} height={16} />
                            </button>
                            <button
                              type="button"
                              data-delete-rule
                              onClick={() => setConfirming(r.id)}
                              aria-disabled={deleteRule.isPending || undefined}
                              aria-label={t('categories.deleteRule')}
                              title={t('categories.deleteRule')}
                              className="inline-flex items-center justify-center rounded p-2 text-ink-soft transition-colors hover:bg-surface-2 hover:text-negative aria-disabled:opacity-40 pointer-coarse:min-h-9 pointer-coarse:min-w-9"
                            >
                              <IconTrash width={16} height={16} />
                            </button>
                          </span>
                        )}
                      </span>
                    </li>
                  ),
                )}
              </ul>
            </div>
            {ruleLot.left > 0 && (
              <LoadMore
                className="mt-3"
                label={t('categories.rules.loadMore', { count: ruleLot.left })}
                onClick={ruleLot.more}
              />
            )}
          </>
        )}

        <form
          ref={formRef}
          onSubmit={submit}
          className="mt-5 flex flex-wrap items-end gap-3 border-t border-line pt-5"
        >
          <TextField
            id="rule-pattern"
            name="pattern"
            label={t('categories.keyword.label')}
            placeholder={t('categories.keyword.placeholder')}
            className="w-48"
            required
            error={refusal?.on === 'pattern' ? refusal.text : undefined}
          />
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
              {t('categories.table.category')}
            </span>
            <Select
              value={categoryId}
              onChange={setCategoryId}
              options={catOptions}
              searchable
              ariaLabel={t('categories.ruleCategory.aria')}
              placeholder={t('common:field.choose')}
              error={refusal?.on === 'category' ? refusal.text : undefined}
            />
          </label>
          <TextField
            id="rule-priority"
            name="priority"
            inputMode="numeric"
            label={t('categories.table.priority')}
            placeholder="0"
            className="w-24"
            error={refusal?.on === 'priority' ? refusal.text : undefined}
          />
          <Button type="submit" disabled={catOptions.length === 0} busy={addRule.isPending}>
            {addRule.isPending ? t('categories.adding') : t('categories.add')}
          </Button>
        </form>
      </DemoLock>
    </Card>
  );
}

/**
 * A rule's category and priority, changed where the rule sits. The pattern stays as it is:
 * it is what the rule is, and a different one is a different rule.
 */
function RuleEditForm({
  rule,
  catOptions,
  onDone,
  onSaved,
}: {
  rule: Rule;
  catOptions: SelectOption<string>[];
  onDone: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('settings');
  const [categoryId, setCategoryId] = useState(rule.categoryId);
  const [refusal, setRefusal] = useState<{ on: 'category' | 'priority'; text: string } | null>(
    null,
  );
  const [formRef, refused] = useRefusalFocus();
  // The pencil that opened this form is gone, so the focus lands on its first field.
  useEffect(() => formRef.current?.querySelector('button')?.focus(), [formRef]);
  const refuse = (on: 'category' | 'priority', text: string) => {
    setRefusal({ on, text });
    refused();
  };

  const save = useMutation({
    mutationFn: (body: { categoryId: string; priority: number }) =>
      api.patch<Rule>(`/categories/rules/${rule.id}`, body),
    onSuccess: () => {
      onSaved();
      onDone();
    },
    onError: (e) => refuse('category', e instanceof ApiError ? e.message : t('common:actionError')),
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (save.isPending) return;
    const priority = countInput(String(new FormData(e.currentTarget).get('priority') ?? ''));
    setRefusal(null);
    if (Number.isNaN(priority)) {
      return refuse(
        'priority',
        t('common:field.notACount', { field: t('categories.table.priority') }),
      );
    }
    save.mutate({ categoryId, priority: priority ?? 0 });
  }

  return (
    <form ref={formRef} onSubmit={submit} className="flex flex-wrap items-end gap-3">
      <label className="block">
        <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
          {t('categories.table.category')}
        </span>
        <Select
          value={categoryId}
          onChange={setCategoryId}
          options={catOptions}
          searchable
          ariaLabel={t('categories.ruleCategoryOf', { pattern: rule.pattern })}
          error={refusal?.on === 'category' ? refusal.text : undefined}
        />
      </label>
      <TextField
        id={`rule-priority-${rule.id}`}
        name="priority"
        inputMode="numeric"
        label={t('categories.table.priority')}
        defaultValue={String(rule.priority)}
        placeholder="0"
        className="w-24"
        error={refusal?.on === 'priority' ? refusal.text : undefined}
      />
      <div className="ml-auto flex gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          {t('categories.cancel')}
        </Button>
        <Button type="submit" busy={save.isPending}>
          {t('categories.rule.save')}
        </Button>
      </div>
    </form>
  );
}
