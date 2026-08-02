// Palette skins. Adding a new one = add an entry here + a matching
// `[data-skin='<id>']` token block in index.css. Nothing else to touch.
//
// Names and appearances only, no colours: index.css is the one place a palette is
// described, and the preview in Settings reads it through the cascade rather than
// through a copy kept here. A copy is what used to sit in this file, unread by
// anything and free to drift from the stylesheet it paraphrased.
export interface Skin {
  id: string;
  label: string; // proper noun, not translated
  modes: ('light' | 'dark')[]; // appearances the palette ships; single-mode skins pin it
}

export const SKINS = [
  {
    id: 'badlen',
    label: 'Badlen',
    modes: ['light', 'dark'],
  },
  {
    id: 'minimal',
    label: 'Minimal',
    modes: ['light', 'dark'],
  },
  {
    id: 'tokyo-night',
    label: 'Tokyo Night',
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
export const DEFAULT_SKIN: SkinId = 'badlen';
