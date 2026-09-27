import db from '../../db.js';

export function insertMemory(characterId, { type, content, importance = 0.5, keywords = [], embedding, pinned = 0, source = 'manual' }) {
  return db.prepare(`INSERT INTO memories(character_id,type,content,importance,keywords,embedding,pinned,source,created_at)
    VALUES(?,?,?,?,?,?,?,?,?)`).run(characterId, type, content, importance, JSON.stringify(keywords), embedding, pinned ? 1 : 0, source, Date.now()).lastInsertRowid;
}
export function listMemories(characterId) {
  return db.prepare('SELECT id,type,content,importance,keywords,pinned,source,created_at FROM memories WHERE character_id=? ORDER BY pinned DESC,importance DESC,created_at DESC').all(characterId)
    .map((row) => ({ ...row, keywords: JSON.parse(row.keywords || '[]') }));
}
export const vectorMemories = (characterId) => db.prepare('SELECT id,content,embedding FROM memories WHERE character_id=? AND pinned=0').all(characterId);
export const pinnedMemories = (characterId) => db.prepare('SELECT id,content FROM memories WHERE character_id=? AND pinned=1').all(characterId);
export function searchMemories(characterId, query) {
  return db.prepare(`SELECT m.id,m.content FROM memories_fts JOIN memories AS m ON m.id=memories_fts.rowid
    WHERE memories_fts MATCH ? AND m.character_id=? AND m.pinned=0 ORDER BY rank LIMIT 20`).all(query, characterId);
}
export const deleteMemory = (characterId, id) => db.prepare('DELETE FROM memories WHERE id=? AND character_id=?').run(id, characterId).changes > 0;
export const deleteAllMemories = (characterId) => db.prepare('DELETE FROM memories WHERE character_id=?').run(characterId).changes;
export const setPinned = (characterId, id, pinned) => db.prepare('UPDATE memories SET pinned=? WHERE id=? AND character_id=?').run(pinned ? 1 : 0, id, characterId).changes > 0;
