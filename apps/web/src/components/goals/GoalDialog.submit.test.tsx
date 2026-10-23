import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const { post, ApiError } = await import('../../test/doubles/api');
const { GoalDialog } = await import('./GoalDialog');
const i18n = (await import('../../i18n')).default;

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <GoalDialog
        draft={{ mode: 'create', name: '', icon: null, targetAmount: '' }}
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
    expect(box('Objectif cible').validity.valueMissing).toBe(true);
  });

  it('is sent by Enter in the amount', async () => {
    open();
    fireEvent.change(box("Nom de l'objectif"), { target: { value: 'Apport' } });
    fireEvent.change(box('Objectif cible'), { target: { value: '40 000' } });
    await act(async () => box('Objectif cible').form!.requestSubmit());
    expect(post).toHaveBeenCalledWith(
      '/goals',
      expect.objectContaining({ name: 'Apport', targetAmount: '40000' }),
    );
  });

  it('puts the focus on a refusal from the server rather than on the body', async () => {
    post.mockRejectedValueOnce(new ApiError(400, 'Le nom est trop long.'));
    open();
    fireEvent.change(box("Nom de l'objectif"), { target: { value: 'Apport' } });
    fireEvent.change(box('Objectif cible'), { target: { value: '40 000' } });
    save().focus();
    await act(async () => save().click());
    expect(document.activeElement?.textContent).toBe('Le nom est trop long.');
  });
});
