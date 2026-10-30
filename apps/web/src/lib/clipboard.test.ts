import { describe, it, expect, vi, afterEach } from 'vitest';

// Past the double the setup file installs for every other suite.
const { copyText } = await vi.importActual<typeof import('./clipboard')>('./clipboard');

/**
 * The case that mattered: `navigator.clipboard` is absent outside a secure context,
 * so on a self-hosted instance opened over plain HTTP every copy button did nothing
 * and said nothing, including the one handing over the 2FA recovery codes, which are
 * displayed once.
 */
const originalClipboard = navigator.clipboard;

function setClipboard(value: unknown) {
  Object.defineProperty(navigator, 'clipboard', { value, configurable: true });
}

afterEach(() => {
  setClipboard(originalClipboard);
  vi.restoreAllMocks();
});

describe('copyText', () => {
  it('goes through navigator.clipboard when it exists', async () => {
    const writeText = vi.fn(async () => undefined);
    setClipboard({ writeText });
    const exec = vi.fn(() => true);
    document.execCommand = exec;

    expect(await copyText('abc')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('abc');
    // The deprecated path is never reached by a browser that has the modern one.
    expect(exec).not.toHaveBeenCalled();
  });

  it('falls back on a selection when navigator.clipboard is absent', async () => {
    setClipboard(undefined);
    let copied: string | null = null;
    document.execCommand = vi.fn(() => {
      // The field is in the document at this point, which is what makes the
      // selection copyable; jsdom does not move focus on select(), so read it here.
      copied = document.querySelector('textarea')?.value ?? null;
      return true;
    });

    expect(await copyText('un-deux-trois')).toBe(true);
    expect(copied).toBe('un-deux-trois');
  });

  it('falls back as well when navigator.clipboard refuses', async () => {
    setClipboard({ writeText: vi.fn(async () => Promise.reject(new Error('refuse'))) });
    document.execCommand = vi.fn(() => true);

    expect(await copyText('abc')).toBe(true);
    expect(document.execCommand).toHaveBeenCalledWith('copy');
  });

  it('leaves no textarea behind it, even on failure', async () => {
    setClipboard(undefined);
    document.execCommand = vi.fn(() => {
      throw new Error('indisponible');
    });

    expect(await copyText('abc')).toBe(false);
    expect(document.querySelectorAll('textarea')).toHaveLength(0);
  });
});
