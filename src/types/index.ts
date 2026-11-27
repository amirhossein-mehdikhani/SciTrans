export type ThemeMode = 'light' | 'sepia' | 'dark';

export type ViewMode = 'split' | 'persian' | 'original';

export type ModelInputType = 'pdf' | 'png';

export interface ModelConfig {
  id: string;
  inputType: ModelInputType;
  rpm: number;
  minDelayMs: number;
  tpmLimit?: number;
}

export interface ModelRuntimeState {
  id: string;
  lastRequestTimestamp: number;
  exhaustedUntil: number | null;
  consecutive429Count: number;
}

export interface TranslationResult {
  fileHash: string;
  pageNumber: number;
  translatedMarkdown: string;
  modelUsed: string;
  createdAt: string;
  fromCache: boolean;
}

export interface CachedTranslationRecord {
  fileHash: string;
  pageNumber: number;
  translatedMarkdown: string;
  modelUsed: string;
  createdAt: string;
}

export type PageTranslationStatus =
  | 'idle'
  | 'checking_cache'
  | 'translating'
  | 'ready'
  | 'error'
  | 'aborted';

export type PrefetchStatus =
  | { state: 'idle' }
  | { state: 'prefetching'; pageNumber: number }
  | { state: 'ready'; pageNumber: number }
  | { state: 'error'; pageNumber: number; message: string };

export interface AppSettings {
  apiKey: string;
  fontSizePx: number;
  theme: ThemeMode;
  autoTranslate: boolean;
}
