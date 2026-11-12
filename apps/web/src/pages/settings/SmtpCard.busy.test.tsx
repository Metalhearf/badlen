import { afterEach, beforeAll, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../../i18n';

const { post, del } = await import('../../test/doubles/api');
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
  environmentConfigured: true,
};

// A focused button that turns disabled drops the focus to the page; waiting, it stays put.
it.each([
  ['admin.smtp.useEnvironment', () => del.mockReturnValue(new Promise(() => {}))],
  ['admin.smtp.test', () => post.mockReturnValue(new Promise(() => {}))],
])('keeps %s in reach while its request runs', async (key, hang) => {
  hang();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SmtpCard status={STATUS} />
    </QueryClientProvider>,
  );
  const button = screen.getByRole('button', { name: i18n.t(`settings:${key}`) });
  await act(async () => button.click());
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  const pressed = screen.getAllByRole('button').find((b) => b.getAttribute('aria-disabled'))!;
  expect(pressed.hasAttribute('disabled')).toBe(false);
});
