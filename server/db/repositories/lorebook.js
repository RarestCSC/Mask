import db from '../../db.js';

const COLS = 'id,character_id,keys,content,enabled,case_sensitive,order_idx,depth,constant,position,role,secondary_keys,scan_depth,probability,created_at';

export const listLore = (characterId) => db.prepare(`SELECT ${COLS} FROM lorebook WHERE character_id=? ORDER BY constant DESC,order_idx ASC,id ASC`).all(characterId);
export const activeLore = (characterId) => db.prepare(`SELECT ${COLS} FROM lorebook WHERE character_id=? AND enabled=1 ORDER BY constant DESC,order_idx ASC,id ASC`).all(characterId);
export const getLore = (characterId, id) => db.prepare(`SELECT ${COLS} FROM lorebook WHERE character_id=? AND id=?`).get(characterId, id);

const jsonArray = (v) => {
  if (Array.isArray(v)) return JSON.stringify(v);
  if (typeof v === 'string') { try { return JSON.stringify(JSON.parse(v) || []); } catch { return '[]'; } }
  return '[]';
};

export function createLore(characterId, {
  keys = [], content = '', enabled = 1, case_sensitive = 0, order_idx = 0, depth = 3,
  constant = 0, position = 'before_char', role = 'system', secondary_keys = [], scan_depth = 4, probability = 100,
}) {
  const id = db.prepare(`INSERT INTO lorebook(character_id,keys,content,enabled,case_sensitive,order_idx,depth,constant,position,role,secondary_keys,scan_depth,probability,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(characterId, jsonArray(keys), content, enabled ? 1 : 0, case_sensitive ? 1 : 0, order_idx, depth,
      constant ? 1 : 0, position || 'before_char', role || 'system', jsonArray(secondary_keys), scan_depth, probability, Date.now()).lastInsertRowid;
  return getLore(characterId, id);
}

export function updateLore(characterId, id, patch) {
  const current = getLore(characterId, id);
  if (!current) return null;
  const next = { ...current, ...patch };
  db.prepare(`UPDATE lorebook SET keys=?,content=?,enabled=?,case_sensitive=?,order_idx=?,depth=?,constant=?,position=?,role=?,secondary_keys=?,scan_depth=?,probability=? WHERE id=? AND character_id=?`)
    .run(jsonArray(next.keys), next.content, next.enabled ? 1 : 0, next.case_sensitive ? 1 : 0, next.order_idx, next.depth,
      next.constant ? 1 : 0, next.position || 'before_char', next.role || 'system', jsonArray(next.secondary_keys),
      next.scan_depth ?? 4, next.probability ?? 100, id, characterId);
  return getLore(characterId, id);
}

export const deleteLore = (characterId, id) => db.prepare('DELETE FROM lorebook WHERE id=? AND character_id=?').run(id, characterId).changes > 0;

// 批量导入（SillyTavern 世界书 JSON / character_book）
export function importLoreEntries(characterId, entries = []) {
  let n = 0;
  for (const [i, e] of entries.entries()) {
    if (!e || !e.content) continue;
    createLore(characterId, {
      keys: e.keys || (e.key ? [e.key] : []),
      content: e.content,
      enabled: e.enabled === false ? 0 : 1,
      case_sensitive: e.case_sensitive ? 1 : 0,
      order_idx: Number.isFinite(e.insertion_order) ? e.insertion_order : (Number.isFinite(e.order) ? e.order : i),
      depth: Number.isFinite(e.depth) ? e.depth : 3,
      constant: e.constant ? 1 : 0,
      position: e.position || 'before_char',
      role: e.role || 'system',
      secondary_keys: e.secondary_keys || (Array.isArray(e.keysecondary) ? e.keysecondary : []),
      scan_depth: Number.isFinite(e.scan_depth) ? e.scan_depth : 4,
      probability: Number.isFinite(e.probability) ? e.probability : 100,
    });
    n += 1;
  }
  return n;
}
