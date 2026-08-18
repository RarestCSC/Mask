// 图片：聊天图片上传（识图）+ 生图（普通/NSFW）+ 画廊
import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import db from '../db.js';
import { IMAGES_DIR } from '../config.js';
import { describeImage, generateImage } from '../media.js';
import { getChar } from './chat.js';
import { complete, getModelConfig } from '../llm.js';

const router = express.Router();

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, IMAGES_DIR),
  filename: (req, file, cb) => {
    const ext = (path.extname(file.originalname) || '.png').toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('仅支持图片文件'));
  },
});

const DEFAULT_NEG = 'lowres, bad anatomy, bad hands, extra fingers, blurry, watermark, text, logo, deformed';

// 上传图片（用户发图）
router.post('/upload', upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: '缺少图片文件' });
  res.json({ file: req.file.filename, mime: req.file.mimetype, url: `/api/image/${req.file.filename}` });
});

// 识图（独立调用，供调试/预览；聊天主链路由 chat.js 内部调用 describeImage）
router.post('/describe', upload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: '缺少图片文件' });
  try {
    const buf = fs.readFileSync(req.file.path);
    const caption = await describeImage(buf, req.file.mimetype);
    res.json({ caption });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 生图（角色生图，含 NSFW 门槛）
router.post('/generate', async (req, res) => {
  const { character_id, conversation_id, prompt: userPrompt, nsfw } = req.body;
  const char = getChar(character_id);
  if (!char) return res.status(404).json({ error: '角色不存在' });
  // 未成年硬性禁止
  if (char.minor) return res.status(403).json({ error: '未成年角色禁止生图' });
  const cfg = getModelConfig();
  const wantNsfw = !!(nsfw && char.nsfw && cfg.allowNsfwGen && cfg.nsfwImgApiKey);
  try {
    const recent = conversation_id
      ? db.prepare("SELECT role,content FROM messages WHERE conversation_id=? ORDER BY created_at DESC LIMIT 6").all(conversation_id).reverse()
        .map((m) => `${m.role === 'user' ? '用户' : '角色'}: ${m.content}`).join('\n')
      : '';
    const imgPrompt = await complete({
      messages: [
        { role: 'system', content: '你是生图提示词专家。根据角色人设与最近对话，输出一段英文 image prompt（80 词内，含人物外貌/表情/场景/画风），只输出 prompt 本身，不要任何解释。' },
        { role: 'user', content: `角色：${char.name}\n人设：${char.description || ''}\n性格：${char.personality || ''}\n最近对话：${recent}\n用户补充：${userPrompt || ''}` },
      ],
      temperature: 0.7,
      maxTokens: 300,
    });
    const negativePrompt = DEFAULT_NEG + (wantNsfw ? ', child, loli, underage' : '');
    const file = await generateImage({ prompt: imgPrompt, negativePrompt, nsfw: wantNsfw });

    const genId = crypto.randomUUID();
    db.prepare('INSERT INTO image_gens(id,character_id,conversation_id,prompt,negative_prompt,provider,model,size,nsfw,file,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(genId, character_id, conversation_id || null, imgPrompt, negativePrompt, wantNsfw ? 'stablediffusionapi' : 'siliconflow', wantNsfw ? cfg.nsfwImgModel : cfg.imgModel, 'auto', wantNsfw ? 1 : 0, file, 'done', Date.now());

    const msgId = crypto.randomUUID();
    const meta = JSON.stringify({ file, mime: 'image/png', caption: userPrompt || '生成图片', provider: wantNsfw ? 'stablediffusionapi' : 'siliconflow', nsfw: wantNsfw ? 1 : 0 });
    if (conversation_id) {
      db.prepare('INSERT INTO messages(id,conversation_id,character_id,role,content,type,created_at,meta) VALUES(?,?,?,?,?,?,?,?)')
        .run(msgId, conversation_id, character_id, 'assistant', userPrompt || '[图片]', 'image', Date.now(), meta);
    }
    res.json({ message: { id: msgId, role: 'assistant', type: 'image', content: userPrompt || '[图片]', meta }, file });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 生成记录（角色画廊）
router.get('/list/:characterId', (req, res) => {
  const rows = db.prepare('SELECT * FROM image_gens WHERE character_id=? ORDER BY created_at DESC').all(req.params.characterId);
  res.json(rows);
});

export default router;
