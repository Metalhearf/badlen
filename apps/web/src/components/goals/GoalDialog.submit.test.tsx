import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const { post, patch, ApiError } = await import('../../test/doubles/api');
const { GoalDialog } = await import('./GoalDialog');
type Goal = import('../../lib/goals').Goal;
const i18n = (await import('../../i18n')).default;

const stored = (over: Partial<Goal> = {}): Goal => ({
  id: 'g-1',
  kind: 'project',
  name: 'Apport',
  icon: null,
  targetAmount: '40000.00',
  monthlyExpenses: null,
  monthsCovered: null,
  horizonMonths: null,
  contributionAmount: null,
  contributionFrequency: null,
  accountIds: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  ...over,
});

function open(goal?: Goal) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <GoalDialog
        draft={
          goal ? { mode: 'edit', goal } : { mode: 'create', name: '', icon: null, targetAmount: '' }
        }
        accounts={[]}
        otherGoals={[]}
        onClose={() => {}}
        onSaved={() => {}}
      />
    </QueryClientProvider>,
  );
}

const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const save = () => screen.getByRole('button', { name: 'Enregistrer' });

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('a new goal', () => {
  // A name and no amount used to grey Save out with nothing on screen saying why.
  it('keeps Save lit without an amount, and the amount box is the one refused', async () => {
    open();
    fireEvent.change(box("Nom de l'objectif"), { target: { value: 'Apport' } });
    expect(save().hasAttribute('disabled')).toBe(false);
    await act(async () => box("Nom de l'objectif").form!.requestSubmit());
    expect(post).not.toHaveBeenCalled();
    expect(box('Montant cible').validity.valueMissing).toBe(true);
  });

  it('is sent by Enter in the amount', async () => {
    open();
    fireEvent.change(box("Nom de l'objectif"), { target: { value: 'Apport' } });
    fireEvent.change(box('Montant cible'), { target: { value: '40 000' } });
    await act(async () => box('Montant cible').form!.requestSubmit());
    expect(post).toHaveBeenCalledWith(
      '/goals',
      expect.objectContaining({ name: 'Apport', targetAmount: '40000' }),
    );
  });

  it('puts the focus on a refusal from the server rather than on the body', async () => {
    post.mockRejectedValueOnce(new ApiError(400, 'Le nom est trop long.'));
    open();
    fireEvent.change(box("Nom de l'objectif"), { target: { value: 'Apport' } });
    fireEvent.change(box('Montant cible'), { target: { value: '40 000' } });
    save().focus();
    await act(async () => save().click());
    expect(document.activeElement?.textContent).toBe('Le nom est trop long.');
  });
});

// The audit's two silent losses on this form: an undated goal saved with a 12-month
// horizon, and a contribution amount dropped when the rhythm stayed on "Aucune".
describe('correcting a goal', () => {
  it('leaves an undated goal undated unless the reader gives it a deadline', async () => {
    patch.mockResolvedValue({});
    open(stored());
    expect((screen.getByLabelText('Sans échéance') as HTMLInputElement).checked).toBe(true);
    fireEvent.change(box('Montant cible'), { target: { value: '45 000' } });
    await act(async () => box('Montant cible').form!.requestSubmit());
    const body = patch.mock.calls[0]![1] as Record<string, unknown>;
    expect(body).not.toHaveProperty('horizonMonths');
  });

  it('sends a null horizon when the reader removes the deadline', async () => {
    patch.mockResolvedValue({});
    open(stored({ horizonMonths: 24 }));
    fireEvent.click(screen.getByLabelText('Sans échéance'));
    await act(async () => box('Montant cible').form!.requestSubmit());
    expect(patch).toHaveBeenCalledWith(
      '/goals/g-1',
      expect.objectContaining({ horizonMonths: null }),
    );
  });

  it('does not rewrite a stored horizon the slider never moved', async () => {
    patch.mockResolvedValue({});
    open(stored({ horizonMonths: 24 }));
    await act(async () => box('Montant cible').form!.requestSubmit());
    const body = patch.mock.calls[0]![1] as Record<string, unknown>;
    expect(body).not.toHaveProperty('horizonMonths');
  });

  /* Audit finding: the dialog counted the horizon from today, the row from the day the goal
     was created, so the two showed different months for one goal. */
  it('opens on the months left and saves them on top of the months already elapsed', async () => {
    patch.mockResolvedValue({});
    const now = new Date();
    const sixMonthsAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 6, 1));
    open(stored({ horizonMonths: 18, createdAt: sixMonthsAgo.toISOString() }));
    const slider = screen.getByLabelText('Horizon') as HTMLInputElement;
    expect(screen.getByText(/^dans 12 mois/)).toBeTruthy();
    fireEvent.change(slider, { target: { value: String(Number(slider.value) + 1) } });
    await act(async () => box('Montant cible').form!.requestSubmit());
    expect(patch).toHaveBeenCalledWith(
      '/goals/g-1',
      expect.objectContaining({ horizonMonths: 19 }),
    );
  });

  it('files a typed contribution under a rhythm instead of dropping it', async () => {
    post.mockResolvedValue({});
    open();
    fireEvent.change(box("Nom de l'objectif"), { target: { value: 'Apport' } });
    fireEvent.change(box('Montant cible'), { target: { value: '1000' } });
    fireEvent.change(box('Montant'), { target: { value: '200' } });
    await act(async () => box('Montant cible').form!.requestSubmit());
    expect(post).toHaveBeenCalledWith(
      '/goals',
      expect.objectContaining({ contributionAmount: '200', contributionFrequency: 'month' }),
    );
  });
});
