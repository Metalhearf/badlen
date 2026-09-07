import { useState } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { DateField } = await import('./ui');

function Harness({ placeholder }: { placeholder?: string }) {
  const [iso, setIso] = useState('');
  return <DateField id="d" label="Date" value={iso} onChange={setIso} placeholder={placeholder} />;
}

const field = () => screen.getByLabelText('Date') as HTMLInputElement;

/** Le champ tel qu'un ecran l'utilise: le parent tient le jour ISO qu'il lui rend. */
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

/** Un retour arriere, tel qu'un navigateur l'emet: un caractere de moins. */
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
 * Ce que le champ affiche pendant que le lecteur tape.
 *
 * Il se resynchronise sur `value`, et il le faisait sans regarder ce qu'il montrait: un
 * seul retour arriere dans « 15/01/2015 » fait tomber le jour ISO du parent a `''`, donc
 * le champ effacait les quatre caracteres restes sous le curseur. Le lecteur voyait une
 * boite vide -- exactement l'effacement qu'il avait commence -- et l'ecran qui distingue
 * un champ vide d'une saisie a demi tapee lui refusait ensuite un enregistrement au-dessus
 * d'une boite qui ne montrait rien. Le geste teste ici est le vrai: des retours arriere
 * successifs, et non une substitution que seul tout-selectionner-puis-supprimer produit.
 */
describe('un champ de date pendant la frappe', () => {
  afterEach(cleanup);
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });

  it('garde ce qui est sous le curseur, et rend le vide quand il est vide', () => {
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

  /* Et ce qui vient d'ailleurs continue d'arriver: un formulaire charge, une periode
     choisie, une ligne reinitialisee remplacent bien ce qui est affiche. */
  it('suit toujours une valeur qui change depuis l ecran', () => {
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
