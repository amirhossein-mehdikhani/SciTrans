import Database from '@tauri-apps/plugin-sql';
import type { CachedTranslationRecord } from '../types';

const DB_URL = 'sqlite:scitrans_cache.db';

interface SqlTranslationRow {
  file_hash: string;
  page_number: number;
  translated_markdown: string;
  model_used: string;
  created_at: string;
}

export interface TranslationCacheStore {
  getPage(fileHash: string, pageNumber: number): Promise<CachedTranslationRecord | null>;
  savePage(record: CachedTranslationRecord): Promise<void>;
  getAllPages(fileHash: string): Promise<CachedTranslationRecord[]>;
  getCachedPageNumbers(fileHash: string): Promise<number[]>;
  deletePage(fileHash: string, pageNumber: number): Promise<void>;
}

function isTauriEnvironment(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function mapRow(row: SqlTranslationRow): CachedTranslationRecord {
  return {
    fileHash: row.file_hash,
    pageNumber: row.page_number,
    translatedMarkdown: row.translated_markdown,
    modelUsed: row.model_used,
    createdAt: row.created_at,
  };
}

/**
 * Tauri SQLite persistent cache implementation backed by @tauri-apps/plugin-sql.
 */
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
            translated_markdown TEXT NOT NULL,
            model_used TEXT NOT NULL,
            created_at TEXT NOT NULL,
            PRIMARY KEY (file_hash, page_number)
          );
        `);
        await db.execute(`
          CREATE INDEX IF NOT EXISTS idx_translations_file_hash
            ON translations (file_hash);
        `);
        return db;
      })();
    }
    return this.dbPromise;
  }

  public async getPage(
    fileHash: string,
    pageNumber: number
  ): Promise<CachedTranslationRecord | null> {
    const db = await this.getDb();
    const rows = await db.select<SqlTranslationRow[]>(
      `SELECT file_hash, page_number, translated_markdown, model_used, created_at
       FROM translations
       WHERE file_hash = $1 AND page_number = $2
       LIMIT 1`,
      [fileHash, pageNumber]
    );
    return rows.length > 0 ? mapRow(rows[0]) : null;
  }

  public async savePage(record: CachedTranslationRecord): Promise<void> {
    const db = await this.getDb();
    await db.execute(
      `INSERT INTO translations (file_hash, page_number, translated_markdown, model_used, created_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT(file_hash, page_number) DO UPDATE SET
         translated_markdown = excluded.translated_markdown,
         model_used = excluded.model_used,
         created_at = excluded.created_at`,
      [
        record.fileHash,
        record.pageNumber,
        record.translatedMarkdown,
        record.modelUsed,
        record.createdAt,
      ]
    );
  }

  public async getAllPages(fileHash: string): Promise<CachedTranslationRecord[]> {
    const db = await this.getDb();
    const rows = await db.select<SqlTranslationRow[]>(
      `SELECT file_hash, page_number, translated_markdown, model_used, created_at
       FROM translations
       WHERE file_hash = $1
       ORDER BY page_number ASC`,
      [fileHash]
    );
    return rows.map(mapRow);
  }

  public async getCachedPageNumbers(fileHash: string): Promise<number[]> {
    const db = await this.getDb();
    const rows = await db.select<Array<{ page_number: number }>>(
      `SELECT page_number
       FROM translations
       WHERE file_hash = $1
       ORDER BY page_number ASC`,
      [fileHash]
    );
    return rows.map((r) => r.page_number);
  }

  public async deletePage(fileHash: string, pageNumber: number): Promise<void> {
    const db = await this.getDb();
    await db.execute(
      `DELETE FROM translations WHERE file_hash = $1 AND page_number = $2`,
      [fileHash, pageNumber]
    );
  }
}

/**
 * Browser fallback cache (IndexedDB/Memory) so `npm run dev` works outside the Tauri shell too.
 */
export class MemoryTranslationCache implements TranslationCacheStore {
  private readonly store = new Map<string, CachedTranslationRecord>();

  private key(fileHash: string, pageNumber: number): string {
    return `${fileHash}:${pageNumber}`;
  }

  public async getPage(
    fileHash: string,
    pageNumber: number
  ): Promise<CachedTranslationRecord | null> {
    return this.store.get(this.key(fileHash, pageNumber)) ?? null;
  }

  public async savePage(record: CachedTranslationRecord): Promise<void> {
    this.store.set(this.key(record.fileHash, record.pageNumber), record);
  }

  public async getAllPages(fileHash: string): Promise<CachedTranslationRecord[]> {
    return Array.from(this.store.values())
      .filter((r) => r.fileHash === fileHash)
      .sort((a, b) => a.pageNumber - b.pageNumber);
  }

  public async getCachedPageNumbers(fileHash: string): Promise<number[]> {
    return (await this.getAllPages(fileHash)).map((r) => r.pageNumber);
  }

  public async deletePage(fileHash: string, pageNumber: number): Promise<void> {
    this.store.delete(this.key(fileHash, pageNumber));
  }
}

class LocalStorageFallbackCache implements TranslationCacheStore {
  private readonly storageKey = 'scitrans_translations_cache_v1';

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
      // Ignore quota exceeded in browser fallback mode
    }
  }

  public async getPage(
    fileHash: string,
    pageNumber: number
  ): Promise<CachedTranslationRecord | null> {
    const all = this.readAll();
    return all[`${fileHash}:${pageNumber}`] ?? null;
  }

  public async savePage(record: CachedTranslationRecord): Promise<void> {
    const all = this.readAll();
    all[`${record.fileHash}:${record.pageNumber}`] = record;
    this.writeAll(all);
  }

  public async getAllPages(fileHash: string): Promise<CachedTranslationRecord[]> {
    const all = this.readAll();
    return Object.values(all)
      .filter((r) => r.fileHash === fileHash)
      .sort((a, b) => a.pageNumber - b.pageNumber);
  }

  public async getCachedPageNumbers(fileHash: string): Promise<number[]> {
    return (await this.getAllPages(fileHash)).map((r) => r.pageNumber);
  }

  public async deletePage(fileHash: string, pageNumber: number): Promise<void> {
    const all = this.readAll();
    delete all[`${fileHash}:${pageNumber}`];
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
