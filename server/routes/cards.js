// 角色卡导入（批量 PNG/JSON）/ 导出（PNG/JSON）
import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getCharacter, saveCharacter } from '../db/repositories/characters.js';
import { AVATARS_DIR } from '../config.js';
import { importCardFromPng, importCardObject, exportCardObject } from '../card.js';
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
    tags: JSON.stringify(card.tags || []), spec: card.spec || 'v2', talkativeness: card.talkativeness ?? 0.5,
    nsfw, minor: 0, voice: null, background: null, chat_mode: card.chat_mode || 'bubble', rich_ui: card.rich_ui ? 1 : 0, reply_language: card.reply_language || 'auto',
    system_prompt: card.system_prompt || '', post_history_instructions: card.post_history_instructions || '',
    alternate_greetings: JSON.stringify(card.alternate_greetings || []),
  }, id);
  return id;
}

// 批量导入
router.post('/import', upload.array('files'), (req, res) => {
  const files = req.files || [];
  const created = [];
  const errors = [];
  for (const f of files) {
    try {
      if (f.mimetype?.startsWith('image') || f.originalname.toLowerCase().endsWith('.png')) {
        const card = importCardFromPng(f.buffer);
        if (!card) { errors.push({ file: f.originalname, error: '未找到角色卡元数据' }); continue; }
        created.push({ id: createCharacter(card), name: card.name });
      } else {
        const json = JSON.parse(f.buffer.toString('utf8'));
        // 支持单个角色对象或顶层数组批量导入
        const list = Array.isArray(json) ? json : [json];
        for (const item of list) {
          const card = importCardObject(item);
          created.push({ id: createCharacter(card), name: card.name });
        }
      }
    } catch (e) {
      errors.push({ file: f.originalname, error: e.message });
    }
  }
  res.json({ created, errors });
});

function safeName(n) { return (n || 'character').replace(/[^\w一-龥-]+/g, '_').slice(0, 40); }

// 导出 JSON
router.get('/:id/export/json', (req, res) => {
  const r = getCharacter(req.params.id);
  if (!r) return res.status(404).json({ error: '角色不存在' });
  const card = exportCardObject({ ...r, tags: JSON.parse(r.tags || '[]') });
  res.setHeader('Content-Disposition', disposition(r.name, '.json'));
  res.setHeader('Content-Type', 'application/json');
  res.send(JSON.stringify(card, null, 2));
});

// 导出 PNG（头像内嵌元数据）
router.get('/:id/export/png', (req, res) => {
  const r = getCharacter(req.params.id);
  if (!r) return res.status(404).json({ error: '角色不存在' });
  const card = exportCardObject({ ...r, tags: JSON.parse(r.tags || '[]') });
  let base = DEFAULT_PNG;
  if (r.avatar) { try { base = fs.readFileSync(path.join(AVATARS_DIR, r.avatar)); } catch {} }
  const out = writePngMetadata(base, 'chara', Buffer.from(JSON.stringify(card)).toString('base64'));
  res.setHeader('Content-Disposition', disposition(r.name, '.png'));
  res.setHeader('Content-Type', 'image/png');
  res.send(out);
});

export default router;
