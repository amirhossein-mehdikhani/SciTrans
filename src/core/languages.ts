import type { TargetLanguageCode, TargetLanguageInfo } from '../types';

export const TARGET_LANGUAGES: readonly TargetLanguageInfo[] = [
  { code: 'fa', label: 'Persian (فارسی)', promptName: 'Persian (Farsi)', dir: 'rtl' },
  { code: 'ar', label: 'Arabic (العربية)', promptName: 'Arabic', dir: 'rtl' },
  { code: 'en', label: 'English', promptName: 'English', dir: 'ltr' },
  { code: 'es', label: 'Spanish (Español)', promptName: 'Spanish', dir: 'ltr' },
  { code: 'fr', label: 'French (Français)', promptName: 'French', dir: 'ltr' },
  { code: 'de', label: 'German (Deutsch)', promptName: 'German', dir: 'ltr' },
  { code: 'tr', label: 'Turkish (Türkçe)', promptName: 'Turkish', dir: 'ltr' },
  { code: 'ru', label: 'Russian (Русский)', promptName: 'Russian', dir: 'ltr' },
  { code: 'zh', label: 'Chinese (中文)', promptName: 'Simplified Chinese', dir: 'ltr' },
  { code: 'ja', label: 'Japanese (日本語)', promptName: 'Japanese', dir: 'ltr' },
] as const;

export function getTargetLanguageInfo(code: TargetLanguageCode): TargetLanguageInfo {
  return TARGET_LANGUAGES.find((lang) => lang.code === code) ?? TARGET_LANGUAGES[0];
}

export function isValidTargetLanguage(code: unknown): code is TargetLanguageCode {
  return typeof code === 'string' && TARGET_LANGUAGES.some((lang) => lang.code === code);
}
