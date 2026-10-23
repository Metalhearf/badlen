// Palette skins. Adding a new one = add an entry here + a matching
// `[data-skin='<id>']` token block in index.css. Nothing else to touch.
//
// Names and appearances only, no colours: index.css is the one place a palette is
// described, and the preview in Settings reads it through the cascade rather than
// through a copy kept here. A copy kept in this file would be unread by anything
// and free to drift from the stylesheet it paraphrases.
export interface Skin {
  id: string;
  label: string; // proper noun, not translated
  modes: ('light' | 'dark')[]; // appearances the palette ships; single-mode skins pin it
}

export const SKINS = [
  {
    id: 'tokyo-night',
    label: 'Tokyo Night',
    modes: ['light', 'dark'],
  },
  {
    // Renamed to Origins when Tokyo Night became the default; the id stays `badlen`
    // because it is already in stored preferences, in index.css and in the tests.
    id: 'badlen',
    label: 'Origins',
    modes: ['light', 'dark'],
  },
  {
    id: 'minimal',
    label: 'Minimal',
    modes: ['light', 'dark'],
  },
  {
    id: 'catppuccin-mocha',
    label: 'Catppuccin',
    modes: ['light', 'dark'],
  },
  {
    id: 'dracula',
    label: 'Dracula',
    modes: ['light', 'dark'],
  },
  {
    id: 'nord',
    label: 'Nord',
    modes: ['light', 'dark'],
  },
  {
    id: 'rose-pine',
    label: 'Rosé Pine',
    modes: ['light', 'dark'],
  },
  {
    id: 'gruvbox',
    label: 'Gruvbox',
    modes: ['light', 'dark'],
  },
  {
    id: 'solarized',
    label: 'Solarized',
    modes: ['light', 'dark'],
  },
  {
    id: 'github',
    label: 'GitHub',
    modes: ['light', 'dark'],
  },
  {
    id: 'ayu',
    label: 'Ayu',
    modes: ['light', 'dark'],
  },
  {
    id: 'high-contrast',
    label: 'High Contrast',
    modes: ['light', 'dark'],
  },
] as const satisfies readonly Skin[];

export type SkinId = (typeof SKINS)[number]['id'];
// First in the list is the default: one declaration, so the order a reader sees and
// the palette they get cannot drift apart.
export const DEFAULT_SKIN: SkinId = SKINS[0].id;

// The colour-vision overrides of the chart hues, each a `[data-vision='<id>']` block in
// index.css. `theme`, the first and the default, is no block at all: the palette's own hues.
export const COLOR_VISIONS = ['theme', 'protan', 'deutan', 'tritan'] as const;
export type ColorVision = (typeof COLOR_VISIONS)[number];
