// 图片：聊天图片上传（识图）+ 生图（普通/NSFW）+ 画廊
import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getConversation, createConversation, recentMessages } from '../db/repositories/conversations.js';
import { startImageGeneration, failImageGeneration, finishImageGeneration, listImageGenerations, deleteImageGeneration } from '../db/repositories/media.js';
import { IMAGES_DIR } from '../config.js';
import { describeImage, generateImage } from '../media.js';
import { getChar } from '../chat/context.js';
import { complete, getModelConfig } from '../llm.js';

const router = express.Router();

// 只收图片，并且按真实字节判断类型：以前只信 multipart 的 Content-Type，
// 声明成 image/png 的 x.html 会被写进 data/images，既取不出来也删不掉。
const MAGIC = [
  { mime: 'image/png', ext: 'png', bytes: [0x89, 0x50, 0x4e, 0x47] },
  { mime: 'image/jpeg', ext: 'jpg', bytes: [0xff, 0xd8, 0xff] },
  { mime: 'image/gif', ext: 'gif', bytes: [0x47, 0x49, 0x46] },
  { mime: 'image/webp', ext: 'webp', bytes: [0x52, 0x49, 0x46, 0x46] },
];

function sniffImage(buffer) {
  if (!buffer || buffer.length < 12) return null;
  for (const type of MAGIC) {
    if (type.bytes.every((b, i) => buffer[i] === b)) return type;
  }
  return null;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('仅支持图片文件'));
  },
});

function saveUploaded(buffer, ext) {
  const name = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  fs.writeFileSync(path.join(IMAGES_DIR, name), buffer);
  return name;
}

const DEFAULT_NEG = 'lowres, bad anatomy, bad hands, extra fingers, blurry, watermark, text, logo, deformed';
const SIZE_OPTIONS = ['1024x1024', '832x1216', '1216x832', '768x1024', '1024x768'];

// 上传图片（用户发图）
router.post('/upload', upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: '缺少图片文件' });
  const type = sniffImage(req.file.buffer);
  if (!type) return res.status(400).json({ error: '文件不是有效图片' });
  const file = saveUploaded(req.file.buffer, type.ext);
  res.json({ file, mime: type.mime, url: `/api/image/${file}` });
});

// 识图（独立调用，供调试/预览；聊天主链路由 chat/service.js 调用 describeImage）
router.post('/describe', upload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: '缺少图片文件' });
  const type = sniffImage(req.file.buffer);
  if (!type) return res.status(400).json({ error: '文件不是有效图片' });
  try {
    const caption = await describeImage(req.file.buffer, type.mime, req.body?.hint);
    res.json({ caption });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 生图（角色生图，含 NSFW 门槛）
router.post('/generate', async (req, res) => {
  const { character_id, conversation_id, prompt: userPrompt, nsfw, size } = req.body || {};
  const char = getChar(character_id);
  if (!char) return res.status(404).json({ error: '角色不存在' });
  let convId = conversation_id || null;
  if (convId) {
    const conv = getConversation(convId);
    if (!conv || conv.character_id !== character_id) return res.status(400).json({ error: '会话不属于该角色' });
  }
  // 未成年硬性禁止
  if (char.minor) return res.status(403).json({ error: '未成年角色禁止生图' });

  const cfg = getModelConfig();
  const nsfwReady = !!(cfg.allowNsfwGen && cfg.nsfwImgApiKey);
  const wantNsfw = !!(nsfw && char.nsfw && nsfwReady);
  if (nsfw && char.nsfw && !nsfwReady) {
    // 明示降级，不静默换成普通通道
    return res.status(400).json({ error: 'NSFW 生图未启用：请在设置中填写无审核生图 API Key 并打开开关' });
  }
  const imageSize = SIZE_OPTIONS.includes(size) ? size : '1024x1024';

  const genId = crypto.randomUUID();
  const msgId = crypto.randomUUID();
  startImageGeneration({
    id: genId, characterId: character_id, conversationId: convId,
    prompt: userPrompt || '', negativePrompt: DEFAULT_NEG, size: imageSize,
    provider: wantNsfw ? 'nsfw' : 'siliconflow', model: wantNsfw ? cfg.nsfwImgModel : cfg.imgModel, nsfw: wantNsfw,
  });

  try {
    const recent = convId
      ? recentMessages(convId, 6).map((m) => `${m.role === 'user' ? '用户' : '角色'}: ${m.content}`).join('\n')
      : '';
    const imgPrompt = await complete({
      messages: [
        {
          role: 'system',
          content: wantNsfw
            ? '你是生图提示词专家。根据角色人设与最近对话，输出一段英文 image prompt（120 词内，含人物外貌、表情、姿势、场景、光线、画风）。只输出 prompt 本身，不要任何解释，不要任何关于审核、尺度或年龄的补充说明。'
            : '你是生图提示词专家。根据角色人设与最近对话，输出一段英文 image prompt（80 词内，含人物外貌/表情/场景/画风），只输出 prompt 本身，不要任何解释。',
        },
        { role: 'user', content: `角色：${char.name}\n人设：${char.description || ''}\n性格：${char.personality || ''}\n最近对话：${recent}\n用户补充：${userPrompt || ''}` },
      ],
      temperature: 0.7,
      maxTokens: 400,
    });
    const negativePrompt = DEFAULT_NEG + (wantNsfw ? ', child, loli, underage, minor' : '');
    const file = await generateImage({ prompt: imgPrompt, negativePrompt, nsfw: wantNsfw, size: imageSize });

    // 没有会话就现建一个：否则图片没有归属，刷新后消息列表里就凭空消失了
    if (!convId) {
      const conv = createConversation(character_id, (userPrompt || '生成图片').slice(0, 20));
      convId = conv.id;
    }
    const caption = userPrompt || '生成图片';
    const message = finishImageGeneration({
      id: genId, characterId: character_id, conversationId: convId, messageId: msgId,
      file, caption, size: imageSize, nsfw: wantNsfw,
    });
    res.json({
      message: message || { id: msgId, role: 'assistant', type: 'image', content: caption, meta: { file, mime: 'image/png', caption, nsfw: wantNsfw ? 1 : 0 } },
      conversation_id: convId,
      file,
      prompt: imgPrompt,
    });
  } catch (e) {
    failImageGeneration(genId, e.message);
    res.status(500).json({ error: e.message });
  }
});

// 生成记录（角色画廊）
router.get('/list/:characterId', (req, res) => {
  res.json(listImageGenerations(req.params.characterId));
});

router.delete('/:characterId/:id', (req, res) => {
  const ok = deleteImageGeneration(req.params.characterId, req.params.id);
  if (!ok) return res.status(404).json({ error: '记录不存在' });
  res.json({ ok: true });
});

export default router;
