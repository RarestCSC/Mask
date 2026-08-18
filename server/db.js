// SQLite 数据库初始化与 schema 迁移（使用 Node 内置 node:sqlite，无需原生编译）
import { DatabaseSync } from 'node:sqlite';
import { DB_PATH } from './config.js';

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS characters (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  display_name  TEXT,
  avatar        TEXT,
  description   TEXT,
  personality   TEXT,
  scenario      TEXT,
  first_mes     TEXT,
  mes_example   TEXT,
  creator       TEXT,
  tags          TEXT,
  spec          TEXT,
  talkativeness REAL DEFAULT 0.5,
  nsfw          INTEGER DEFAULT 0,
  created_at    INTEGER,
  updated_at    INTEGER
);

CREATE TABLE IF NOT EXISTS conversations (
  id             TEXT PRIMARY KEY,
  character_id   TEXT NOT NULL,
  title          TEXT,
  summary        TEXT,
  message_count  INTEGER DEFAULT 0,
  created_at     INTEGER,
  updated_at     INTEGER,
  FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS messages (
  id              TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  character_id    TEXT NOT NULL,
  role            TEXT NOT NULL,
  content         TEXT,
  created_at      INTEGER,
  meta            TEXT,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS memories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  character_id TEXT NOT NULL,
  type        TEXT,
  content     TEXT NOT NULL,
  importance  REAL DEFAULT 0.5,
  keywords    TEXT,
  embedding   BLOB,
  pinned      INTEGER DEFAULT 0,
  source      TEXT,
  created_at  INTEGER,
  FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE
);

CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
  content, keywords,
  content='memories', content_rowid='id',
  tokenize='unicode61'
);

CREATE TABLE IF NOT EXISTS lorebook (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  character_id  TEXT NOT NULL,
  keys          TEXT,
  content       TEXT NOT NULL,
  enabled       INTEGER DEFAULT 1,
  case_sensitive INTEGER DEFAULT 0,
  order_idx     INTEGER DEFAULT 0,
  depth         INTEGER DEFAULT 3,
  created_at    INTEGER,
  FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE
);
`);

// 迁移：为旧数据库添加 nsfw 列
try { db.exec('ALTER TABLE characters ADD COLUMN nsfw INTEGER DEFAULT 0'); } catch (e) { /* 列已存在则忽略 */ }

// v2 迁移：消息类型 + 角色未成年/音色字段（幂等）
try { db.exec("ALTER TABLE messages ADD COLUMN type TEXT DEFAULT 'text'"); } catch (e) { /* 已存在 */ }
try { db.exec('ALTER TABLE characters ADD COLUMN minor INTEGER DEFAULT 0'); } catch (e) { /* 已存在 */ }
try { db.exec('ALTER TABLE characters ADD COLUMN voice TEXT'); } catch (e) { /* 已存在 */ }

// v2 新表：生图记录 + 自定义音色
db.exec(`
CREATE TABLE IF NOT EXISTS image_gens (
  id              TEXT PRIMARY KEY,
  character_id    TEXT NOT NULL,
  conversation_id TEXT,
  message_id      TEXT,
  prompt          TEXT,
  negative_prompt TEXT,
  provider        TEXT,
  model           TEXT,
  size            TEXT,
  nsfw            INTEGER DEFAULT 0,
  file            TEXT,
  status          TEXT DEFAULT 'done',
  error           TEXT,
  created_at      INTEGER,
  FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS voices (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  character_id TEXT,
  uri          TEXT,
  file         TEXT,
  provider     TEXT DEFAULT 'siliconflow',
  created_at   INTEGER
);
`);

// 设置读写辅助
export function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch { return row.value; }
}

export function setSetting(key, value) {
  const v = JSON.stringify(value);
  db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, v);
}

// 一次性安全网：把已知未成年角色标记为 minor=1（仅首次执行，之后用户可在编辑器里自由改回）
if (getSetting('minor_migrated') !== true) {
  try {
    db.exec("UPDATE characters SET minor=1 WHERE (name='林月' OR description LIKE '%高二%' OR description LIKE '%未成年%')");
  } catch (e) { /* 忽略 */ }
  setSetting('minor_migrated', true);
}

export default db;
