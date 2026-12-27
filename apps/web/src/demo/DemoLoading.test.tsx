import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();
let fake: Worker;
globalThis.Worker = class {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    fake = this as unknown as Worker;
  }
  postMessage() {}
  terminate() {}
} as unknown as typeof Worker;

let DemoLoading: typeof import('./DemoLoading').DemoLoading;

// The stage is module state and a failure is final, so each test starts a demo of its own.
beforeEach(async () => {
  vi.resetModules();
  await i18n.changeLanguage('fr');
  const { startStaticDemo } = await import('./staticDemo');
  ({ DemoLoading } = await import('./DemoLoading'));
  startStaticDemo();
  await act(async () => {});
});

afterEach(cleanup);

const send = (data: unknown) => act(async () => fake.onmessage!({ data } as MessageEvent));

describe('the static demo loading screen', () => {
  it('shows the failure with its reload button once the worker fails after starting', async () => {
    render(<DemoLoading />);
    await send({ stage: 'started' });
    expect(screen.getByRole('progressbar')).toBeTruthy();
    await send({ stage: 'failed' });
    expect(screen.getByRole('alert').textContent).toContain(i18n.t('demo.failed'));
    expect(screen.getByRole('button', { name: i18n.t('demo.reload') })).toBeTruthy();
  });

  // The worker reports a failed API load mid-download, then still sends its next steps;
  // the demo stayed on its ring at 93 % instead of showing the failure.
  it('keeps the failure over the steps the worker sends after it', async () => {
    render(<DemoLoading />);
    await send({ stage: 'failed' });
    await send({ stage: 'preparing' });
    await send({ stage: 'database' });
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('fails, rather than spin for ever, when the worker itself cannot start', async () => {
    render(<DemoLoading />);
    await send({ stage: 'started' });
    expect(screen.getByRole('progressbar')).toBeTruthy();
    await act(async () => fake.onerror!(new Event('error') as ErrorEvent));
    expect(screen.getByRole('alert')).toBeTruthy();
  });
});
