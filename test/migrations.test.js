import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../server/db/migrations.js';

test('旧版数据库保留数据升级，重复执行安全，FTS 随增删更新', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE characters (id TEXT PRIMARY KEY,name TEXT NOT NULL,description TEXT);
    CREATE TABLE memories (id INTEGER PRIMARY KEY AUTOINCREMENT,character_id TEXT NOT NULL,
      content TEXT NOT NULL,keywords TEXT,FOREIGN KEY(character_id) REFERENCES characters(id) ON DELETE CASCADE);
    CREATE VIRTUAL TABLE memories_fts USING fts5(content,keywords,content='memories',content_rowid='id',tokenize='unicode61');
    INSERT INTO characters(id,name,description) VALUES('a','旧角色','旧角色描述');
    INSERT INTO memories(character_id,content,keywords) VALUES('a','旧记忆','["旧记忆"]');
  `);
  try {
    migrate(db);
    migrate(db);
    assert.deepEqual(db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((r) => r.version), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    assert.equal(db.prepare('SELECT name FROM characters WHERE id=?').get('a').name, '旧角色');
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM memories_fts WHERE memories_fts MATCH '旧记忆'").get().n, 1);
    db.prepare('INSERT INTO memories(character_id,content,keywords) VALUES(?,?,?)').run('a', '新记忆', '["新记忆"]');
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM memories_fts WHERE memories_fts MATCH '新记忆'").get().n, 1);
    db.prepare('UPDATE memories SET content=?, keywords=? WHERE content=?').run('修改后的记忆', '["修改后的记忆"]', '新记忆');
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM memories_fts WHERE memories_fts MATCH '新记忆'").get().n, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM memories_fts WHERE memories_fts MATCH '修改后的记忆'").get().n, 1);
    db.prepare('DELETE FROM characters WHERE id=?').run('a');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM memories_fts').get().n, 0);
  } finally { db.close(); }
});
