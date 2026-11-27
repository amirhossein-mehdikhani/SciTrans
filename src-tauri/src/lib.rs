use tauri_plugin_sql::{Migration, MigrationKind};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migrations = vec![Migration {
        version: 1,
        description: "create_translations_cache_table",
        sql: "
            CREATE TABLE IF NOT EXISTS translations (
                file_hash TEXT NOT NULL,
                page_number INTEGER NOT NULL,
                translated_markdown TEXT NOT NULL,
                model_used TEXT NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY (file_hash, page_number)
            );
            CREATE INDEX IF NOT EXISTS idx_translations_file_hash
                ON translations (file_hash);
        ",
        kind: MigrationKind::Up,
    }];

    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:scitrans_cache.db", migrations)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
