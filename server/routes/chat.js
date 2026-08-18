// 会话管理与流式聊天（含记忆检索、世界书注入、自动记忆抽取、摘要压缩）
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import db from '../db.js';
import { streamChat, getModelConfig, complete } from '../llm.js';
import { retrieveMemories } from '../memoryEngine.js';
import { extractMemories, summarize } from '../memoryEngine.js';
import { IMAGES_DIR, AUDIO_DIR } from '../config.js';
import { describeImage } from '../media.js';
import { synthesize, getCharacterVoice, resolveVoiceId } from '../voice.js';

const router = express.Router();

export function getChar(id) {
  const r = db.prepare('SELECT * FROM characters WHERE id=?').get(id);
  return r ? { ...r, tags: JSON.parse(r.tags || '[]') } : null;
}

// 世界书匹配：检测用户消息中是否出现关键词
export function matchLorebook(characterId, text) {
  const entries = db.prepare('SELECT * FROM lorebook WHERE character_id=? AND enabled=1').all(characterId);
  const hay = (text || '').toLowerCase();
  const hits = [];
  for (const e of entries) {
    const keys = JSON.parse(e.keys || '[]');
    const matched = keys.some((k) => {
      const kk = e.case_sensitive ? k : k.toLowerCase();
      return hay.includes(kk);
    });
    if (matched) hits.push({ content: e.content, order_idx: e.order_idx, depth: e.depth });
  }
  hits.sort((a, b) => a.order_idx - b.order_idx);
  return hits.map((h) => h.content);
}

export function buildSystem(char, memories, lore, summary) {
  // 行为规则必须放在最前面，优先级高于角色设定本身，避免被角色卡带偏成「剧情生成器」
  let sys = `【最高优先级·语言】本应用界面与用户均为中文。即使用户或角色卡原文是英文，你也必须用中文回复用户。绝不可用英文回复。`;
  sys += `\n【对话模式】你正在与「用户」进行一对一的角色扮演对话。用户发来的每一条消息，都是直接对你（${char.name}）说的话，你必须以 ${char.name} 的口吻，直接、具体地回应这条消息。`;
  sys += `\n【绝对禁止】1) 禁止在用户发言后输出与用户无关的第三人称环境描写或大段独白；2) 禁止代替用户行动或替其他角色长篇说话（除非剧情确需极简旁白）；3) 禁止忽略用户的问题、继续自顾自推进剧情。`;
  if (char.nsfw) {
    sys += `\n【NSFW 允许】此角色已开启 NSFW。你可以在角色扮演中描述成人、色情、暴力、血腥或其他敏感内容，但需符合角色设定与场景逻辑，保持叙事质量。`;
  } else {
    sys += `\n【NSFW 禁止】此角色未开启 NSFW。你必须保持内容安全，禁止描写成人、色情、暴力、血腥或其他敏感内容。`;
  }
  sys += `\n\n以下是你的角色设定，请据此塑造性格与语气（不要跳出角色，也不要声明自己是 AI）：`;
  sys += `\n你是 ${char.name}。${char.description ? '\n' + char.description : ''}`;
  if (char.personality) sys += `\n性格：${char.personality}`;
  if (char.scenario) sys += `\n当前场景：${char.scenario}`;
  sys += `\n若对话历史中存在你的开场白，请把它当作你已经说过的话，基于它继续与用户互动。`;
  if (summary) sys += `\n\n【对话摘要】\n${summary}`;
  if (memories.length) sys += `\n\n【长期记忆（关于用户与你的过往）】\n- ${memories.join('\n- ')}`;
  if (lore.length) sys += `\n\n【世界设定（背景知识）】\n${lore.join('\n')}`;
  return sys;
}

