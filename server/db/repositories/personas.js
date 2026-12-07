// 用户人设：多套身份，按会话生效，默认那套用于所有没指定的会话。
import crypto from 'node:crypto';
import db from '../../db.js';

const COLS = 'id,name,description,pronouns,avatar,is_default,created_at';

export const listPersonas = () => db.prepare(`SELECT ${COLS} FROM personas ORDER BY is_default DESC, created_at ASC`).all();
export const getPersona = (id) => (id ? db.prepare(`SELECT ${COLS} FROM personas WHERE id=?`).get(id) : null);
export const defaultPersona = () => db.prepare(`SELECT ${COLS} FROM personas WHERE is_default=1 ORDER BY created_at ASC LIMIT 1`).get() || null;

export function savePersona(values, id = null) {
  const pid = id || values.id || crypto.randomUUID();
  const cur = getPersona(pid);
  const name = String(values.name ?? cur?.name ?? '我').trim().slice(0, 40) || '我';
  const description = String(values.description ?? cur?.description ?? '').slice(0, 4000);
  const pronouns = String(values.pronouns ?? cur?.pronouns ?? '').trim().slice(0, 40);
  const avatar = values.avatar === undefined ? (cur?.avatar ?? null) : (values.avatar || null);
  const isDefault = values.is_default === undefined ? (cur?.is_default ?? 0) : (values.is_default ? 1 : 0);

  db.prepare(`INSERT INTO personas(id,name,description,pronouns,avatar,is_default,created_at)
    VALUES(?,?,?,?,?,?,?)`)
    .run(pid, name, description, pronouns, avatar, isDefault, cur?.created_at || Date.now());
  if (isDefault) db.prepare('UPDATE personas SET is_default=0 WHERE id<>?').run(pid);
  // 第一套人设自动成为默认
  if (!defaultPersona()) db.prepare('UPDATE personas SET is_default=1 WHERE id=?').run(pid);
  return getPersona(pid);
}

export function deletePersona(id) {
  const row = getPersona(id);
  if (!row) return false;
  db.prepare('DELETE FROM personas WHERE id=?').run(id);
  if (row.is_default) {
    const next = db.prepare(`SELECT id FROM personas ORDER BY created_at ASC LIMIT 1`).get();
    if (next) db.prepare('UPDATE personas SET is_default=1 WHERE id=?').run(next.id);
  }
  return true;
}

export function personaOfConversation(conversationId) {
  if (!conversationId) return defaultPersona();
  const row = db.prepare('SELECT persona_id FROM conversations WHERE id=?').get(conversationId);
  return getPersona(row?.persona_id) || defaultPersona();
}

// 卡片宏 {{user}} 该展开成什么：人设名 > 资料昵称 > 空
export function currentUserName(conversationId) {
  const persona = personaOfConversation(conversationId);
  if (persona?.name) return persona.name;
  try {
    const row = db.prepare("SELECT value FROM settings WHERE key='user_profile'").get();
    const profile = row?.value ? JSON.parse(row.value) : null;
    return profile?.nickname || '';
  } catch { return ''; }
}
