import { afterEach, beforeAll, describe, expect, it } from 'vitest';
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
const { startStaticDemo } = await import('./staticDemo');
const { DemoLoading } = await import('./DemoLoading');

beforeAll(async () => {
  await i18n.changeLanguage('fr');
  startStaticDemo();
  await act(async () => {});
});

afterEach(cleanup);

describe('the static demo loading screen', () => {
  it('shows the failure with its reload button once the worker fails after starting', async () => {
    render(<DemoLoading />);
    await act(async () => fake.onmessage!({ data: { stage: 'started' } } as MessageEvent));
    expect(screen.getByRole('progressbar')).toBeTruthy();
    await act(async () => fake.onmessage!({ data: { stage: 'failed' } } as MessageEvent));
    expect(screen.getByRole('alert').textContent).toContain(i18n.t('demo.failed'));
    expect(screen.getByRole('button', { name: i18n.t('demo.reload') })).toBeTruthy();
  });

  it('fails, rather than spin for ever, when the worker itself cannot start', async () => {
    render(<DemoLoading />);
    await act(async () => fake.onmessage!({ data: { stage: 'started' } } as MessageEvent));
    expect(screen.getByRole('progressbar')).toBeTruthy();
    await act(async () => fake.onerror!(new Event('error') as ErrorEvent));
    expect(screen.getByRole('alert')).toBeTruthy();
  });
});
