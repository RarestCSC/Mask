// SQLite 单例。结构变更只通过 db/migrations.js 执行。
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { DB_PATH } from './config.js';
import { migrate } from './db/migrations.js';

// 第一次升级既有数据库前保留原文件（WAL checkpoint 后再复制，避免丢失未合并的写入）。
if (fs.existsSync(DB_PATH) && fs.statSync(DB_PATH).size > 0 && !fs.existsSync(`${DB_PATH}.pre-migrations.bak`)) {
  const backupDb = new DatabaseSync(DB_PATH);
  try {
    const legacy = !backupDb.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get();
    if (legacy) {
      backupDb.exec('PRAGMA wal_checkpoint(FULL)');
      fs.copyFileSync(DB_PATH, `${DB_PATH}.pre-migrations.bak`, fs.constants.COPYFILE_EXCL);
    }
  } finally { backupDb.close(); }
}
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');
migrate(db);

export function transaction(work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch { return row.value; }
}

export function setSetting(key, value) {
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .run(key, JSON.stringify(value));
}

export default db;
