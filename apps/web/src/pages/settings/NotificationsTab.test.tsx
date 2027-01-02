import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const { get, post, put, ApiError } = await import('../../test/doubles/api');
const { NotificationsTab } = await import('./NotificationsTab');

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});
afterEach(cleanup);

/* The account of a new reader: switched off, amounts off, the four default events on. */
const FRESH = {
  active: false,
  channel: 'ntfy',
  target: '',
  amounts: false,
  events: { bank: true, sync: true, low: true, price: true, big: false, month: false },
  lowBalance: 500,
  bigExpense: 300,
};

async function mount(saved: object = FRESH) {
  get.mockResolvedValue(saved);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NotificationsTab />
    </QueryClientProvider>,
  );
  await screen.findByRole('group', { name: t('channel') });
}

const t = (key: string) => i18n.t(`settings:notifications.${key}`);
const toggle = (name: string) => screen.getByRole('switch', { name });
const address = () => screen.getByLabelText(t('target')) as HTMLInputElement;

describe('the Notifications tab', () => {
  it('opens with amounts off and the four default events on', async () => {
    await mount();
    expect(toggle(t('amounts')).getAttribute('aria-checked')).toBe('false');
    const on = (id: string) => toggle(t(`events.${id}.title`)).getAttribute('aria-checked');
    expect(['bank', 'sync', 'low', 'price', 'big', 'month'].map(on)).toEqual([
      'true',
      'true',
      'true',
      'true',
      'false',
      'false',
    ]);
  });

  it('asks for a threshold only on the two events that take one, in euros', async () => {
    await mount();
    expect(screen.getAllByLabelText(t('threshold'))).toHaveLength(1);
    expect((screen.getByLabelText(t('threshold')) as HTMLInputElement).value).toBe('500');
    fireEvent.click(toggle(t('events.big.title')));
    fireEvent.click(toggle(t('events.month.title')));
    expect(screen.getAllByLabelText(t('threshold'))).toHaveLength(2);
    const [low, big] = screen.getAllByLabelText(t('threshold')) as HTMLInputElement[];
    expect([low!.value, big!.value]).toEqual(['500', '300']);
  });

  it('saves the whole form as typed, thresholds read as numbers', async () => {
    await mount();
    fireEvent.click(toggle(t('active')));
    fireEvent.change(address(), { target: { value: 'http://192.168.1.10:8090/badlen-bill' } });
    fireEvent.click(toggle(t('amounts')));
    fireEvent.change(screen.getByLabelText(t('threshold')), { target: { value: '750,5' } });
    put.mockResolvedValue({ ...FRESH });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: t('save') })));
    expect(put).toHaveBeenCalledWith('/notifications', {
      ...FRESH,
      active: true,
      target: 'http://192.168.1.10:8090/badlen-bill',
      amounts: true,
      lowBalance: 750.5,
    });
    expect(await screen.findByText(t('savedNotice'))).toBeTruthy();
  });

  it('sends a test with the channel and address on screen, saved or not', async () => {
    await mount();
    fireEvent.change(address(), { target: { value: ' http://ntfy.lan/x ' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: t('test') })));
    expect(post).toHaveBeenCalledWith('/notifications/test', {
      channel: 'ntfy',
      target: 'http://ntfy.lan/x',
    });
    expect(await screen.findByText(t('tested'))).toBeTruthy();
  });

  it('shows the server refusal when the test fails', async () => {
    await mount();
    post.mockRejectedValueOnce(new ApiError(502, 'Le service a répondu 401'));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: t('test') })));
    const refusal = await screen.findByRole('alert');
    expect(refusal.textContent).toBe('Le service a répondu 401');
    const follows = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(screen.getByRole('button', { name: t('test') }), refusal)).toBe(true);
    expect(follows(refusal, screen.getByRole('button', { name: t('save') }))).toBe(true);
  });

  it('switches channel from the chip group and hides the address for e-mail', async () => {
    await mount();
    const group = screen.getByRole('group', { name: t('channel') });
    fireEvent.click(within(group).getByRole('button', { name: t('channels.email') }));
    expect(screen.queryByLabelText(t('target'))).toBeNull();
    expect(
      within(group)
        .getByRole('button', { name: t('channels.email') })
        .getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('asks for no address on the e-mail channel', async () => {
    await mount({ ...FRESH, channel: 'email' });
    expect(screen.queryByLabelText(t('target'))).toBeNull();
    expect(screen.getByText(t('emailBody'))).toBeTruthy();
  });

  it('refuses a threshold that is not a number before sending anything', async () => {
    await mount();
    fireEvent.change(screen.getByLabelText(t('threshold')), { target: { value: 'beaucoup' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: t('save') })));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(t('thresholdInvalid')));
    expect(put).not.toHaveBeenCalled();
  });

  it('saves past a threshold cleared and then hidden, keeping the one saved', async () => {
    await mount();
    fireEvent.click(toggle(t('events.big.title')));
    fireEvent.change(screen.getAllByLabelText(t('threshold'))[1]!, { target: { value: '' } });
    fireEvent.click(toggle(t('events.big.title')));
    put.mockResolvedValue({ ...FRESH });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: t('save') })));
    expect(put).toHaveBeenCalledWith('/notifications', FRESH);
  });
});
