export type ThemeMode = 'light' | 'sepia' | 'dark';

export type ViewMode = 'split' | 'translated' | 'original';

export type ModelInputType = 'pdf' | 'png';

export type TargetLanguageCode =
  | 'fa'
  | 'ar'
  | 'en'
  | 'es'
  | 'fr'
  | 'de'
  | 'tr'
  | 'ru'
  | 'zh'
  | 'ja';

export interface TargetLanguageInfo {
  code: TargetLanguageCode;
  label: string;
  promptName: string;
  dir: 'rtl' | 'ltr';
}

export interface ApiKeyEntry {
  id: string;
  label: string;
  key: string;
  active: boolean;
}

export type KeyPoolStatus = 'ready' | 'cooldown' | 'exhausted' | 'inactive';

export interface ApiKeyStatusSummary {
  keyId: string;
  status: KeyPoolStatus;
  readyModelsCount: number;
  exhaustedModelsCount: number;
  cooldownRemainingMs: number;
}

export interface ModelConfig {
  id: string;
  inputType: ModelInputType;
  rpm: number;
  minDelayMs: number;
  tpmLimit?: number;
}

export interface ModelKeyRuntimeState {
  keyId: string;
  modelId: string;
  lastRequestTimestamp: number;
  exhaustedUntil: number | null;
  cooldownUntil: number | null;
  consecutive429Count: number;
}

export interface CachedTranslationRecord {
  fileHash: string;
  pageNumber: number;
  targetLanguage: TargetLanguageCode;
  translatedMarkdown: string;
  modelUsed: string;
  isRevealed: boolean;
  createdAt: string;
}

export interface TranslationResult extends CachedTranslationRecord {
  fromCache: boolean;
}

export type PageDisplayState =
  | { kind: 'empty' }
  | { kind: 'awaiting_confirmation'; pageNumber: number; isPrefetched: boolean; isPrefetching: boolean }
  | { kind: 'translating'; pageNumber: number; activeModel: string | null }
  | { kind: 'revealed'; result: TranslationResult }
  | { kind: 'error'; pageNumber: number; message: string };

export type PrefetchStatus =
  | { state: 'idle' }
  | { state: 'prefetching'; pageNumber: number }
  | { state: 'ready'; pageNumber: number }
  | { state: 'error'; pageNumber: number; message: string };

export interface AppSettings {
  apiKeys: ApiKeyEntry[];
  targetLanguage: TargetLanguageCode;
  fontSizePx: number;
  theme: ThemeMode;
}
