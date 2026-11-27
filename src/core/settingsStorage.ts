import type { ApiKeyEntry, AppSettings } from '../types';
import { isValidTargetLanguage } from './languages';

const SETTINGS_STORAGE_KEY = 'scitrans_settings_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  apiKeys: [],
  targetLanguage: 'fa',
  fontSizePx: 17,
  theme: 'light',
};

interface LegacySettingsShape {
  apiKey?: unknown;
  apiKeys?: unknown;
  targetLanguage?: unknown;
  fontSizePx?: unknown;
  theme?: unknown;
}

function sanitizeApiKeys(rawKeys: unknown, legacySingleKey: unknown): ApiKeyEntry[] {
  if (Array.isArray(rawKeys)) {
    return rawKeys
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .map((item, idx) => ({
        id: typeof item.id === 'string' && item.id.trim() ? item.id : `key-${idx + 1}`,
        label: typeof item.label === 'string' && item.label.trim() ? item.label.trim() : `Key ${idx + 1}`,
        key: typeof item.key === 'string' ? item.key.trim() : '',
        active: typeof item.active === 'boolean' ? item.active : true,
      }))
      .filter((entry) => entry.key.length > 0);
  }

  // Migrate legacy v1 single `apiKey` if present
  if (typeof legacySingleKey === 'string' && legacySingleKey.trim().length > 0) {
    return [
      {
        id: 'migrated-default',
        label: 'Project 1',
        key: legacySingleKey.trim(),
        active: true,
      },
    ];
  }

  return [];
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_SETTINGS, apiKeys: [] };
    }
    const parsed = JSON.parse(raw) as LegacySettingsShape;
    return {
      apiKeys: sanitizeApiKeys(parsed.apiKeys, parsed.apiKey),
      targetLanguage: isValidTargetLanguage(parsed.targetLanguage)
        ? parsed.targetLanguage
        : DEFAULT_SETTINGS.targetLanguage,
      fontSizePx:
        typeof parsed.fontSizePx === 'number' && parsed.fontSizePx >= 13 && parsed.fontSizePx <= 26
          ? parsed.fontSizePx
          : DEFAULT_SETTINGS.fontSizePx,
      theme:
        parsed.theme === 'light' || parsed.theme === 'sepia' || parsed.theme === 'dark'
          ? parsed.theme
          : DEFAULT_SETTINGS.theme,
    };
  } catch {
    return { ...DEFAULT_SETTINGS, apiKeys: [] };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}
