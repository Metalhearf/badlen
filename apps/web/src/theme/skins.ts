// Palette skins. Adding a new one = add an entry here + a matching
// `[data-skin='<id>']` token block in index.css. Nothing else to touch.
export interface ModeSwatch {
  bg: string;
  surface: string;
  brand: string;
  dots: string[];
}
export interface Skin {
  id: string;
  label: string; // proper noun, not translated
  modes: ('light' | 'dark')[]; // appearances the palette ships; single-mode skins pin it
  // Preview swatch per appearance, for the settings picker.
  swatches: Partial<Record<'light' | 'dark', ModeSwatch>>;
}

export const SKINS = [
  {
    id: 'badlen',
    label: 'Badlen',
    modes: ['light', 'dark'],
    swatches: {
      light: { bg: '#f6f4ef', surface: '#fffdf8', brand: '#1f6f53', dots: ['#1f6f53', '#2a78d6', '#eb6834', '#6a4bd0'] },
      dark: { bg: '#121210', surface: '#1a1a16', brand: '#57b394', dots: ['#57b394', '#3987e5', '#d95926', '#9085e9'] },
    },
  },
  {
    id: 'minimal',
    label: 'Minimal',
    modes: ['light', 'dark'],
    swatches: {
      light: { bg: '#ffffff', surface: '#f4f4f5', brand: '#18181b', dots: ['#059669', '#2563eb', '#ea580c', '#7c3aed'] },
      dark: { bg: '#09090b', surface: '#18181b', brand: '#fafafa', dots: ['#34d399', '#3b82f6', '#fb923c', '#a78bfa'] },
    },
  },
  {
    id: 'tokyo-night',
    label: 'Tokyo Night',
    modes: ['light', 'dark'],
    swatches: {
      light: { bg: '#e1e2e7', surface: '#e9e9ee', brand: '#2e7de9', dots: ['#587539', '#2e7de9', '#b15c00', '#7847bd'] },
      dark: { bg: '#1a1b26', surface: '#24283b', brand: '#7aa2f7', dots: ['#9ece6a', '#7aa2f7', '#ff9e64', '#bb9af7'] },
    },
  },
  {
    id: 'catppuccin-mocha',
    label: 'Catppuccin',
    modes: ['light', 'dark'],
    swatches: {
      light: { bg: '#eff1f5', surface: '#e6e9ef', brand: '#1e66f5', dots: ['#40a02b', '#1e66f5', '#fe640b', '#8839ef'] },
      dark: { bg: '#1e1e2e', surface: '#313244', brand: '#89b4fa', dots: ['#a6e3a1', '#89b4fa', '#fab387', '#cba6f7'] },
    },
  },
  {
    id: 'dracula',
    label: 'Dracula',
    modes: ['light', 'dark'],
    swatches: {
      light: { bg: '#f4f2f7', surface: '#ffffff', brand: '#7b3fb5', dots: ['#1c7c34', '#1a8fb5', '#c26518', '#c43a92'] },
      dark: { bg: '#282a36', surface: '#44475a', brand: '#bd93f9', dots: ['#50fa7b', '#8be9fd', '#ffb86c', '#ff79c6'] },
    },
  },
  {
    id: 'nord',
    label: 'Nord',
    modes: ['light', 'dark'],
    swatches: {
      light: { bg: '#eceff4', surface: '#ffffff', brand: '#5e81ac', dots: ['#5e7d4f', '#5e81ac', '#bf6a3f', '#96688f'] },
      dark: { bg: '#2e3440', surface: '#3b4252', brand: '#88c0d0', dots: ['#a3be8c', '#81a1c1', '#d08770', '#b48ead'] },
    },
  },
] as const satisfies readonly Skin[];

export type SkinId = (typeof SKINS)[number]['id'];
export const DEFAULT_SKIN: SkinId = 'badlen';
