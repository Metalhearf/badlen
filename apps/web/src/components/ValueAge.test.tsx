import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { ValueAgeMark } from './ValueAge';

// A fixed "today" so an age is asserted rather than observed.
const TODAY = new Date('2026-08-01T10:00:00.000Z');

describe('ValueAgeMark', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(TODAY);
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('dit l age en clair, dans l unite qui se lit', () => {
    render(<ValueAgeMark date="2021-04-18" />);
    expect(screen.getByText('il y a 5 ans')).toBeTruthy();
  });

  it('parle aussi d une valeur ecrite ce matin, parce que le fait vaut dans les deux sens', () => {
    // No threshold anywhere: an age is shown because it is true, not because it
    // has become worth worrying about. Staying silent under some bound would be a
    // threshold with no name, and the reader could not tell a value typed today
    // from one the product simply says nothing about.
    render(<ValueAgeMark date="2026-08-01" />);
    expect(screen.getByText("aujourd'hui")).toBeTruthy();
  });

  it('dit la date entiere a qui ecoute la page', () => {
    render(<ValueAgeMark date="2021-04-18" />);
    // The token on its own is a stray duration once it leaves the column that
    // gives it meaning, which is exactly what a screen reader gets.
    const spoken = screen.getByText(/Valeur saisie le/);
    expect(spoken.className).toContain('sr-only');
    expect(spoken.textContent).toContain('2021');
  });

  it('ne rend rien sans date', () => {
    const { container } = render(<ValueAgeMark date={null} />);
    expect(container.textContent).toBe('');
  });

  it('ne porte ni pastille ni couleur d alerte', () => {
    // The whole decision: a stated value getting old is a fact, not a fault. A
    // property has no refresh cadence to be late against, so a warning here would
    // be permanent, and a permanent warning teaches the reader to skip the ones
    // that mean something.
    const { container } = render(<ValueAgeMark date="2015-01-01" />);
    const html = container.innerHTML;
    expect(html).toContain('text-ink-faint');
    expect(html).not.toContain('text-negative');
    expect(html).not.toContain('text-warning');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector('[role="status"]')).toBeNull();
  });
});
