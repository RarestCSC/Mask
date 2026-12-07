// 角色卡导入（批量 PNG/JSON）/ 导出（PNG/JSON）
import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getCharacter, saveCharacter } from '../db/repositories/characters.js';
import { createLore } from '../db/repositories/lorebook.js';
import { AVATARS_DIR } from '../config.js';
import { importCardFromPng, importCardObject, exportCardObject } from '../card.js';
import { parseCardText, isImageFile } from '../cardText.js';
import { cardToMarkdown, cardToPlainText } from '../cardExport.js';
import { writePngMetadata, makeBlankPng } from '../png.js';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 16 * 1024 * 1024 } });

const DEFAULT_PNG = makeBlankPng();

// 兼容非 ASCII 文件名的 Content-Disposition
function disposition(name, ext) {
  const ascii = 'card' + ext;
  const utf = encodeURIComponent(safeName(name) + ext);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf}`;
}

function saveAvatar(buffer) {
  const name = crypto.randomUUID() + '.png';
  fs.writeFileSync(path.join(AVATARS_DIR, name), buffer);
  return name;
}

function createCharacter(card) {
  const id = crypto.randomUUID();
  const avatar = card._avatarBuffer ? saveAvatar(card._avatarBuffer) : (card.avatar || null);
  // 根据标签/描述自动判断 NSFW（含 nsfw / 18+ / r18 / 成人 / 色情 / 淫 等关键词）
  const nsfwHay = `${(card.tags || []).join(',')} ${card.description || ''} ${card.personality || ''}`;
  const nsfw = /nsfw|18\+|r18|成人|色情|淫/i.test(nsfwHay) ? 1 : 0;
  saveCharacter({
    name: card.name, display_name: card.display_name || card.name, avatar,
    description: card.description || '', personality: card.personality || '', scenario: card.scenario || '',
    first_mes: card.first_mes || '', mes_example: card.mes_example || '', creator: card.creator || '',
    tags: JSON.stringify(card.tags || []), spec: card.spec === 'v1' ? 'v1' : 'v2', talkativeness: card.talkativeness ?? 0.5,
    nsfw, minor: 0, voice: null, background: null, chat_mode: card.chat_mode || 'bubble', rich_ui: card.rich_ui ? 1 : 0, reply_language: card.reply_language || 'auto',
    system_prompt: card.system_prompt || '', post_history_instructions: card.post_history_instructions || '',
    alternate_greetings: JSON.stringify(card.alternate_greetings || []),
    creator_notes: card.creator_notes || '',
    // 成人向设定单独存一列，使其可编辑并能注入提示词
    adult: card.adult ? JSON.stringify(card.adult.json) : null,
    // 原始卡片整体留存，保证未知字段往返无损，也是后续 AI 增量修改的基线
    raw_card: card.rawData ? JSON.stringify(card.rawData) : null,
  }, id);
  // character_book 落到现有世界书表，复用关键词触发与 depth 注入逻辑
  for (const entry of card.character_book || []) {
    createLore(id, entry);
  }
  return id;
}

// 批量导入
router.post('/import', upload.array('files'), (req, res) => {
  const files = req.files || [];
  const created = [];
  const errors = [];
  const needAI = [];   // 无法自动识别，但内容可交给 AI 整理
  for (const f of files) {
    try {
      if (isImageFile(f.originalname, f.mimetype)) {
        const card = importCardFromPng(f.buffer);
        if (!card) { errors.push({ file: f.originalname, error: '图片中未找到角色卡元数据（PNG 需内嵌 chara / ccv2 字段）' }); continue; }
        created.push({ id: createCharacter(card), name: card.name });
        continue;
      }
      const parsed = parseCardText(f.buffer.toString('utf8'), f.originalname);
      if (parsed.batch) {
        for (const card of parsed.batch) created.push({ id: createCharacter(card), name: card.name });
      } else if (parsed.card) {
        created.push({ id: createCharacter(parsed.card), name: parsed.card.name });
      } else if (parsed.needsAI) {
        // 不直接报错：交给 AI 整理（前端可一键触发）
        needAI.push({ file: f.originalname, reason: parsed.reason, text: parsed.text, size: parsed.text.length });
      }
    } catch (e) {
      errors.push({ file: f.originalname, error: e.message });
    }
  }
  res.json({ created, errors, needAI });
});

function safeName(n) { return (n || 'character').replace(/[^\w一-龥-]+/g, '_').slice(0, 40); }

// 导出 JSON
router.get('/:id/export/json', (req, res) => {
  const r = getCharacter(req.params.id);
  if (!r) return res.status(404).json({ error: '角色不存在' });
  const card = exportCardObject({ ...r, tags: JSON.parse(r.tags || '[]'), alternate_greetings: JSON.parse(r.alternate_greetings || '[]') });
  res.setHeader('Content-Disposition', disposition(r.name, '.json'));
  res.setHeader('Content-Type', 'application/json');
  res.send(JSON.stringify(card, null, 2));
});

// 导出 PNG（头像内嵌元数据）
router.get('/:id/export/png', (req, res) => {
  const r = getCharacter(req.params.id);
  if (!r) return res.status(404).json({ error: '角色不存在' });
  const card = exportCardObject({ ...r, tags: JSON.parse(r.tags || '[]'), alternate_greetings: JSON.parse(r.alternate_greetings || '[]') });
  let base = DEFAULT_PNG;
  if (r.avatar) { try { base = fs.readFileSync(path.join(AVATARS_DIR, r.avatar)); } catch {} }
  // writePngMetadata 内部会先剔除同名旧块，避免重复导出堆叠多个 chara 块
  const out = writePngMetadata(base, 'chara', Buffer.from(JSON.stringify(card)).toString('base64'));
  res.setHeader('Content-Disposition', disposition(r.name, '.png'));
  res.setHeader('Content-Type', 'image/png');
  res.send(out);
});

// 导出 Markdown
router.get('/:id/export/md', (req, res) => {
  const r = getCharacter(req.params.id);
  if (!r) return res.status(404).json({ error: '角色不存在' });
  res.setHeader('Content-Disposition', disposition(r.name, '.md'));
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.send(cardToMarkdown(r));
});

// 导出纯文本
router.get('/:id/export/txt', (req, res) => {
  const r = getCharacter(req.params.id);
  if (!r) return res.status(404).json({ error: '角色不存在' });
  res.setHeader('Content-Disposition', disposition(r.name, '.txt'));
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.send(cardToPlainText(r));
});

// 原始角色卡 JSON（未经 Mask 转换，用于查看/编辑原卡）
router.get('/:id/export/raw', (req, res) => {
  const r = getCharacter(req.params.id);
  if (!r) return res.status(404).json({ error: '角色不存在' });
  if (!r.raw_card) return res.status(404).json({ error: '该角色没有原始卡片数据（可能是手动创建或旧版本导入）' });
  res.setHeader('Content-Disposition', disposition(r.name, '.raw.json'));
  res.setHeader('Content-Type', 'application/json');
  res.send(JSON.stringify(JSON.parse(r.raw_card), null, 2));
});

export default router;
