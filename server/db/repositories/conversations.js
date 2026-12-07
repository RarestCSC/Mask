import crypto from 'node:crypto';
import db, { transaction } from '../../db.js';

export const getConversation = (id) => db.prepare('SELECT * FROM conversations WHERE id=?').get(id);
export function listConversations(characterId) {
  return characterId
    ? db.prepare('SELECT * FROM conversations WHERE character_id=? ORDER BY updated_at DESC').all(characterId)
    : db.prepare('SELECT * FROM conversations ORDER BY updated_at DESC').all();
}
export function createConversation(characterId, title = '新对话') {
  const id = crypto.randomUUID(), now = Date.now();
  db.prepare('INSERT INTO conversations(id,character_id,title,message_count,created_at,updated_at) VALUES(?,?,?,0,?,?)')
    .run(id, characterId, title, now, now);
  return getConversation(id);
}
export function deleteConversation(id) { return db.prepare('DELETE FROM conversations WHERE id=?').run(id).changes > 0; }
// 重命名会话（规格：Session 支持重命名）
export function renameConversation(id, title) {
  return db.prepare('UPDATE conversations SET title=?, updated_at=? WHERE id=?')
    .run(String(title || '').slice(0, 120), Date.now(), id).changes > 0;
}
export function clearConversations(characterId) { return db.prepare('DELETE FROM conversations WHERE character_id=?').run(characterId).changes; }
export function syncConversation(id) {
  db.prepare('UPDATE conversations SET message_count=(SELECT COUNT(*) FROM messages WHERE conversation_id=?),updated_at=? WHERE id=?')
    .run(id, Date.now(), id);
}
export function setSummary(id, summary) { db.prepare('UPDATE conversations SET summary=? WHERE id=?').run(summary, id); }
export function replaceReply(conversationId, characterId, oldIds, replies) {
  return transaction(() => {
    for (const id of oldIds) db.prepare('DELETE FROM messages WHERE id=? AND conversation_id=?').run(id, conversationId);
    const saved = replies.map((reply) => insertMessage(conversationId, { characterId, ...reply }));
    syncConversation(conversationId);
    return saved;
  });
}
export function insertMessage(conversationId, { id = crypto.randomUUID(), characterId, role, content, type = 'text', meta = null, createdAt = Date.now() }) {
  db.prepare('INSERT INTO messages(id,conversation_id,character_id,role,content,type,created_at,meta) VALUES(?,?,?,?,?,?,?,?)')
    .run(id, conversationId, characterId, role, content, type, createdAt, meta && (typeof meta === 'string' ? meta : JSON.stringify(meta)));
  return { id, role, content, type, ...(meta ? { meta: typeof meta === 'string' ? meta : JSON.stringify(meta) } : {}) };
}
export const listMessages = (id) => db.prepare('SELECT * FROM messages WHERE conversation_id=? ORDER BY created_at ASC,rowid ASC').all(id);
export function deleteMessage(conversationId, messageId) {
  return transaction(() => {
    const changed = db.prepare('DELETE FROM messages WHERE id=? AND conversation_id=?').run(messageId, conversationId).changes > 0;
    if (changed) syncConversation(conversationId);
    return changed;
  });
}
export function recentMessages(id, limit) {
  return db.prepare('SELECT * FROM messages WHERE conversation_id=? ORDER BY created_at DESC,rowid DESC LIMIT ?').all(id, limit).reverse();
}
export function keepRecentMessages(id, limit) {
  transaction(() => {
    db.prepare(`DELETE FROM messages WHERE conversation_id=? AND id NOT IN (
      SELECT id FROM messages WHERE conversation_id=? ORDER BY created_at DESC,rowid DESC LIMIT ?
    )`).run(id, id, limit);
    syncConversation(id);
  });
}
