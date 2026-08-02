import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { Switch } = await import('./ui');

/**
 * What the switch owes a reader who is not looking at it.
 *
 * The colours are audited next door in switchContrast.test.ts, against the stylesheet.
 * This file is about the other half: the element it is, the state it announces, and
 * the name it answers to.
 */
afterEach(cleanup);

describe("l'interrupteur", () => {
  it("s'annonce comme un interrupteur et dit son etat", () => {
    render(<Switch checked={false} onChange={() => {}} label="Inscriptions" />);
    const sw = screen.getByRole('switch', { name: 'Inscriptions' });
    expect(sw).toHaveProperty('ariaChecked', 'false');

    cleanup();
    render(<Switch checked onChange={() => {}} label="Inscriptions" />);
    expect(screen.getByRole('switch', { name: 'Inscriptions' })).toHaveProperty(
      'ariaChecked',
      'true',
    );
  });

  it('est un bouton, ce qui est ce qui lui donne espace et entree', () => {
    // jsdom ne rejoue pas l'activation clavier native, donc le test tient l'element
    // plutot que la touche: c'est le navigateur qui declenche un `<button>` sur Espace
    // et sur Entree, et c'est justement pour cela que ce n'en est pas un `<div>`. Les
    // deux touches ont ete verifiees dans un vrai navigateur.
    render(<Switch checked={false} onChange={() => {}} label="Inscriptions" />);
    const sw = screen.getByRole('switch');
    expect(sw.tagName).toBe('BUTTON');
    // Sans `type`, un interrupteur pose dans un formulaire le soumettrait.
    expect(sw).toHaveProperty('type', 'button');
  });

  it("bascule vers l'autre etat, jamais vers le sien", () => {
    const onChange = vi.fn();
    render(<Switch checked onChange={onChange} label="Inscriptions" />);
    act(() => screen.getByRole('switch').click());
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('ne bascule pas quand il est desactive', () => {
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} disabled label="Inscriptions" />);
    act(() => screen.getByRole('switch').click());
    expect(onChange).not.toHaveBeenCalled();
  });

  it("peint l'anneau du rond lui-meme, faute de quoi la feuille le repeint", () => {
    // index.css se termine par un `* { border-color: var(--line) }` hors couche, et le
    // hors-couche bat tout le layered quelle que soit la specificite: `border-ink` ne
    // touchait jamais le rond, l'anneau sortait en --line et l'etat a l'arret tombait
    // a 1.35:1 au lieu des 11.00:1 vises (mesure dans Chromium). Le style en ligne
    // passe devant, et la valeur reste le jeton, donc l'anneau suit la palette.
    render(<Switch checked={false} onChange={() => {}} label="Inscriptions" />);
    const rond = screen.getByRole('switch').firstElementChild as HTMLElement;
    expect(rond.style.borderColor).toBe('var(--ink)');
  });

  it('reste sous le doigt du lecteur pendant que la requete part', () => {
    // Ces reglages s'enregistrent au basculement, donc les appelants ferment
    // l'interrupteur le temps de l'aller-retour. Avec l'attribut natif, le navigateur
    // deplace le focus sur <body> a la seconde ou il apparait: verifie dans Chromium,
    // un lecteur au clavier basculait un interrupteur et se retrouvait en haut de la
    // page, le second hors de portee sans retraverser tout le document. D'ou
    // aria-disabled, qui dit la meme chose sans deloger personne.
    const { rerender } = render(
      <Switch checked={false} onChange={() => {}} label="Inscriptions" />,
    );
    const sw = screen.getByRole('switch') as HTMLButtonElement;
    act(() => sw.focus());

    rerender(<Switch checked={false} onChange={() => {}} disabled label="Inscriptions" />);
    expect(sw.getAttribute('aria-disabled')).toBe('true');
    expect(sw.disabled).toBe(false);
    expect(document.activeElement).toBe(sw);
  });

  it("prend son nom du titre du reglage, et non du mot qui dit l'etat", () => {
    // Le mot visible a cote ("Activees") est l'etat, pas le nom. S'il servait de nom,
    // un lecteur d'ecran entendrait l'etat deux fois et le reglage jamais.
    render(
      <>
        <h2 id="titre">Autoriser les inscriptions</h2>
        <Switch checked labelledBy="titre" onChange={() => {}} />
        <span aria-hidden>Activees</span>
      </>,
    );
    expect(screen.getByRole('switch', { name: 'Autoriser les inscriptions' })).toBeTruthy();
    expect(screen.queryByRole('switch', { name: /Activees/ })).toBeNull();
  });
});
