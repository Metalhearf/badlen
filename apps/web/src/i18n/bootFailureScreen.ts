/**
 * The screen shown when no locale could be fetched, in both languages at once.
 *
 * The one place in the app that cannot use a translation: there is none loaded. It is
 * built node by node rather than from a string of HTML because the served policy is
 * `script-src 'self'` with no `'unsafe-inline'`, so an `onclick` attribute is dropped
 * by the browser and the reader is left with a dead button at the exact moment the
 * button is all there is. A listener carries no such attribute and survives it.
 */
export function renderBootFailureScreen(root: HTMLElement, reload: () => void): void {
  const wrap = document.createElement('div');
  wrap.style.cssText =
    'display:grid;min-height:100vh;place-items:center;padding:1rem;' +
    'text-align:center;font-family:system-ui,sans-serif;line-height:1.6';

  const inner = document.createElement('div');
  const fr = document.createElement('p');
  fr.textContent =
    'Les textes de l’interface n’ont pas pu être chargés. Vérifiez votre connexion, puis rechargez la page.';
  const en = document.createElement('p');
  en.textContent = 'The interface text could not be loaded. Check your connection, then reload.';

  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Recharger / Reload';
  button.style.cssText = 'margin-top:1rem;padding:.5rem 1rem;cursor:pointer';
  button.addEventListener('click', () => reload());

  inner.append(fr, en, button);
  wrap.append(inner);
  root.replaceChildren(wrap);
}
