import { useState } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { DateField } = await import('./ui');
const { adoptServerPreferences } = await import('../lib/preferences');
const { PREF_LANG_KEY } = await import('../lib/preferences');

/** The reader's two choices that decide what a date looks like, set as a pair. */
async function reader(dateFormat: string, lang = 'fr'): Promise<void> {
  // The stored language first: `formatDate` reads it from storage rather than from
  // i18next, so applying the language first renders one pass behind.
  localStorage.setItem(PREF_LANG_KEY, lang);
  await i18n.changeLanguage(lang);
  adoptServerPreferences({ dateFormat, lang });
}

/**
 * The four notations a reader can have chosen, and the day they each show for the 12th of
 * January 2026. Three of them were contradicted by the box until now.
 */
const PREFERENCES = [
  { name: 'locale, in French', fmt: 'locale', lang: 'fr', shows: '12 janv. 2026' },
  { name: 'locale, in English', fmt: 'locale', lang: 'en', shows: '12 Jan 2026' },
  { name: 'day first', fmt: 'dmy', lang: 'fr', shows: '12/01/2026' },
  { name: 'ISO', fmt: 'iso', lang: 'fr', shows: '2026-01-12' },
];

const spelled = () => screen.queryByText(/^(Lu comme le|Read as) /);

function Harness({ placeholder }: { placeholder?: string }) {
  const [iso, setIso] = useState('');
  return <DateField id="d" label="Date" value={iso} onChange={setIso} placeholder={placeholder} />;
}

const field = () => screen.getByLabelText('Date') as HTMLInputElement;

/** The field as a screen uses it: the parent holds the ISO day it answers with. */
function Controlled({ initial, seen }: { initial: string; seen: string[] }) {
  const [iso, setIso] = useState(initial);
  return (
    <DateField
      id="d"
      label="Date"
      value={iso}
      onChange={(next) => {
        setIso(next);
        seen.push(next);
      }}
    />
  );
}

/** A backspace, as a browser emits one: one character less. */
const backspace = () =>
  fireEvent.change(field(), { target: { value: field().value.slice(0, -1) } });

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

/**
 * What the field shows while the reader is typing.
 *
 * It resynchronises on `value`, and doing that without looking at what it shows is the
 * defect: one backspace inside a complete date drops the parent's ISO day to `''`, so the
 * field erases the characters still under the cursor. The reader then sees an empty box,
 * and the screen that tells an empty field from a half-typed one refuses a save over a box
 * showing nothing. The gesture tested here is the real one, successive backspaces, and
 * not a substitution only select-all-then-delete produces.
 */
describe('a date field while it is being typed in', () => {
  afterEach(cleanup);
  // Day first, so what the box shows is what was typed: this is about the cursor and not
  // about the notation, which the two describes below take on.
  beforeAll(async () => {
    await reader('dmy', 'fr');
  });
  afterAll(async () => {
    await reader('locale', 'fr');
  });

  it('keeps what is under the cursor, and answers empty when it is empty', () => {
    const seen: string[] = [];
    render(<Controlled initial="2015-01-15" seen={seen} />);
    expect(field().value).toBe('15/01/2015');

    backspace();
    expect(field().value).toBe('15/01/201');
    expect(seen.at(-1)).toBe('');

    while (field().value !== '') backspace();
    expect(seen.at(-1)).toBe('');
    expect(field().value).toBe('');
  });

  /* And what comes from elsewhere still arrives: a form that loads, a period that is
     picked, a row that is reset all replace what is on screen. */
  it('still follows a value that changes from the screen', () => {
    function Outside() {
      const [iso, setIso] = useState('');
      return (
        <>
          <DateField id="d" label="Date" value={iso} onChange={setIso} />
          <button onClick={() => setIso('2020-06-01')}>charger</button>
        </>
      );
    }
    render(<Outside />);
    fireEvent.change(field(), { target: { value: '15/01' } });
    fireEvent.click(screen.getByRole('button', { name: 'charger' }));
    expect(field().value).toBe('01/06/2020');
  });
});

