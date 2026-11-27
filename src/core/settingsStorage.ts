import type { AppSettings } from '../types';

const SETTINGS_STORAGE_KEY = 'scitrans_settings_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  apiKey: '',
  fontSizePx: 17,
  theme: 'light',
  autoTranslate: true,
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_SETTINGS };
    }
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : DEFAULT_SETTINGS.apiKey,
      fontSizePx:
        typeof parsed.fontSizePx === 'number' && parsed.fontSizePx >= 13 && parsed.fontSizePx <= 26
          ? parsed.fontSizePx
          : DEFAULT_SETTINGS.fontSizePx,
      theme:
        parsed.theme === 'light' || parsed.theme === 'sepia' || parsed.theme === 'dark'
          ? parsed.theme
          : DEFAULT_SETTINGS.theme,
      autoTranslate:
        typeof parsed.autoTranslate === 'boolean'
          ? parsed.autoTranslate
          : DEFAULT_SETTINGS.autoTranslate,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}
