import db from '../../db.js';

export const listLore = (characterId) => db.prepare('SELECT * FROM lorebook WHERE character_id=? ORDER BY order_idx ASC,id ASC').all(characterId);
export const activeLore = (characterId) => db.prepare('SELECT * FROM lorebook WHERE character_id=? AND enabled=1').all(characterId);
export const getLore = (characterId, id) => db.prepare('SELECT * FROM lorebook WHERE character_id=? AND id=?').get(characterId, id);
export function createLore(characterId, { keys = [], content = '', enabled = 1, case_sensitive = 0, order_idx = 0, depth = 3 }) {
  const id = db.prepare('INSERT INTO lorebook(character_id,keys,content,enabled,case_sensitive,order_idx,depth,created_at) VALUES(?,?,?,?,?,?,?,?)')
    .run(characterId, JSON.stringify(keys), content, enabled ? 1 : 0, case_sensitive ? 1 : 0, order_idx, depth, Date.now()).lastInsertRowid;
  return getLore(characterId, id);
}
export function updateLore(characterId, id, patch) {
  const current = getLore(characterId, id);
  if (!current) return null;
  const next = { ...current, ...patch };
  db.prepare('UPDATE lorebook SET keys=?,content=?,enabled=?,case_sensitive=?,order_idx=?,depth=? WHERE id=? AND character_id=?')
    .run(JSON.stringify(next.keys instanceof Array ? next.keys : JSON.parse(next.keys || '[]')), next.content,
      next.enabled ? 1 : 0, next.case_sensitive ? 1 : 0, next.order_idx, next.depth, id, characterId);
  return getLore(characterId, id);
}
export const deleteLore = (characterId, id) => db.prepare('DELETE FROM lorebook WHERE id=? AND character_id=?').run(id, characterId).changes > 0;
