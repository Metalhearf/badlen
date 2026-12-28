// Runs in the head, before the first paint, so a reload opens in the reader's palette
// instead of the default one until React mounts. It mirrors the ThemeProvider's reads of
// the same cached keys (src/lib/preferences.ts); the provider takes over from there and
// validates what this only passes through. A script file and not an inline one: the
// content security policy allows no inline script.
(function () {
  try {
    var read = function (key) {
      var raw = localStorage.getItem(key);
      return raw && raw.charAt(0) === '"' ? JSON.parse(raw) : raw;
    };
    var root = document.documentElement;
    var mode = read('badlen-theme-mode') || read('badlen-theme');
    var dark =
      mode === 'dark' ||
      (mode !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    root.setAttribute('data-theme', dark ? 'dark' : 'light');
    root.style.colorScheme = dark ? 'dark' : 'light';
    var skin = read('badlen-skin');
    if (skin) root.setAttribute('data-skin', skin);
    var vision = read('badlen-color-vision');
    if (vision === 'protan' || vision === 'deutan' || vision === 'tritan')
      root.setAttribute('data-vision', vision);
  } catch (e) {
    // A refused store means the default palette, which the stylesheet already draws.
  }
})();