/**
 * The box is written by the application, not by the browser, so nothing about the reader's
 * date setting reached it: it wrote `JJ/MM/AAAA` at everybody. What follows is the rule
 * that replaced that, take every notation, write back the chosen one, and the reason
 * the taking cannot be silent: a date read the wrong way raises nothing at all, it saves
 * the wrong day.
 */
describe('a date box under the reader own notation', () => {
  afterEach(async () => {
    cleanup();
    await reader('locale', 'fr');
  });

  for (const { name, fmt, lang, shows } of PREFERENCES) {
    it(`shows a day it was handed in: ${name}`, async () => {
      await reader(fmt, lang);
      render(<Controlled initial="2026-01-12" seen={[]} />);
      expect(field().value).toBe(shows);
    });

    it(`writes back what was typed in another notation: ${name}`, async () => {
      await reader(fmt, lang);
      const seen: string[] = [];
      render(<Controlled initial="" seen={seen} />);
      // ISO typed by somebody reading French dates, and a slashed day typed by somebody
      // reading ISO: both are understood, and both come back in the reader's own words.
      fireEvent.change(field(), { target: { value: '2026-01-12' } });
      expect(seen.at(-1)).toBe('2026-01-12');
      fireEvent.blur(field());
      expect(field().value).toBe(shows);
    });
  }

  it('takes the notations a person actually types', async () => {
    await reader('iso');
    const seen: string[] = [];
    render(<Controlled initial="" seen={seen} />);
    for (const typed of ['25/12/2026', '25.12.2026', '25122026', '25 décembre 2026']) {
      fireEvent.change(field(), { target: { value: typed } });
      expect(seen.at(-1), typed).toBe('2026-12-25');
    }
    fireEvent.blur(field());
    expect(field().value).toBe('2026-12-25');
  });

  it('asks for the letters of the notation it will answer in', async () => {
    await reader('iso');
    render(<Harness />);
    expect(field().placeholder).toBe('AAAA-MM-JJ');
  });
});

/**
 * `03/04/2026` is the 3rd of April to one reader and the 4th of March to another. The
 * setting decides, and the screen says which it was: it is the only way the reader finds
 * out they were misread, since nothing here fails.
 */
describe('a date that reads two ways', () => {
  afterEach(async () => {
    cleanup();
    await reader('locale', 'fr');
  });

  it('is read the way the reader own format writes dates', async () => {
    await reader('dmy');
    const seen: string[] = [];
    render(<Controlled initial="" seen={seen} />);
    fireEvent.change(field(), { target: { value: '03/04/2026' } });
    expect(seen.at(-1)).toBe('2026-04-03');
    expect(spelled()?.textContent).toBe('Lu comme le 3 avril 2026');

    cleanup();
    await reader('iso');
    const other: string[] = [];
    render(<Controlled initial="" seen={other} />);
    fireEvent.change(field(), { target: { value: '03/04/2026' } });
    expect(other.at(-1)).toBe('2026-03-04');
    expect(spelled()?.textContent).toBe('Lu comme le 4 mars 2026');
  });

  it('keeps saying it after the box has been left', async () => {
    await reader('dmy');
    render(<Controlled initial="" seen={[]} />);
    fireEvent.change(field(), { target: { value: '03/04/2026' } });
    fireEvent.blur(field());
    expect(field().value).toBe('03/04/2026');
    expect(spelled()?.textContent).toBe('Lu comme le 3 avril 2026');
  });

  it('says nothing once the box itself names the month', async () => {
    await reader('locale', 'fr');
    render(<Controlled initial="" seen={[]} />);
    fireEvent.change(field(), { target: { value: '03/04/2026' } });
    expect(spelled()?.textContent).toBe('Lu comme le 3 avril 2026');
    fireEvent.blur(field());
    expect(field().value).toBe('03 avr. 2026');
    expect(spelled()).toBeNull();
  });

  it('says nothing about a day only one reading makes real', async () => {
    await reader('dmy');
    render(<Controlled initial="" seen={[]} />);
    fireEvent.change(field(), { target: { value: '25/12/2026' } });
    expect(spelled()).toBeNull();
  });

  it('says nothing about a day the screen filled in', async () => {
    await reader('dmy');
    render(<Controlled initial="2026-04-03" seen={[]} />);
    expect(field().value).toBe('03/04/2026');
    // Nobody typed it, so there is no misreading of anybody's to catch.
    expect(spelled()).toBeNull();
  });

  it('is described by what it understood, for a reader who cannot see it', async () => {
    await reader('dmy');
    render(<Controlled initial="" seen={[]} />);
    fireEvent.change(field(), { target: { value: '03/04/2026' } });
    expect(field().getAttribute('aria-describedby')).toBe(spelled()!.id);
  });
});

