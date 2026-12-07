import db from '../../db.js';

export function insertMemory(characterId, { type, content, importance = 0.5, keywords = [], embedding, pinned = 0, source = 'manual' }) {
  return db.prepare(`INSERT INTO memories(character_id,type,content,importance,keywords,embedding,pinned,source,created_at)
    VALUES(?,?,?,?,?,?,?,?,?)`).run(characterId, type, content, importance, JSON.stringify(keywords), embedding, pinned ? 1 : 0, source, Date.now()).lastInsertRowid;
}
export function listMemories(characterId) {
  return db.prepare('SELECT id,type,content,importance,keywords,pinned,source,created_at FROM memories WHERE character_id=? ORDER BY pinned DESC,importance DESC,created_at DESC').all(characterId)
    .map((row) => ({ ...row, keywords: JSON.parse(row.keywords || '[]') }));
}
export const vectorMemories = (characterId) => db.prepare('SELECT id,content,embedding,importance FROM memories WHERE character_id=? AND pinned=0').all(characterId);
export const pinnedMemories = (characterId) => db.prepare('SELECT id,content FROM memories WHERE character_id=? AND pinned=1').all(characterId);
export function searchMemories(characterId, query) {
  return db.prepare(`SELECT m.id,m.content FROM memories_fts JOIN memories AS m ON m.id=memories_fts.rowid
    WHERE memories_fts MATCH ? AND m.character_id=? AND m.pinned=0 ORDER BY rank LIMIT 20`).all(query, characterId);
}
// 关键词兜底：trigram 索引对 1~2 个字的查询无能为力（中文里很常见），
// 这里用 LIKE 直接扫这个角色的记忆（单角色通常几百条，代价可接受）。
export function searchMemoriesLike(characterId, term, limit = 20) {
  const like = `%${String(term).replace(/[%_]/g, '')}%`;
  if (!like.replace(/%/g, '')) return [];
  return db.prepare(`SELECT id,content FROM memories WHERE character_id=? AND pinned=0 AND (content LIKE ? OR keywords LIKE ?)
    ORDER BY importance DESC, created_at DESC LIMIT ?`).all(characterId, like, like, limit);
}
export const getMemory = (characterId, id) => db.prepare('SELECT * FROM memories WHERE id=? AND character_id=?').get(id, characterId);
export function updateMemory(characterId, id, patch) {
  const cur = getMemory(characterId, id);
  if (!cur) return null;
  const content = typeof patch.content === 'string' && patch.content.trim() ? patch.content.trim() : cur.content;
  const type = typeof patch.type === 'string' && patch.type ? patch.type : cur.type;
  const importance = Number.isFinite(Number(patch.importance)) ? Math.max(0, Math.min(1, Number(patch.importance))) : cur.importance;
  db.prepare('UPDATE memories SET content=?,type=?,importance=? WHERE id=? AND character_id=?').run(content, type, importance, id, characterId);
  return getMemory(characterId, id);
}
export const deleteMemory = (characterId, id) => db.prepare('DELETE FROM memories WHERE id=? AND character_id=?').run(id, characterId).changes > 0;
export const deleteAllMemories = (characterId) => db.prepare('DELETE FROM memories WHERE character_id=?').run(characterId).changes;
export const setPinned = (characterId, id, pinned) => db.prepare('UPDATE memories SET pinned=? WHERE id=? AND character_id=?').run(pinned ? 1 : 0, id, characterId).changes > 0;
