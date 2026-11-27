import Database from '@tauri-apps/plugin-sql';
import type { CachedTranslationRecord, TargetLanguageCode } from '../types';

const DB_URL = 'sqlite:scitrans_cache.db';

interface SqlTranslationRow {
  file_hash: string;
  page_number: number;
  target_language: TargetLanguageCode;
  translated_markdown: string;
  model_used: string;
  is_revealed: number;
  created_at: string;
}

export interface TranslationCacheStore {
  getPage(
    fileHash: string,
    pageNumber: number,
    targetLanguage: TargetLanguageCode
  ): Promise<CachedTranslationRecord | null>;
  savePage(record: CachedTranslationRecord): Promise<void>;
  markRevealed(
    fileHash: string,
    pageNumber: number,
    targetLanguage: TargetLanguageCode
  ): Promise<void>;
  getRevealedPages(
    fileHash: string,
    targetLanguage: TargetLanguageCode
  ): Promise<CachedTranslationRecord[]>;
  getRevealedPageNumbers(
    fileHash: string,
    targetLanguage: TargetLanguageCode
  ): Promise<number[]>;
  deletePage(
    fileHash: string,
    pageNumber: number,
    targetLanguage: TargetLanguageCode
  ): Promise<void>;
}

function isTauriEnvironment(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function mapRow(row: SqlTranslationRow): CachedTranslationRecord {
  return {
    fileHash: row.file_hash,
    pageNumber: row.page_number,
    targetLanguage: row.target_language,
    translatedMarkdown: row.translated_markdown,
    modelUsed: row.model_used,
    isRevealed: Boolean(row.is_revealed),
    createdAt: row.created_at,
  };
}

class SqliteTranslationCache implements TranslationCacheStore {
  private dbPromise: Promise<Database> | null = null;

  private async getDb(): Promise<Database> {
    if (!this.dbPromise) {
      this.dbPromise = (async () => {
        const db = await Database.load(DB_URL);
        await db.execute(`
          CREATE TABLE IF NOT EXISTS translations (
            file_hash TEXT NOT NULL,
            page_number INTEGER NOT NULL,
            target_language TEXT NOT NULL DEFAULT 'fa',
            translated_markdown TEXT NOT NULL,
            model_used TEXT NOT NULL,
            is_revealed INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            PRIMARY KEY (file_hash, page_number, target_language)
          );
        `);
        await db.execute(`
          CREATE INDEX IF NOT EXISTS idx_translations_file_lang
            ON translations (file_hash, target_language);
        `);
        return db;
      })();
    }
    return this.dbPromise;
  }

  public async getPage(
    fileHash: string,
    pageNumber: number,
    targetLanguage: TargetLanguageCode
  ): Promise<CachedTranslationRecord | null> {
    const db = await this.getDb();
    const rows = await db.select<SqlTranslationRow[]>(
      `SELECT file_hash, page_number, target_language, translated_markdown, model_used, is_revealed, created_at
       FROM translations
       WHERE file_hash = $1 AND page_number = $2 AND target_language = $3
       LIMIT 1`,
      [fileHash, pageNumber, targetLanguage]
    );
    return rows.length > 0 ? mapRow(rows[0]) : null;
  }

  public async savePage(record: CachedTranslationRecord): Promise<void> {
    const db = await this.getDb();
    await db.execute(
      `INSERT INTO translations (file_hash, page_number, target_language, translated_markdown, model_used, is_revealed, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT(file_hash, page_number, target_language) DO UPDATE SET
         translated_markdown = excluded.translated_markdown,
         model_used = excluded.model_used,
         is_revealed = MAX(translations.is_revealed, excluded.is_revealed),
         created_at = excluded.created_at`,
      [
        record.fileHash,
        record.pageNumber,
        record.targetLanguage,
        record.translatedMarkdown,
        record.modelUsed,
        record.isRevealed ? 1 : 0,
        record.createdAt,
      ]
    );
  }

  public async markRevealed(
    fileHash: string,
    pageNumber: number,
    targetLanguage: TargetLanguageCode
  ): Promise<void> {
    const db = await this.getDb();
    await db.execute(
      `UPDATE translations
       SET is_revealed = 1
       WHERE file_hash = $1 AND page_number = $2 AND target_language = $3`,
      [fileHash, pageNumber, targetLanguage]
    );
  }

  public async getRevealedPages(
    fileHash: string,
    targetLanguage: TargetLanguageCode
  ): Promise<CachedTranslationRecord[]> {
    const db = await this.getDb();
    const rows = await db.select<SqlTranslationRow[]>(
      `SELECT file_hash, page_number, target_language, translated_markdown, model_used, is_revealed, created_at
       FROM translations
       WHERE file_hash = $1 AND target_language = $2 AND is_revealed = 1
       ORDER BY page_number ASC`,
      [fileHash, targetLanguage]
    );
    return rows.map(mapRow);
  }

  public async getRevealedPageNumbers(
    fileHash: string,
    targetLanguage: TargetLanguageCode
  ): Promise<number[]> {
    const db = await this.getDb();
    const rows = await db.select<Array<{ page_number: number }>>(
      `SELECT page_number
       FROM translations
       WHERE file_hash = $1 AND target_language = $2 AND is_revealed = 1
       ORDER BY page_number ASC`,
      [fileHash, targetLanguage]
    );
    return rows.map((r) => r.page_number);
  }

  public async deletePage(
    fileHash: string,
    pageNumber: number,
    targetLanguage: TargetLanguageCode
  ): Promise<void> {
    const db = await this.getDb();
    await db.execute(
      `DELETE FROM translations WHERE file_hash = $1 AND page_number = $2 AND target_language = $3`,
      [fileHash, pageNumber, targetLanguage]
    );
  }
}

export class MemoryTranslationCache implements TranslationCacheStore {
  private readonly store = new Map<string, CachedTranslationRecord>();

  private key(
    fileHash: string,
    pageNumber: number,
    targetLanguage: TargetLanguageCode
  ): string {
    return `${fileHash}:${pageNumber}:${targetLanguage}`;
  }

  public async getPage(
    fileHash: string,
    pageNumber: number,
    targetLanguage: TargetLanguageCode
  ): Promise<CachedTranslationRecord | null> {
    return this.store.get(this.key(fileHash, pageNumber, targetLanguage)) ?? null;
  }

  public async savePage(record: CachedTranslationRecord): Promise<void> {
    const k = this.key(record.fileHash, record.pageNumber, record.targetLanguage);
    const prev = this.store.get(k);
    this.store.set(k, {
      ...record,
      isRevealed: Boolean(record.isRevealed || prev?.isRevealed),
    });
  }

  public async markRevealed(
    fileHash: string,
    pageNumber: number,
    targetLanguage: TargetLanguageCode
  ): Promise<void> {
    const k = this.key(fileHash, pageNumber, targetLanguage);
    const existing = this.store.get(k);
    if (existing) {
      this.store.set(k, { ...existing, isRevealed: true });
    }
  }

  public async getRevealedPages(
    fileHash: string,
    targetLanguage: TargetLanguageCode
  ): Promise<CachedTranslationRecord[]> {
    return Array.from(this.store.values())
      .filter((r) => r.fileHash === fileHash && r.targetLanguage === targetLanguage && r.isRevealed)
      .sort((a, b) => a.pageNumber - b.pageNumber);
  }

  public async getRevealedPageNumbers(
    fileHash: string,
    targetLanguage: TargetLanguageCode
  ): Promise<number[]> {
    return (await this.getRevealedPages(fileHash, targetLanguage)).map((r) => r.pageNumber);
  }

  public async deletePage(
    fileHash: string,
    pageNumber: number,
    targetLanguage: TargetLanguageCode
  ): Promise<void> {
    this.store.delete(this.key(fileHash, pageNumber, targetLanguage));
  }
}

class LocalStorageFallbackCache implements TranslationCacheStore {
  private readonly storageKey = 'scitrans_translations_cache_v2';

  private readAll(): Record<string, CachedTranslationRecord> {
    try {
      const raw = localStorage.getItem(this.storageKey);
      return raw ? (JSON.parse(raw) as Record<string, CachedTranslationRecord>) : {};
    } catch {
      return {};
    }
  }

  private writeAll(data: Record<string, CachedTranslationRecord>): void {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(data));
    } catch {
      // Ignore storage quota errors
    }
  }

  private key(
    fileHash: string,
    pageNumber: number,
    targetLanguage: TargetLanguageCode
  ): string {
    return `${fileHash}:${pageNumber}:${targetLanguage}`;
  }

  public async getPage(
    fileHash: string,
    pageNumber: number,
    targetLanguage: TargetLanguageCode
  ): Promise<CachedTranslationRecord | null> {
    const all = this.readAll();
    return all[this.key(fileHash, pageNumber, targetLanguage)] ?? null;
  }

  public async savePage(record: CachedTranslationRecord): Promise<void> {
    const all = this.readAll();
    const k = this.key(record.fileHash, record.pageNumber, record.targetLanguage);
    const prev = all[k];
    all[k] = {
      ...record,
      isRevealed: Boolean(record.isRevealed || prev?.isRevealed),
    };
    this.writeAll(all);
  }

  public async markRevealed(
    fileHash: string,
    pageNumber: number,
    targetLanguage: TargetLanguageCode
  ): Promise<void> {
    const all = this.readAll();
    const k = this.key(fileHash, pageNumber, targetLanguage);
    if (all[k]) {
      all[k] = { ...all[k], isRevealed: true };
      this.writeAll(all);
    }
  }

  public async getRevealedPages(
    fileHash: string,
    targetLanguage: TargetLanguageCode
  ): Promise<CachedTranslationRecord[]> {
    const all = this.readAll();
    return Object.values(all)
      .filter((r) => r.fileHash === fileHash && r.targetLanguage === targetLanguage && r.isRevealed)
      .sort((a, b) => a.pageNumber - b.pageNumber);
  }

  public async getRevealedPageNumbers(
    fileHash: string,
    targetLanguage: TargetLanguageCode
  ): Promise<number[]> {
    return (await this.getRevealedPages(fileHash, targetLanguage)).map((r) => r.pageNumber);
  }

  public async deletePage(
    fileHash: string,
    pageNumber: number,
    targetLanguage: TargetLanguageCode
  ): Promise<void> {
    const all = this.readAll();
    delete all[this.key(fileHash, pageNumber, targetLanguage)];
    this.writeAll(all);
  }
}

export function createCacheStore(): TranslationCacheStore {
  if (isTauriEnvironment()) {
    return new SqliteTranslationCache();
  }
  if (typeof localStorage !== 'undefined') {
    return new LocalStorageFallbackCache();
  }
  return new MemoryTranslationCache();
}
