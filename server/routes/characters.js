// 角色 CRUD + 头像上传
import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AVATARS_DIR, BACKGROUNDS_DIR, EXPRESSIONS_DIR } from '../config.js';
import { getCharacter, listCharacters, saveCharacter, deleteCharacter } from '../db/repositories/characters.js';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });
const uploadImages = upload.fields([{ name: 'avatar', maxCount: 1 }, { name: 'background', maxCount: 1 }]);

function saveAvatar(buffer) {
  const name = crypto.randomUUID() + '.png';
  fs.writeFileSync(path.join(AVATARS_DIR, name), buffer);
  return name;
}

function saveBackground(file) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype)) throw new Error('背景仅支持 PNG、JPEG 或 WebP');
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[file.mimetype];
  const name = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(BACKGROUNDS_DIR, name), file.buffer);
  return name;
}

function rowToChar(r) {
  if (!r) return null;
  let voice = null;
  if (r.voice) { try { voice = JSON.parse(r.voice); } catch { voice = null; } }
  let expressions = {};
  try { expressions = JSON.parse(r.expression_images || '{}'); } catch {}
  return { ...r, tags: JSON.parse(r.tags || '[]'), nsfw: !!r.nsfw, minor: !!r.minor, rich_ui: !!r.rich_ui,
    alternate_greetings: JSON.parse(r.alternate_greetings || '[]'),
    expression_images: expressions, voice };
}

// 列表 + 搜索（附带该角色最新消息用于消息列表预览）
router.get('/', (req, res) => {
  const { q = '', tag = '' } = req.query;
  res.json(listCharacters({ q, tag }).map(rowToChar));
});

router.get('/:id', (req, res) => {
  const r = getCharacter(req.params.id);
  if (!r) return res.status(404).json({ error: '角色不存在' });
  res.json(rowToChar(r));
});

function upsert(body, id, files = {}) {
  const tags = Array.isArray(body.tags) ? JSON.stringify(body.tags) : (typeof body.tags === 'string' ? JSON.stringify(body.tags.split(',').map((s) => s.trim()).filter(Boolean)) : '[]');
  const avatar = files.avatar?.[0] ? saveAvatar(files.avatar[0].buffer) : (body.avatar || null);
  const background = files.background?.[0] ? saveBackground(files.background[0]) : (body.background || null);
  const base = {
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
    background,
    chat_mode: ['bubble', 'story', 'novel', 'immersive'].includes(body.chat_mode) ? body.chat_mode : 'bubble',
    rich_ui: body.rich_ui === 'true' || body.rich_ui === true || body.rich_ui === '1' ? 1 : 0,
    reply_language: ['auto', 'zh', 'en'].includes(body.reply_language) ? body.reply_language : 'auto',
    system_prompt: body.system_prompt || '',
    post_history_instructions: body.post_history_instructions || '',
    alternate_greetings: typeof body.alternate_greetings === 'string' ? body.alternate_greetings : JSON.stringify(body.alternate_greetings || []),
    expression_images: typeof body.expression_images === 'string' ? body.expression_images : JSON.stringify(body.expression_images || {}),
    creator_notes: body.creator_notes || '',
    // Raw JSON 编辑器回传的完整原始卡片，未知字段靠它保住
    raw_card: body.raw_data || body.raw_card || null,
    adult: body.adult || null,
  };
  // raw_data 若为空字符串表示「清空」，与「未提供」区分开
  if (body.raw_data === '' ) base.raw_card = null;
  return saveCharacter(base, id);
}

router.post('/', uploadImages, (req, res) => {
  const body = req.body || {};
  const r = upsert(body, null, req.files);
  res.status(201).json(rowToChar(r));
});

router.put('/:id', uploadImages, (req, res) => {
  const r = getCharacter(req.params.id);
  if (!r) return res.status(404).json({ error: '角色不存在' });
  const body = req.body || {};
  if (!req.files?.avatar) body.avatar = r.avatar;
  if (!req.files?.background && body.background === undefined) body.background = r.background;
  const updated = upsert(body, req.params.id, req.files);
  if (req.files?.background && r.background) { try { fs.unlinkSync(path.join(BACKGROUNDS_DIR, r.background)); } catch {} }
  if (!req.files?.background && body.background === '' && r.background) { try { fs.unlinkSync(path.join(BACKGROUNDS_DIR, r.background)); } catch {} }
  if (req.files?.avatar && r.avatar) { try { fs.unlinkSync(path.join(AVATARS_DIR, r.avatar)); } catch {} }
  res.json(rowToChar(updated));
});

const expressionUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });
router.post('/:id/expressions', expressionUpload.single('image'), (req, res) => {
  const character = getCharacter(req.params.id);
  if (!character) return res.status(404).json({ error: '角色不存在' });
  if (!req.file) return res.status(400).json({ error: '缺少表情图片' });
  const expression = String(req.body.expression || '').trim().toLowerCase();
  if (!/^[a-z0-9_-]{1,32}$/.test(expression)) return res.status(400).json({ error: '表情名称只能使用字母、数字、下划线或短横线' });
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(req.file.mimetype)) return res.status(400).json({ error: '表情仅支持 PNG、JPEG、WebP 或 GIF' });
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }[req.file.mimetype];
  const file = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(EXPRESSIONS_DIR, file), req.file.buffer);
  const images = JSON.parse(character.expression_images || '{}');
  if (images[expression]) { try { fs.unlinkSync(path.join(EXPRESSIONS_DIR, images[expression])); } catch {} }
  images[expression] = file;
  saveCharacter({ ...character, expression_images: JSON.stringify(images), tags: character.tags || '[]' }, req.params.id);
  res.status(201).json({ expression, file });
});

// 删除角色（级联删除其对话/记忆/世界书）
router.delete('/:id', (req, res) => {
  const r = getCharacter(req.params.id);
  if (!r) return res.status(404).json({ error: '角色不存在' });
  deleteCharacter(req.params.id);
  if (r.avatar) { try { fs.unlinkSync(path.join(AVATARS_DIR, r.avatar)); } catch {} }
  if (r.background) { try { fs.unlinkSync(path.join(BACKGROUNDS_DIR, r.background)); } catch {} }
  try {
    for (const file of Object.values(JSON.parse(r.expression_images || '{}'))) fs.unlinkSync(path.join(EXPRESSIONS_DIR, file));
  } catch {}
  res.json({ ok: true });
});

export default router;