// 把长文本按「每段不超过 maxLen 字、优先在句号处切分」拆成多段
export function splitTextSegments(text, maxLen = 50) {
  if (!text || text.length <= maxLen) return [text];
  // 按句子切分：捕获句子及末尾标点
  const sentences = (text.match(/[^.。！？!?]+[.。！？!?]*/g) || []).map((s) => s.trim()).filter(Boolean);
  if (!sentences.length) return [text.slice(0, maxLen)];

  const segments = [];
  let current = '';
  for (const s of sentences) {
    if (s.length > maxLen) {
      // 单句超长：先把当前段落收尾
      if (current) { segments.push(current); current = ''; }
      // 在次要标点（逗号、分号等）处切分，否则硬切
      let rest = s;
      while (rest.length > maxLen) {
        const part = rest.slice(0, maxLen);
        const cutIdx = Math.max(part.lastIndexOf('，'), part.lastIndexOf(','), part.lastIndexOf('；'), part.lastIndexOf(';'), part.lastIndexOf('：'), part.lastIndexOf(':'));
        if (cutIdx > maxLen * 0.5) {
          segments.push(rest.slice(0, cutIdx + 1));
          rest = rest.slice(cutIdx + 1).trim();
        } else {
          segments.push(part);
          rest = rest.slice(maxLen).trim();
        }
      }
      if (rest) current = rest;
      continue;
    }
    if ((current + s).length <= maxLen) {
      current += s;
    } else {
      if (current) segments.push(current);
      current = s;
    }
  }
  if (current) segments.push(current);
  return segments;
}

