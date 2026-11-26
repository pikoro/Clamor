export type ThemeId =
  | 'dark'
  | 'light'
  | 'red'
  | 'pink'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'violet'
  | 'custom';

export interface ThemeColors {
  bgRail: string;
  bgSidebar: string;
  bgPrimary: string;
  bgPanel: string;
  bgInput: string;
  bgFloating: string;
  bgHover: string;
  borderSubtle: string;
  textPrimary: string;
  textNormal: string;
  textMuted: string;
  accent: string;
  accentHover: string;
  accentFg: string;
  danger: string;
  success: string;
}

export interface ThemePreset {
  id: Exclude<ThemeId, 'custom'>;
  name: string;
  colors: ThemeColors;
}

export const THEME_COLOR_FIELDS: {
  key: keyof ThemeColors;
  cssVar: string;
  label: string;
  group: 'backgrounds' | 'foregrounds';
}[] = [
  { key: 'bgRail', cssVar: '--bg-rail', label: 'Server Rail Background', group: 'backgrounds' },
  { key: 'bgSidebar', cssVar: '--bg-sidebar', label: 'Sidebars Background', group: 'backgrounds' },
  { key: 'bgPrimary', cssVar: '--bg-primary', label: 'Main Chat & Modals', group: 'backgrounds' },
  { key: 'bgPanel', cssVar: '--bg-panel', label: 'User & Voice Panel', group: 'backgrounds' },
  { key: 'bgInput', cssVar: '--bg-input', label: 'Inputs & Message Box', group: 'backgrounds' },
  { key: 'bgFloating', cssVar: '--bg-floating', label: 'Menus & Popovers', group: 'backgrounds' },
  { key: 'bgHover', cssVar: '--bg-hover', label: 'Hover & Active Item', group: 'backgrounds' },
  { key: 'borderSubtle', cssVar: '--border-subtle', label: 'Borders & Dividers', group: 'backgrounds' },
  { key: 'textPrimary', cssVar: '--text-primary', label: 'Headings & Usernames', group: 'foregrounds' },
  { key: 'textNormal', cssVar: '--text-normal', label: 'Message & Body Text', group: 'foregrounds' },
  { key: 'textMuted', cssVar: '--text-muted', label: 'Muted & Timestamps', group: 'foregrounds' },
  { key: 'accent', cssVar: '--accent', label: 'Accent Color', group: 'foregrounds' },
  { key: 'accentHover', cssVar: '--accent-hover', label: 'Accent Hover', group: 'foregrounds' },
  { key: 'accentFg', cssVar: '--accent-fg', label: 'Accent Text', group: 'foregrounds' },
  { key: 'danger', cssVar: '--danger', label: 'Danger / Error', group: 'foregrounds' },
  { key: 'success', cssVar: '--success', label: 'Success / Online', group: 'foregrounds' },
];

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'dark',
    name: 'Dark',
    colors: {
      bgRail: '#1e1f22',
      bgSidebar: '#2b2d31',
      bgPrimary: '#313338',
      bgPanel: '#232428',
      bgInput: '#383a40',
      bgFloating: '#111214',
      bgHover: '#404249',
      borderSubtle: '#1e1f22',
      textPrimary: '#ffffff',
      textNormal: '#dbdee1',
      textMuted: '#949ba4',
      accent: '#5865f2',
      accentHover: '#4752c4',
      accentFg: '#ffffff',
      danger: '#f23f43',
      success: '#23a55a',
    },
  },
  {
    id: 'light',
    name: 'Light',
    colors: {
      bgRail: '#e3e5e8',
      bgSidebar: '#f2f3f5',
      bgPrimary: '#ffffff',
      bgPanel: '#ebedef',
      bgInput: '#ebedef',
      bgFloating: '#ffffff',
      bgHover: '#d7dade',
      borderSubtle: '#d4d7dc',
      textPrimary: '#060607',
      textNormal: '#2e3338',
      textMuted: '#5c6470',
      accent: '#5865f2',
      accentHover: '#4752c4',
      accentFg: '#ffffff',
      danger: '#da373c',
      success: '#248046',
    },
  },
  {
    id: 'red',
    name: 'Red',
    colors: {
      bgRail: '#1d1012',
      bgSidebar: '#2a1619',
      bgPrimary: '#341b1f',
      bgPanel: '#221114',
      bgInput: '#422227',
      bgFloating: '#140a0c',
      bgHover: '#4d272d',
      borderSubtle: '#1a0d10',
      textPrimary: '#fff5f6',
      textNormal: '#f3d8dc',
      textMuted: '#c29299',
      accent: '#e11d48',
      accentHover: '#be123c',
      accentFg: '#ffffff',
      danger: '#ff4d6d',
      success: '#22c55e',
    },
  },
  {
    id: 'pink',
    name: 'Pink',
    colors: {
      bgRail: '#1f111c',
      bgSidebar: '#2d1828',
      bgPrimary: '#361d30',
      bgPanel: '#251321',
      bgInput: '#45253d',
      bgFloating: '#160b14',
      bgHover: '#522c49',
      borderSubtle: '#1b0e18',
      textPrimary: '#fff5fc',
      textNormal: '#f5d9ee',
      textMuted: '#c795bc',
      accent: '#ec4899',
      accentHover: '#db2777',
      accentFg: '#ffffff',
      danger: '#f43f5e',
      success: '#34d399',
    },
  },
  {
    id: 'orange',
    name: 'Orange',
    colors: {
      bgRail: '#1f150e',
      bgSidebar: '#2c1e14',
      bgPrimary: '#352418',
      bgPanel: '#241810',
      bgInput: '#432e1e',
      bgFloating: '#160e09',
      bgHover: '#503724',
      borderSubtle: '#1a110b',
      textPrimary: '#fff7f0',
      textNormal: '#f3dfd0',
      textMuted: '#c49f83',
      accent: '#f97316',
      accentHover: '#ea580c',
      accentFg: '#ffffff',
      danger: '#ef4444',
      success: '#22c55e',
    },
  },
  {
    id: 'yellow',
    name: 'Yellow',
    colors: {
      bgRail: '#1d1a0f',
      bgSidebar: '#2a2515',
      bgPrimary: '#332d1a',
      bgPanel: '#221e11',
      bgInput: '#403820',
      bgFloating: '#141209',
      bgHover: '#4d4427',
      borderSubtle: '#19160c',
      textPrimary: '#fffdf0',
      textNormal: '#f2ebd0',
      textMuted: '#c2b687',
      accent: '#eab308',
      accentHover: '#ca8a04',
      accentFg: '#141209',
      danger: '#ef4444',
      success: '#22c55e',
    },
  },
  {
    id: 'green',
    name: 'Green',
    colors: {
      bgRail: '#0f1c15',
      bgSidebar: '#16291f',
      bgPrimary: '#1b3226',
      bgPanel: '#122119',
      bgInput: '#233f30',
      bgFloating: '#0a130e',
      bgHover: '#2a4c3a',
      borderSubtle: '#0d1812',
      textPrimary: '#f2fff7',
      textNormal: '#d4efe0',
      textMuted: '#8db8a0',
      accent: '#10b981',
      accentHover: '#059669',
      accentFg: '#ffffff',
      danger: '#f87171',
      success: '#22c55e',
    },
  },
  {
    id: 'blue',
    name: 'Blue',
    colors: {
      bgRail: '#0e1624',
      bgSidebar: '#152033',
      bgPrimary: '#1a273d',
      bgPanel: '#111a29',
      bgInput: '#22324d',
      bgFloating: '#090f19',
      bgHover: '#293c5c',
      borderSubtle: '#0c131f',
      textPrimary: '#f0f7ff',
      textNormal: '#d6e4f5',
      textMuted: '#8ea8c9',
      accent: '#3b82f6',
      accentHover: '#2563eb',
      accentFg: '#ffffff',
      danger: '#f87171',
      success: '#22c55e',
    },
  },
  {
    id: 'violet',
    name: 'Violet',
    colors: {
      bgRail: '#161124',
      bgSidebar: '#211936',
      bgPrimary: '#281f40',
      bgPanel: '#1b142c',
      bgInput: '#332852',
      bgFloating: '#0f0b1a',
      bgHover: '#3e3063',
      borderSubtle: '#130e20',
      textPrimary: '#f7f4ff',
      textNormal: '#e1d9f7',
      textMuted: '#a696cc',
      accent: '#8b5cf6',
      accentHover: '#7c3aed',
      accentFg: '#ffffff',
      danger: '#f43f5e',
      success: '#34d399',
    },
  },
];

export function getPresetColors(id: Exclude<ThemeId, 'custom'>): ThemeColors {
  return (THEME_PRESETS.find((t) => t.id === id) || THEME_PRESETS[0]).colors;
}

export function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.55;
}

export function applyThemeColors(colors: ThemeColors) {
  const root = document.documentElement;
  for (const field of THEME_COLOR_FIELDS) {
    root.style.setProperty(field.cssVar, colors[field.key]);
  }
  const light = isLightHex(colors.bgPrimary);
  root.style.colorScheme = light ? 'light' : 'dark';
  root.classList.toggle('dark', !light);
}
