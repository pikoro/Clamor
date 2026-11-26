import { create } from 'zustand';
import {
  applyThemeColors,
  getPresetColors,
  type ThemeColors,
  type ThemeId,
} from '../lib/themes';

const THEME_ID_KEY = 'clamor_theme_id';
const CUSTOM_THEME_KEY = 'clamor_custom_theme';

function loadStoredThemeId(): ThemeId {
  const raw = localStorage.getItem(THEME_ID_KEY) as ThemeId | null;
  const valid: ThemeId[] = [
    'dark',
    'light',
    'red',
    'pink',
    'orange',
    'yellow',
    'green',
    'blue',
    'violet',
    'custom',
  ];
  return raw && valid.includes(raw) ? raw : 'dark';
}

function loadStoredCustomColors(): ThemeColors {
  const fallback = getPresetColors('dark');
  try {
    const raw = localStorage.getItem(CUSTOM_THEME_KEY);
    if (!raw) return { ...fallback };
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return { ...fallback };
  }
}

interface ThemeState {
  themeId: ThemeId;
  customColors: ThemeColors;
  activeColors: ThemeColors;
  initTheme: () => void;
  setTheme: (id: ThemeId) => void;
  setCustomColor: (key: keyof ThemeColors, value: string) => void;
  loadPresetIntoCustom: (presetId: Exclude<ThemeId, 'custom'>) => void;
  resetCustomColors: () => void;
}

export const useThemeStore = create<ThemeState>((set, get) => {
  const initialId = loadStoredThemeId();
  const initialCustom = loadStoredCustomColors();
  const initialActive = initialId === 'custom' ? initialCustom : getPresetColors(initialId);

  return {
    themeId: initialId,
    customColors: initialCustom,
    activeColors: initialActive,

    initTheme: () => {
      const { activeColors } = get();
      applyThemeColors(activeColors);
    },

    setTheme: (id) => {
      localStorage.setItem(THEME_ID_KEY, id);
      const colors = id === 'custom' ? get().customColors : getPresetColors(id);
      applyThemeColors(colors);
      set({ themeId: id, activeColors: colors });
    },

    setCustomColor: (key, value) => {
      const nextCustom = { ...get().customColors, [key]: value };
      localStorage.setItem(CUSTOM_THEME_KEY, JSON.stringify(nextCustom));
      localStorage.setItem(THEME_ID_KEY, 'custom');
      applyThemeColors(nextCustom);
      set({ themeId: 'custom', customColors: nextCustom, activeColors: nextCustom });
    },

    loadPresetIntoCustom: (presetId) => {
      const nextCustom = { ...getPresetColors(presetId) };
      localStorage.setItem(CUSTOM_THEME_KEY, JSON.stringify(nextCustom));
      localStorage.setItem(THEME_ID_KEY, 'custom');
      applyThemeColors(nextCustom);
      set({ themeId: 'custom', customColors: nextCustom, activeColors: nextCustom });
    },

    resetCustomColors: () => {
      const nextCustom = { ...getPresetColors('dark') };
      localStorage.setItem(CUSTOM_THEME_KEY, JSON.stringify(nextCustom));
      if (get().themeId === 'custom') {
        applyThemeColors(nextCustom);
        set({ customColors: nextCustom, activeColors: nextCustom });
      } else {
        set({ customColors: nextCustom });
      }
    },
  };
});