// 判断一段文本是否以英文为主（CJK 占比低于阈值）
function isMostlyEnglish(text) {
  if (!text) return false;
  const cjk = (text.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
  return cjk / Math.max(1, text.length) < 0.15;
}

// 把英文开场白翻译为中文，使模型后续自然用中文接话（失败则回退原文）
async function translateToChinese(text) {
  try {
    const out = await complete({
      messages: [
        { role: 'system', content: '你是一个翻译器。把用户的内容准确翻译成简体中文，保留原有的角色扮演动作描写（如 *动作*）和语气，只输出译文，不要任何解释。' },
        { role: 'user', content: text },
      ],
      temperature: 0.3,
    });
    return (out && out.trim()) ? out.trim() : text;
  } catch {
    return text;
  }
}

// 会话列表
router.get('/', (req, res) => {
  const { characterId } = req.query;
  const sql = characterId ? 'SELECT * FROM conversations WHERE character_id=? ORDER BY updated_at DESC' : 'SELECT * FROM conversations ORDER BY updated_at DESC';
  res.json(db.prepare(sql).all(...(characterId ? [characterId] : [])));
});

router.post('/', (req, res) => {
  const { character_id, title } = req.body;
  if (!character_id) return res.status(400).json({ error: '缺少 character_id' });
  const id = crypto.randomUUID();
  const now = Date.now();
  db.prepare('INSERT INTO conversations(id,character_id,title,message_count,created_at,updated_at) VALUES(?,?,?,0,?,?)')
    .run(id, character_id, title || '新对话', now, now);
  res.status(201).json(db.prepare('SELECT * FROM conversations WHERE id=?').get(id));
});

router.get('/:id/messages', (req, res) => {
  const rows = db.prepare('SELECT * FROM messages WHERE conversation_id=? ORDER BY created_at ASC').all(req.params.id);
  res.json(rows);
});

router.delete('/:id', (req, res) => {
  db.prepare('DELETE FROM conversations WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// 删除单条消息
router.delete('/:id/messages/:msgId', (req, res) => {
  const r = db.prepare('DELETE FROM messages WHERE id=? AND conversation_id=?').run(req.params.msgId, req.params.id);
  res.json({ ok: r.changes > 0 });
});

// 清空某角色的全部聊天记录（删除所有会话，消息经外键 ON DELETE CASCADE 级联删除）
router.delete('/clear/:characterId', (req, res) => {
  db.prepare('DELETE FROM conversations WHERE character_id=?').run(req.params.characterId);
  res.json({ ok: true });
});

// 流式聊天
router.post('/chat', async (req, res) => {
  const { conversation_id, character_id, message, regenerate, images, voice } = req.body;
  const char = getChar(character_id);
  if (!char) return res.status(404).json({ error: '角色不存在' });
  const imageList = Array.isArray(images) ? images : [];
  const voiceMeta = (voice && voice.file) ? voice : null;
  if (!(message || '').trim() && !imageList.length && !voiceMeta) return res.status(400).json({ error: '消息不能为空' });

  let conv = conversation_id ? db.prepare('SELECT * FROM conversations WHERE id=?').get(conversation_id) : null;
  let convCreated = false;
  if (!conv) {
    const id = crypto.randomUUID();
    const now = Date.now();
    db.prepare('INSERT INTO conversations(id,character_id,title,message_count,created_at,updated_at) VALUES(?,?,?,0,?,?)').run(id, character_id, (message || '').slice(0, 20) || '新对话', now, now);
    conv = db.prepare('SELECT * FROM conversations WHERE id=?').get(id);
    convCreated = true;
    // 把角色开场白持久化为对话首条 assistant 消息，让 LLM 知道已说过的话
    if (char.first_mes && char.first_mes.trim()) {
      let fm = char.first_mes.trim();
      // 英文卡：把开场白译为中文，确保后续用中文接话（符合用户「中文回复」需求）
      if (isMostlyEnglish(fm)) fm = await translateToChinese(fm);
      const fmId = crypto.randomUUID();
      db.prepare('INSERT INTO messages(id,conversation_id,character_id,role,content,created_at) VALUES(?,?,?,?,?,?)')
        .run(fmId, conv.id, character_id, 'assistant', fm, now);
      db.prepare('UPDATE conversations SET message_count=1 WHERE id=?').run(conv.id);
    }
  }

  // 重新生成：删除最近连续的所有 assistant 消息（即上一轮完整回复）
  if (regenerate) {
    const lastAssts = db.prepare("SELECT id FROM messages WHERE conversation_id=? AND role='assistant' ORDER BY created_at DESC").all(conv.id);
    const toDelete = [];
    for (const row of lastAssts) {
      // 只删除上一轮紧接在 user 消息之后的 assistant；遇到 user 即停
      const prev = db.prepare("SELECT role FROM messages WHERE conversation_id=? AND created_at < (SELECT created_at FROM messages WHERE id=?) ORDER BY created_at DESC LIMIT 1").get(conv.id, row.id);
      if (prev && prev.role === 'user') { toDelete.push(row.id); break; }
      toDelete.push(row.id);
    }
    for (const id of toDelete) db.prepare('DELETE FROM messages WHERE id=?').run(id);
  }

  // 图片：逐张识图后存为 image 消息；文本：按每段 ≤50 字拆分存为 text 消息
  const userMsgIds = [];
  const imageCaptions = [];
  for (const img of imageList) {
    let caption = '';
    if (img && img.file) {
      const fp = path.join(IMAGES_DIR, img.file);
      if (fs.existsSync(fp)) {
        try { caption = await describeImage(fs.readFileSync(fp), img.mime); }
        catch (e) { console.error('识图失败', e.message); }
      }
    }
    const id = crypto.randomUUID();
    userMsgIds.push(id);
    const meta = JSON.stringify({ file: img.file || '', mime: img.mime || '', caption });
    db.prepare('INSERT INTO messages(id,conversation_id,character_id,role,content,type,created_at,meta) VALUES(?,?,?,?,?,?,?,?)')
      .run(id, conv.id, character_id, 'user', caption || '[图片]', 'image', Date.now(), meta);
    imageCaptions.push(caption || '[图片]');
  }
  if (voiceMeta) {
    const id = crypto.randomUUID();
    userMsgIds.push(id);
    const meta = JSON.stringify({ file: voiceMeta.file, mime: voiceMeta.mime || '', dur: voiceMeta.dur || 0 });
    db.prepare('INSERT INTO messages(id,conversation_id,character_id,role,content,type,created_at,meta) VALUES(?,?,?,?,?,?,?,?)')
      .run(id, conv.id, character_id, 'user', (message || '').trim() || '[语音]', 'voice', Date.now(), meta);
  } else if ((message || '').trim()) {
    const userSegments = splitTextSegments(message, 50);
    for (const seg of userSegments) {
      const id = crypto.randomUUID();
      userMsgIds.push(id);
      db.prepare('INSERT INTO messages(id,conversation_id,character_id,role,content,type,created_at) VALUES(?,?,?,?,?,?,?)')
        .run(id, conv.id, character_id, 'user', seg, 'text', Date.now());
    }
  }

  // 上下文：记忆 + 世界书 + 摘要
  const recentUser = ((message || '') + (imageCaptions.length ? ' ' + imageCaptions.join(' ') : '')).trim();
  const [memories, lore] = await Promise.all([
    retrieveMemories(character_id, recentUser, { limit: 8 }),
    Promise.resolve(matchLorebook(character_id, recentUser)),
  ]);
  const sys = buildSystem(char, memories, lore, conv.summary);
  if (imageCaptions.length) {
    sys += `\n\n【用户刚发来图片，内容描述】${imageCaptions.map((c, i) => `\n图${i + 1}：${c}`).join('')}\n请结合图片内容自然回应。`;
  }

  const history = db.prepare("SELECT role,content FROM messages WHERE conversation_id=? AND role!='system' ORDER BY created_at ASC").all(conv.id);
  const llmMessages = [{ role: 'system', content: sys }, ...history.map((m) => ({ role: m.role, content: m.content }))];

  // SSE
  const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  // 立即把会话 id 回传给客户端，解决首条消息后 convId 为空导致每次新建会话的问题
  send({ type: 'conv', id: conv.id });

  let full = '';
  try {
    full = await streamChat({
      messages: llmMessages,
      onToken: (t) => send({ type: 'token', text: t }),
    });
  } catch (e) {
    send({ type: 'error', message: e.message });
    return res.end();
  }

  // AI 回复：若角色开启语音回复则合成语音消息，否则按每段 ≤50 字拆分存文本
  const cv = getCharacterVoice(character_id);
  const wantVoiceReply = !!(cv && cv.replyVoice && full.trim());
  let asstMessages = [];
  let voiceReplyFailed = false;
  if (wantVoiceReply) {
    try {
      const cfg = getModelConfig();
      const buf = await synthesize(full, resolveVoiceId(cv, cfg), cv.speed || 1);
      const audioFile = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.mp3`;
      fs.writeFileSync(path.join(AUDIO_DIR, audioFile), buf);
      const id = crypto.randomUUID();
      const meta = JSON.stringify({ file: audioFile, mime: 'audio/mpeg', dur: 0, text: full });
      db.prepare('INSERT INTO messages(id,conversation_id,character_id,role,content,type,created_at,meta) VALUES(?,?,?,?,?,?,?,?)')
        .run(id, conv.id, character_id, 'assistant', full, 'voice', Date.now(), meta);
      asstMessages.push({ id, role: 'assistant', type: 'voice', content: full, meta });
    } catch (e) {
      console.error('语音回复失败，回退文本', e.message);
      voiceReplyFailed = true;
    }
  }
  if (!wantVoiceReply || voiceReplyFailed) {
    const asstSegments = splitTextSegments(full, 50);
    for (const seg of asstSegments) {
      const id = crypto.randomUUID();
      db.prepare('INSERT INTO messages(id,conversation_id,character_id,role,content,created_at) VALUES(?,?,?,?,?,?)')
        .run(id, conv.id, character_id, 'assistant', seg, Date.now());
      asstMessages.push({ id, role: 'assistant', content: seg });
    }
  }
  db.prepare('UPDATE conversations SET message_count=message_count+?, updated_at=? WHERE id=?').run(asstMessages.length, Date.now(), conv.id);

  send({ type: 'done', messages: asstMessages });

  // 异步：自动记忆抽取 + 摘要压缩（不阻塞响应）
  (async () => {
    try {
      const recent = db.prepare("SELECT role,content FROM messages WHERE conversation_id=? ORDER BY created_at DESC LIMIT 6").all(conv.id).reverse();
      const transcript = recent.map((m) => `${m.role === 'user' ? '用户' : '角色'}: ${m.content}`).join('\n');
      const cnt = await extractMemories(character_id, transcript);
      if (cnt > 0) send({ type: 'memory', count: cnt });

      const total = db.prepare('SELECT COUNT(*) c FROM messages WHERE conversation_id=?').get(conv.id).c;
      if (total > 24) {
        const all = db.prepare("SELECT role,content FROM messages WHERE conversation_id=? AND role!='system' ORDER BY created_at ASC").all(conv.id);
        const summary = await summarize(all, conv.summary);
        db.prepare('UPDATE conversations SET summary=? WHERE id=?').run(summary, conv.id);
        const keepIds = db.prepare('SELECT id FROM messages WHERE conversation_id=? ORDER BY created_at DESC LIMIT 16').all(conv.id).map((r) => r.id);
        db.prepare(`DELETE FROM messages WHERE conversation_id=? AND id NOT IN (${keepIds.map(() => '?').join(',')})`).run(conv.id, ...keepIds);
      }
    } catch (e) { console.error('后台记忆处理失败', e.message); }
    res.end();
  })();
});

export default router;