/**
 * A date the box could not read used to leave no trace at all: the text stood, the field
 * carried no mark, no sentence appeared, and the only thing that moved was a Save button
 * going grey somewhere else in the form. `31/02/2026` is the case that matters, because
 * it is a finished date and a day the calendar does not have.
 */
describe('a date the box could not read', () => {
  const refusal = () =>
    screen.queryByText(/calendrier|calendar|date complète|complete date/) as HTMLElement | null;

  afterEach(async () => {
    cleanup();
    await reader('locale', 'fr');
  });

  it('says a day the calendar does not have, as soon as it is typed', async () => {
    await reader('dmy');
    const seen: string[] = [];
    render(<Controlled initial="" seen={seen} />);
    fireEvent.change(field(), { target: { value: '31/02/2026' } });

    // The form is handed the empty day, which is exactly why the box has to speak.
    expect(seen.at(-1)).toBe('');
    expect(refusal()?.textContent).toBe("Ce jour n'existe pas au calendrier.");
    expect(field().getAttribute('aria-invalid')).toBe('true');
    expect(field().getAttribute('aria-describedby')).toBe(refusal()!.id);
  });

  it('waits for the way out before calling a half-typed date incomplete', async () => {
    await reader('dmy');
    render(<Controlled initial="" seen={[]} />);
    fireEvent.change(field(), { target: { value: '15/01' } });
    // Still being typed: scolding here would scold every reader halfway through a date.
    expect(refusal()).toBeNull();
    expect(field().getAttribute('aria-invalid')).toBeNull();

    fireEvent.blur(field());
    expect(refusal()?.textContent).toBe(
      "Saisissez une date complète, avec l'année en quatre chiffres.",
    );
  });

  it('takes it back as soon as the box reads a day again', async () => {
    await reader('dmy');
    render(<Controlled initial="" seen={[]} />);
    fireEvent.change(field(), { target: { value: '31/02/2026' } });
    expect(refusal()).toBeTruthy();

    fireEvent.change(field(), { target: { value: '07/10/2026' } });
    expect(refusal()).toBeNull();
    expect(field().getAttribute('aria-invalid')).toBeNull();
  });

  it('says nothing about an empty box, which is a day being taken away', async () => {
    await reader('dmy');
    render(<Controlled initial="2026-04-03" seen={[]} />);
    fireEvent.change(field(), { target: { value: '' } });
    fireEvent.blur(field());
    expect(refusal()).toBeNull();
  });

  it('says nothing about a date it did read', async () => {
    await reader('dmy');
    render(<Controlled initial="" seen={[]} />);
    for (const typed of ['25/12/2026', '2026-09-03', '3 septembre 2026']) {
      fireEvent.change(field(), { target: { value: typed } });
      expect(refusal(), typed).toBeNull();
    }
  });

  it('speaks English to an English reader', async () => {
    await reader('dmy', 'en');
    render(<Controlled initial="" seen={[]} />);
    fireEvent.change(field(), { target: { value: '31/02/2026' } });
    expect(refusal()?.textContent).toBe('That day is not on the calendar.');
  });
});
