import crypto from 'node:crypto';
import db, { transaction } from '../../db.js';

export function getCharacter(id) {
  return db.prepare('SELECT * FROM characters WHERE id=?').get(id);
}

export function listCharacters({ q = '', tag = '' } = {}) {
  let sql = `SELECT c.*,
    (SELECT content FROM messages WHERE character_id=c.id ORDER BY created_at DESC,rowid DESC LIMIT 1) AS last_message,
    (SELECT created_at FROM messages WHERE character_id=c.id ORDER BY created_at DESC,rowid DESC LIMIT 1) AS last_message_at
    FROM characters c WHERE 1=1`;
  const params = [];
  if (q) {
    sql += ' AND (c.name LIKE ? OR c.description LIKE ? OR c.personality LIKE ?)';
    params.push(...Array(3).fill(`%${q}%`));
  }
  if (tag) { sql += ' AND c.tags LIKE ?'; params.push(`%"${tag}"%`); }
  return db.prepare(sql + ' ORDER BY COALESCE(last_message_at,c.updated_at) DESC').all(...params);
}

// 这些列在 SQLite 里是 INTEGER，但调用方可能传布尔值（如 importCardObject 的 rich_ui），
// 而 node:sqlite 不接受布尔绑定，统一在这里收敛成 0/1。
const INT_COLUMNS = new Set(['rich_ui', 'nsfw', 'minor']);

export function saveCharacter(values, id = crypto.randomUUID()) {
  id ||= crypto.randomUUID();
  const columns = ['name', 'display_name', 'avatar', 'description', 'personality', 'scenario', 'first_mes',
    'mes_example', 'creator', 'tags', 'spec', 'talkativeness', 'nsfw', 'minor', 'voice',
    'background', 'chat_mode', 'rich_ui', 'reply_language', 'system_prompt', 'post_history_instructions', 'alternate_greetings', 'expression_images',
    'raw_card', 'creator_notes', 'adult', 'params'];
  const row = { id, updated_at: Date.now() };
  for (const key of columns) {
    const v = values[key] ?? null;
    row[key] = INT_COLUMNS.has(key) ? (v ? 1 : 0) : v;
  }
  if (getCharacter(id)) {
    db.prepare(`UPDATE characters SET ${columns.map((key) => `${key}=@${key}`).join(',')},updated_at=@updated_at WHERE id=@id`).run(row);
  } else {
    db.prepare(`INSERT INTO characters(id,${columns.join(',')},created_at,updated_at)
      VALUES(@id,${columns.map((key) => `@${key}`).join(',')},@updated_at,@updated_at)`).run(row);
  }
  return getCharacter(id);
}

export function deleteCharacter(id) {
  return transaction(() => {
    const character = getCharacter(id);
    if (!character) return null;
    // 级联删除由外键处理，FTS 同步交给 memories_ad 触发器。
    db.prepare('DELETE FROM characters WHERE id=?').run(id);
    return character;
  });
}
