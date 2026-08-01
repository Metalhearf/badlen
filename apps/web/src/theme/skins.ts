// Palette skins. Adding a new one = add an entry here + a matching
// `[data-skin='<id>']` token block in index.css. Nothing else to touch.
interface ModeSwatch {
  bg: string;
  surface: string;
  brand: string;
  dots: string[];
}
export interface Skin {
  id: string;
  label: string; // proper noun, not translated
  modes: ('light' | 'dark')[]; // appearances the palette ships; single-mode skins pin it
  /**
   * Preview colours per appearance. Nothing reads these today: the picker in Settings is
   * a dropdown of names, and a native select cannot draw a colour. They stay because they
   * describe the palettes rather than the control that happened to show them, and because
   * the picker has already been three different shapes in as many days. Only `index.css`
   * is authoritative for how a palette actually looks; keep these in step with it when a
   * palette is added, and do not derive anything from them.
   */
  swatches: Partial<Record<'light' | 'dark', ModeSwatch>>;
}

export const SKINS = [
  {
    id: 'badlen',
    label: 'Badlen',
    modes: ['light', 'dark'],
    swatches: {
      light: {
        bg: '#f6f4ef',
        surface: '#fffdf8',
        brand: '#1f6f53',
        dots: ['#1f6f53', '#2a78d6', '#eb6834', '#6a4bd0'],
      },
      dark: {
        bg: '#121210',
        surface: '#1a1a16',
        brand: '#57b394',
        dots: ['#57b394', '#3987e5', '#d95926', '#9085e9'],
      },
    },
  },
  {
    id: 'minimal',
    label: 'Minimal',
    modes: ['light', 'dark'],
    swatches: {
      light: {
        bg: '#fafafa',
        surface: '#ffffff',
        brand: '#18181b',
        dots: ['#059669', '#2563eb', '#ea580c', '#7c3aed'],
      },
      dark: {
        bg: '#09090b',
        surface: '#101013',
        brand: '#fafafa',
        dots: ['#34d399', '#3b82f6', '#fb923c', '#a78bfa'],
      },
    },
  },
  {
    id: 'tokyo-night',
    label: 'Tokyo Night',
    modes: ['light', 'dark'],
    swatches: {
      light: {
        bg: '#e1e2e7',
        surface: '#e9e9ee',
        brand: '#0e64ce',
        dots: ['#587539', '#2e7de9', '#b15c00', '#7847bd'],
      },
      dark: {
        bg: '#1a1b26',
        surface: '#1f2335',
        brand: '#7aa2f7',
        dots: ['#9ece6a', '#7aa2f7', '#ff9e64', '#bb9af7'],
      },
    },
  },
  {
    id: 'catppuccin-mocha',
    label: 'Catppuccin',
    modes: ['light', 'dark'],
    swatches: {
      light: {
        bg: '#eff1f5',
        surface: '#e6e9ef',
        brand: '#135cea',
        dots: ['#40a02b', '#1e66f5', '#fe640b', '#8839ef'],
      },
      dark: {
        bg: '#1e1e2e',
        surface: '#272739',
        brand: '#89b4fa',
        dots: ['#a6e3a1', '#89b4fa', '#fab387', '#cba6f7'],
      },
    },
  },
  {
    id: 'dracula',
    label: 'Dracula',
    modes: ['light', 'dark'],
    swatches: {
      light: {
        bg: '#f4f2f7',
        surface: '#ffffff',
        brand: '#7b3fb5',
        dots: ['#1c7c34', '#1a8fb5', '#c26518', '#7b3fb5'],
      },
      dark: {
        bg: '#282a36',
        surface: '#2f3140',
        brand: '#bd93f9',
        dots: ['#50fa7b', '#8be9fd', '#ffb86c', '#bd93f9'],
      },
    },
  },
  {
    id: 'nord',
    label: 'Nord',
    modes: ['light', 'dark'],
    swatches: {
      light: {
        bg: '#eceff4',
        surface: '#ffffff',
        brand: '#5578a3',
        dots: ['#5e7d4f', '#608dc4', '#bf6a3f', '#95659d'],
      },
      dark: {
        bg: '#2e3440',
        surface: '#353c4a',
        brand: '#88c0d0',
        dots: ['#9ac374', '#81a1c1', '#d98166', '#ad8bcd'],
      },
    },
  },
  {
    id: 'rose-pine',
    label: 'Rosé Pine',
    modes: ['light', 'dark'],
    swatches: {
      light: {
        bg: '#faf4ed',
        surface: '#fffaf3',
        brand: '#7e6896',
        dots: ['#286983', '#4ca3b2', '#ea9d34', '#907aa9'],
      },
      dark: {
        bg: '#232136',
        surface: '#2a273f',
        brand: '#c4a7e7',
        dots: ['#3e8fb0', '#9ccfd8', '#f6c177', '#c4a7e7'],
      },
    },
  },
  {
    id: 'gruvbox',
    label: 'Gruvbox',
    modes: ['light', 'dark'],
    swatches: {
      light: {
        bg: '#fbf1c7',
        surface: '#f9f5d7',
        brand: '#767107',
        dots: ['#79740e', '#076678', '#d65d0e', '#8f3f71'],
      },
      dark: {
        bg: '#282828',
        surface: '#32302f',
        brand: '#b8bb26',
        dots: ['#b8bb26', '#458588', '#fe8019', '#b16286'],
      },
    },
  },
  {
    id: 'solarized',
    label: 'Solarized',
    modes: ['light', 'dark'],
    swatches: {
      light: {
        bg: '#eee8d5',
        surface: '#fdf6e3',
        brand: '#0075ba',
        dots: ['#859900', '#268bd2', '#cb4b16', '#6c71c4'],
      },
      dark: {
        bg: '#002b36',
        surface: '#073642',
        brand: '#41a1ea',
        dots: ['#859900', '#268bd2', '#cb4b16', '#6c71c4'],
      },
    },
  },
  {
    id: 'github',
    label: 'GitHub',
    modes: ['light', 'dark'],
    swatches: {
      light: {
        bg: '#f6f8fa',
        surface: '#ffffff',
        brand: '#0969da',
        dots: ['#1a7f37', '#0969da', '#bc4c00', '#8250df'],
      },
      dark: {
        bg: '#0d1117',
        surface: '#151b23',
        brand: '#4493f8',
        dots: ['#3fb950', '#4493f8', '#db6d28', '#a371f7'],
      },
    },
  },
  {
    id: 'ayu',
    label: 'Ayu',
    modes: ['light', 'dark'],
    swatches: {
      light: {
        bg: '#f8f9fa',
        surface: '#fcfcfc',
        brand: '#bb5900',
        dots: ['#86b300', '#22a4e6', '#fa8532', '#a37acc'],
      },
      dark: {
        bg: '#0d1017',
        surface: '#10141c',
        brand: '#ffb454',
        dots: ['#aad94c', '#59c2ff', '#ff8f40', '#d2a6ff'],
      },
    },
  },
  {
    id: 'high-contrast',
    label: 'High Contrast',
    modes: ['light', 'dark'],
    // `surface` only draws the preview's inner ring, so here it carries this skin's
    // hard outline (its own --line-strong): paper and surface are the same colour,
    // and a white ring on white would leave the tile looking empty.
    swatches: {
      light: {
        bg: '#ffffff',
        surface: '#000000',
        brand: '#0b3fa8',
        dots: ['#007907', '#026fb9', '#a94e00', '#6e00ba'],
      },
      dark: {
        bg: '#000000',
        surface: '#ffffff',
        brand: '#7cb0ff',
        dots: ['#63a744', '#0098f3', '#e05f00', '#ad56ff'],
      },
    },
  },
] as const satisfies readonly Skin[];

export type SkinId = (typeof SKINS)[number]['id'];
export const DEFAULT_SKIN: SkinId = 'badlen';
