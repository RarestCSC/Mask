import crypto from 'node:crypto';
import db, { transaction } from '../../db.js';

// 消息读取一律只取「生效版本」（is_active=1）。
// 同一 parent_id 下的多条 assistant 是 swipe 候选，用 sibling_idx 排序。
const ACTIVE_COLS = `m.*,
  (SELECT COUNT(*) FROM messages s
     WHERE s.conversation_id=m.conversation_id AND s.parent_id IS NOT NULL AND s.parent_id=m.parent_id
  ) AS sibling_count`;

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
  db.prepare('UPDATE conversations SET message_count=(SELECT COUNT(*) FROM messages WHERE conversation_id=? AND is_active=1),updated_at=? WHERE id=?')
    .run(id, Date.now(), id);
}
export function setSummary(id, summary) { db.prepare('UPDATE conversations SET summary=? WHERE id=?').run(summary, id); }

export function insertMessage(conversationId, {
  id = crypto.randomUUID(), characterId, role, content, type = 'text', meta = null,
  createdAt = Date.now(), parentId = null, siblingIdx = 0, isActive = 1,
}) {
  db.prepare(`INSERT INTO messages(id,conversation_id,character_id,role,content,type,created_at,meta,parent_id,sibling_idx,is_active)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, conversationId, characterId, role, content, type, createdAt,
      meta && (typeof meta === 'string' ? meta : JSON.stringify(meta)), parentId, siblingIdx, isActive ? 1 : 0);
  return { id, role, content, type, created_at: createdAt, parent_id: parentId, sibling_idx: siblingIdx, ...(meta ? { meta: typeof meta === 'string' ? meta : JSON.stringify(meta) } : {}) };
}

export function listMessages(conversationId, { includeInactive = false } = {}) {
  const where = includeInactive ? '' : 'AND m.is_active=1';
  return db.prepare(`SELECT ${ACTIVE_COLS} FROM messages m WHERE m.conversation_id=? ${where} ORDER BY m.created_at ASC, m.rowid ASC`).all(conversationId);
}

// 同一父节点下的所有版本（含当前生效的那条）
export function siblingsOf(conversationId, messageId) {
  const row = db.prepare('SELECT parent_id FROM messages WHERE conversation_id=? AND id=?').get(conversationId, messageId);
  if (!row || !row.parent_id) return [];
  return db.prepare(`SELECT ${ACTIVE_COLS} FROM messages m WHERE m.conversation_id=? AND m.parent_id=? ORDER BY m.sibling_idx ASC, m.rowid ASC`)
    .all(conversationId, row.parent_id);
}

export function nextSiblingIdx(conversationId, parentId) {
  if (!parentId) return 0;
  const row = db.prepare('SELECT COALESCE(MAX(sibling_idx), -1) AS n FROM messages WHERE conversation_id=? AND parent_id=?').get(conversationId, parentId);
  return (row?.n ?? -1) + 1;
}

// 切换到某个版本：同父节点只留一条 active
export function activateMessage(conversationId, messageId) {
  return transaction(() => {
    const row = db.prepare('SELECT parent_id FROM messages WHERE conversation_id=? AND id=?').get(conversationId, messageId);
    if (!row) return null;
    if (row.parent_id) {
      db.prepare('UPDATE messages SET is_active=0 WHERE conversation_id=? AND parent_id=?').run(conversationId, row.parent_id);
    }
    db.prepare('UPDATE messages SET is_active=1 WHERE conversation_id=? AND id=?').run(conversationId, messageId);
    syncConversation(conversationId);
    return listMessages(conversationId);
  });
}

// 把一段时间内的消息标记为失效（保留数据，供 swipe / 回溯）
export function deactivateMessages(conversationId, ids) {
  if (!ids.length) return 0;
  const stmt = db.prepare('UPDATE messages SET is_active=0 WHERE conversation_id=? AND id=?');
  let n = 0;
  for (const id of ids) n += stmt.run(conversationId, id).changes;
  return n;
}

// 兼容旧调用：以前是「删掉旧回复再插入新回复」，现在是「旧回复失效 + 插入新版本」
export function replaceReply(conversationId, characterId, oldIds, replies, { parentId = null } = {}) {
  return transaction(() => {
    deactivateMessages(conversationId, oldIds);
    let idx = nextSiblingIdx(conversationId, parentId);
    const saved = replies.map((reply) => insertMessage(conversationId, {
      characterId, ...reply, parentId, siblingIdx: idx++,
    }));
    syncConversation(conversationId);
    return saved;
  });
}

export const getMessage = (conversationId, id) =>
  db.prepare('SELECT rowid AS rowid, * FROM messages WHERE conversation_id=? AND id=?').get(conversationId, id);

export function updateMessage(conversationId, id, content) {
  const row = getMessage(conversationId, id);
  if (!row) return null;
  db.prepare('UPDATE messages SET content=?, edited_at=? WHERE id=? AND conversation_id=?').run(content, Date.now(), id, conversationId);
  return getMessage(conversationId, id);
}

// 删除某条消息之后（不含）的全部消息，用于「从这条重来 / 改完重发」
export function deleteMessagesAfter(conversationId, id) {
  const row = getMessage(conversationId, id);
  if (!row) return 0;
  const changed = db.prepare(`DELETE FROM messages WHERE conversation_id=? AND (created_at > ? OR (created_at = ? AND rowid > ?))`)
    .run(conversationId, row.created_at, row.created_at, row.rowid).changes;
  syncConversation(conversationId);
  return changed;
}

export function deleteMessage(conversationId, messageId) {
  return transaction(() => {
    const changed = db.prepare('DELETE FROM messages WHERE id=? AND conversation_id=?').run(messageId, conversationId).changes > 0;
    if (changed) syncConversation(conversationId);
    return changed;
  });
}
export function recentMessages(id, limit) {
  return db.prepare('SELECT * FROM messages WHERE conversation_id=? AND is_active=1 ORDER BY created_at DESC,rowid DESC LIMIT ?').all(id, limit).reverse();
}
