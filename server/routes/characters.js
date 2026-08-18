// 角色 CRUD + 头像上传
import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import db from '../db.js';
import { AVATARS_DIR } from '../config.js';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });

function saveAvatar(buffer) {
  const name = crypto.randomUUID() + '.png';
  fs.writeFileSync(path.join(AVATARS_DIR, name), buffer);
  return name;
}

function rowToChar(r) {
  if (!r) return null;
  let voice = null;
  if (r.voice) { try { voice = JSON.parse(r.voice); } catch { voice = null; } }
  return { ...r, tags: JSON.parse(r.tags || '[]'), nsfw: !!r.nsfw, minor: !!r.minor, voice };
}

// 列表 + 搜索（附带该角色最新消息用于消息列表预览）
router.get('/', (req, res) => {
  const { q = '', tag = '' } = req.query;
  let sql = `SELECT c.*,
      (SELECT content FROM messages WHERE character_id = c.id ORDER BY created_at DESC LIMIT 1) AS last_message,
      (SELECT created_at FROM messages WHERE character_id = c.id ORDER BY created_at DESC LIMIT 1) AS last_message_at
    FROM characters c
    WHERE 1=1`;
  const params = [];
  if (q) { sql += ' AND (c.name LIKE ? OR c.description LIKE ? OR c.personality LIKE ?)'; const like = `%${q}%`; params.push(like, like, like); }
  if (tag) { sql += ' AND c.tags LIKE ?'; params.push(`%"${tag}"%`); }
  sql += ' ORDER BY COALESCE(last_message_at, c.updated_at) DESC';
  res.json(db.prepare(sql).all(...params).map(rowToChar));
});

router.get('/:id', (req, res) => {
  const r = db.prepare('SELECT * FROM characters WHERE id=?').get(req.params.id);
  if (!r) return res.status(404).json({ error: '角色不存在' });
  res.json(rowToChar(r));
});

function upsert(body, id, avatarFile) {
  const now = Date.now();
  const tags = Array.isArray(body.tags) ? JSON.stringify(body.tags) : (typeof body.tags === 'string' ? JSON.stringify(body.tags.split(',').map((s) => s.trim()).filter(Boolean)) : '[]');
  const avatar = avatarFile ? saveAvatar(avatarFile.buffer) : (body.avatar || null);
  const base = {
    id: id || crypto.randomUUID(),
    name: body.name || '未命名角色',
    display_name: body.display_name || body.name || '',
    avatar: avatar ?? null,
    description: body.description || '',
    personality: body.personality || '',
    scenario: body.scenario || '',
    first_mes: body.first_mes || '',
    mes_example: body.mes_example || '',
    creator: body.creator || '',
    tags,
    spec: body.spec || 'v2',
    talkativeness: parseFloat(body.talkativeness || 0.5),
    nsfw: body.nsfw === '1' || body.nsfw === 'true' || body.nsfw === true || body.nsfw === 1 ? 1 : 0,
    minor: body.minor === '1' || body.minor === 'true' || body.minor === true || body.minor === 1 ? 1 : 0,
    voice: body.voice ? (typeof body.voice === 'string' ? body.voice : JSON.stringify(body.voice)) : null,
    updated_at: now,
  };
  if (id) {
    db.prepare(`UPDATE characters SET name=@name,display_name=@display_name,avatar=@avatar,description=@description,personality=@personality,scenario=@scenario,first_mes=@first_mes,mes_example=@mes_example,creator=@creator,tags=@tags,spec=@spec,talkativeness=@talkativeness,nsfw=@nsfw,minor=@minor,voice=@voice,updated_at=@updated_at WHERE id=@id`)
      .run(base);
  } else {
    db.prepare(`INSERT INTO characters(id,name,display_name,avatar,description,personality,scenario,first_mes,mes_example,creator,tags,spec,talkativeness,nsfw,minor,voice,created_at,updated_at) VALUES(@id,@name,@display_name,@avatar,@description,@personality,@scenario,@first_mes,@mes_example,@creator,@tags,@spec,@talkativeness,@nsfw,@minor,@voice,@created_at,@updated_at)`)
      .run({ ...base, created_at: now });
  }
  return db.prepare('SELECT * FROM characters WHERE id=?').get(base.id);
}

router.post('/', upload.single('avatar'), (req, res) => {
  const body = req.body || {};
  const r = upsert(body, null, req.file);
  res.status(201).json(rowToChar(r));
});

router.put('/:id', upload.single('avatar'), (req, res) => {
  const r = db.prepare('SELECT id FROM characters WHERE id=?').get(req.params.id);
  if (!r) return res.status(404).json({ error: '角色不存在' });
  const body = req.body || {};
  if (!req.file) body.avatar = db.prepare('SELECT avatar FROM characters WHERE id=?').get(req.params.id).avatar;
  const updated = upsert(body, req.params.id, req.file);
  res.json(rowToChar(updated));
});

// 删除角色（级联删除其对话/记忆/世界书）
router.delete('/:id', (req, res) => {
  const r = db.prepare('SELECT avatar FROM characters WHERE id=?').get(req.params.id);
  if (!r) return res.status(404).json({ error: '角色不存在' });
  db.prepare('DELETE FROM characters WHERE id=?').run(req.params.id);
  if (r.avatar) { try { fs.unlinkSync(path.join(AVATARS_DIR, r.avatar)); } catch {} }
  res.json({ ok: true });
});

export default router;
