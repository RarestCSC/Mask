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
  let adult = null;
  try { adult = r.adult ? JSON.parse(r.adult) : null; } catch { adult = null; }
  return { ...r, tags: JSON.parse(r.tags || '[]'), nsfw: !!r.nsfw, minor: !!r.minor, rich_ui: !!r.rich_ui,
    alternate_greetings: JSON.parse(r.alternate_greetings || '[]'),
    expression_images: expressions, voice, adult };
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

const boolOf = (v) => v === '1' || v === 'true' || v === true || v === 1;

// 字段合并：只有请求里「明确提供」的字段才覆盖，未提供的沿用数据库原值。
// 以前是全字段覆盖 + 缺省回 0，任何不带 minor/nsfw/adult 的局部更新都会
// 静默把这些标记清掉（= 把受保护角色解锁、把成人设定抹掉）。
function upsert(body, id, files = {}) {
  const existing = id ? getCharacter(id) : null;
  const has = (key) => Object.hasOwn(body, key);
  const pick = (key, fallback) => (has(key) ? body[key] : (existing ? existing[key] : fallback));

  let tags;
  if (has('tags')) {
    tags = Array.isArray(body.tags) ? JSON.stringify(body.tags)
      : JSON.stringify(String(body.tags).split(',').map((s) => s.trim()).filter(Boolean));
  } else {
    tags = existing?.tags || '[]';
  }

  const avatar = files.avatar?.[0] ? saveAvatar(files.avatar[0].buffer) : pick('avatar', null);
  const background = files.background?.[0] ? saveBackground(files.background[0]) : pick('background', null);

  const base = {
    name: pick('name', '') || '未命名角色',
    display_name: has('display_name') ? (body.display_name || body.name || '') : (existing?.display_name || body.name || ''),
    avatar: avatar ?? null,
    description: pick('description', '') || '',
    personality: pick('personality', '') || '',
    scenario: pick('scenario', '') || '',
    first_mes: pick('first_mes', '') || '',
    mes_example: pick('mes_example', '') || '',
    creator: pick('creator', '') || '',
    tags,
    spec: pick('spec', 'v2') || 'v2',
    talkativeness: parseFloat(pick('talkativeness', 0.5) || 0.5),
    nsfw: has('nsfw') ? (boolOf(body.nsfw) ? 1 : 0) : (existing?.nsfw ?? 0),
    minor: has('minor') ? (boolOf(body.minor) ? 1 : 0) : (existing?.minor ?? 0),
    voice: has('voice') ? (body.voice ? (typeof body.voice === 'string' ? body.voice : JSON.stringify(body.voice)) : null) : (existing?.voice ?? null),
    background,
    chat_mode: ['bubble', 'story', 'novel', 'immersive'].includes(pick('chat_mode', 'bubble')) ? pick('chat_mode', 'bubble') : 'bubble',
    rich_ui: has('rich_ui') ? (boolOf(body.rich_ui) ? 1 : 0) : (existing?.rich_ui ?? 0),
    reply_language: ['auto', 'zh', 'en'].includes(pick('reply_language', 'auto')) ? pick('reply_language', 'auto') : 'auto',
    system_prompt: pick('system_prompt', '') || '',
    post_history_instructions: pick('post_history_instructions', '') || '',
    alternate_greetings: has('alternate_greetings')
      ? (typeof body.alternate_greetings === 'string' ? body.alternate_greetings : JSON.stringify(body.alternate_greetings || []))
      : (existing?.alternate_greetings || '[]'),
    expression_images: has('expression_images')
      ? (typeof body.expression_images === 'string' ? body.expression_images : JSON.stringify(body.expression_images || {}))
      : (existing?.expression_images || '{}'),
    creator_notes: pick('creator_notes', '') || '',
    // Raw JSON 编辑器回传的完整原始卡片，未知字段靠它保住
    raw_card: has('raw_data') || has('raw_card') ? (body.raw_data || body.raw_card || null) : (existing?.raw_card ?? null),
    // 成人向设定：可视化表单里没有这个字段，以前每次保存都会被清空
    adult: has('adult') ? (body.adult || null) : (existing?.adult ?? null),
    // 角色级采样参数（温度/最大输出/惩罚项/停止词）
    params: has('params')
      ? (body.params ? (typeof body.params === 'string' ? body.params : JSON.stringify(body.params)) : null)
      : (existing?.params ?? null),
  };
  // raw_data 若为空字符串表示「清空」，与「未提供」区分开
  if (body.raw_data === '') base.raw_card = null;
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
  // background === '' 表示「清除背景」；未提供则保留（upsert 已按 patch 语义处理）
  const clearingBackground = !req.files?.background && body.background === '';
  const updated = upsert(body, req.params.id, req.files);
  if (req.files?.background && r.background) { try { fs.unlinkSync(path.join(BACKGROUNDS_DIR, r.background)); } catch {} }
  if (clearingBackground && r.background) { try { fs.unlinkSync(path.join(BACKGROUNDS_DIR, r.background)); } catch {} }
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

// 删除某张表情立绘
router.delete('/:id/expressions/:name', (req, res) => {
  const character = getCharacter(req.params.id);
  if (!character) return res.status(404).json({ error: '角色不存在' });
  const name = String(req.params.name || '').toLowerCase();
  const images = JSON.parse(character.expression_images || '{}');
  if (!images[name]) return res.status(404).json({ error: '表情不存在' });
  try { fs.unlinkSync(path.join(EXPRESSIONS_DIR, images[name])); } catch {}
  delete images[name];
  saveCharacter({ ...character, expression_images: JSON.stringify(images), tags: character.tags || '[]' }, req.params.id);
  res.json({ ok: true });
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
