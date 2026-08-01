import { useState } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { DateField } = await import('./ui');

function Harness({ placeholder }: { placeholder?: string }) {
  const [iso, setIso] = useState('');
  return <DateField id="d" label="Date" value={iso} onChange={setIso} placeholder={placeholder} />;
}

const field = () => screen.getByLabelText('Date') as HTMLInputElement;

/**
 * The pattern a date field spells out is the one thing on that field a reader reads
 * before typing, and it was the French `JJ/MM/AAAA` for everybody: the default lived in
 * the component signature, no call site overrode it, so all ten date fields of the app
 * said it in French to an English reader. Seen in a real browser, not in a test.
 */
describe('the date pattern a field spells out', () => {
  afterEach(cleanup);
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });
  afterAll(async () => {
    await i18n.changeLanguage('fr');
  });

  it('uses the letters of the reader language', async () => {
    render(<Harness />);
    expect(field().placeholder).toBe('JJ/MM/AAAA');
    cleanup();

    await i18n.changeLanguage('en');
    render(<Harness />);
    expect(field().placeholder).toBe('DD/MM/YYYY');
  });

  it('still lets a call site say something of its own', async () => {
    await i18n.changeLanguage('en');
    render(<Harness placeholder="1970-01-01" />);
    expect(field().placeholder).toBe('1970-01-01');
  });
});
