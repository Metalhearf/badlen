import { afterEach, beforeAll, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../../i18n';

const { post, put } = await import('../../test/doubles/api');
const { SmtpCard } = await import('./SmtpCard');

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});
afterEach(cleanup);

const STATUS = {
  source: 'database' as const,
  settings: { host: 'smtp.example.test', port: 587, secure: false, user: null, from: 'a@b.test' },
  passwordSet: false,
  passwordReadable: false,
};

const renderCard = (status: Parameters<typeof SmtpCard>[0]['status']) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SmtpCard status={status} />
    </QueryClientProvider>,
  );

// A focused button that turns disabled drops the focus to the page; waiting, it stays put.
it.each([
  ['admin.smtp.save', () => put.mockReturnValue(new Promise(() => {}))],
  ['admin.smtp.test', () => post.mockReturnValue(new Promise(() => {}))],
])('keeps %s in reach while its request runs', async (key, hang) => {
  hang();
  renderCard(STATUS);
  const button = screen.getByRole('button', { name: i18n.t(`settings:${key}`) });
  await act(async () => button.click());
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  const pressed = screen.getAllByRole('button').find((b) => b.getAttribute('aria-disabled'))!;
  expect(pressed.hasAttribute('disabled')).toBe(false);
});

it('only shows the server the environment sets, never its password, and offers no save', () => {
  const { container } = renderCard({
    ...STATUS,
    source: 'environment',
    settings: { ...STATUS.settings, user: 'postmaster@example.test' },
    passwordSet: true,
    passwordReadable: true,
  });

  expect(container.textContent).toContain(i18n.t('settings:admin.smtp.setByEnvironment'));
  expect(container.textContent).toContain('smtp.example.test');
  expect(container.textContent).toContain('postmaster@example.test');
  expect(container.querySelector('input')).toBeNull();
  expect(screen.queryByRole('button', { name: i18n.t('settings:admin.smtp.save') })).toBeNull();
  expect(screen.getByRole('button', { name: i18n.t('settings:admin.smtp.test') })).toBeTruthy();
});

it('keeps the form when the environment sets nothing', () => {
  const { container } = renderCard(STATUS);

  expect(container.textContent).not.toContain(i18n.t('settings:admin.smtp.setByEnvironment'));
  expect(container.querySelector('#smtp-host')).not.toBeNull();
});
