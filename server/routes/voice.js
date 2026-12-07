// 语音：ASR / TTS / 音色管理（通话系列路由在里程碑 3 补充）
import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AUDIO_DIR } from '../config.js';
import { listVoices, saveVoice } from '../db/repositories/media.js';
import { getModelConfig, streamChat } from '../llm.js';
import { transcribe, synthesize, synthesizeLong, uploadCustomVoice, getCharacterVoice, resolveVoiceId } from '../voice.js';
import { getChar, matchLorebook, buildSystem } from '../chat/context.js';
import { splitTextSegments } from '../chat/text.js';
import { retrieveMemories } from '../memoryEngine.js';
import { getSetting } from '../db.js';
import { getAdultStyle } from '../adultStyle.js';
import { personaOfConversation } from '../db/repositories/personas.js';
import { getConversation, createConversation, insertMessage, syncConversation, recentMessages } from '../db/repositories/conversations.js';

const router = express.Router();
// 只收音频：以前没有任何 fileFilter，任意 20MB 二进制都会被写进 data/audio
const AUDIO_MIME_RE = /^audio\/|^video\/(?:webm|mp4)$/i;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (AUDIO_MIME_RE.test(file.mimetype || '') || /\.(wav|mp3|m4a|mp4|webm|ogg|flac|aac)$/i.test(file.originalname || '')) cb(null, true);
    else cb(new Error('仅支持音频文件'));
  },
});

const PRESET_VOICES = ['alex', 'benjamin', 'charles', 'david', 'anna', 'bella', 'claire', 'diana'];

function saveAudio(buf) {
  const file = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.mp3`;
  fs.writeFileSync(path.join(AUDIO_DIR, file), buf);
  return file;
}

// ASR：音频转文字
router.post('/asr', upload.single('audio'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: '缺少音频' });
  if (!req.file.buffer?.length) return res.status(400).json({ error: '音频为空，请重新录制' });
  try {
    const text = await transcribe(req.file.buffer, req.file.mimetype);
    // 落盘原音频（供语音气泡播放）
    const m = (req.file.mimetype || '').toLowerCase();
    const ext = m.includes('webm') ? 'webm' : (m.includes('mp4') || m.includes('m4a')) ? 'm4a' : 'wav';
    const file = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    fs.writeFileSync(path.join(AUDIO_DIR, file), req.file.buffer);
    res.json({ file, text, mime: req.file.mimetype });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// TTS：文字转语音（读角色音色）
router.post('/tts', async (req, res) => {
  const { text, character_id } = req.body;
  if (!text || !text.trim()) return res.status(400).json({ error: '缺少文本' });
  if (text.length > 20000) return res.status(400).json({ error: '文本过长，请分段合成' });
  try {
    const cfg = getModelConfig();
    const cv = getCharacterVoice(character_id);
    // 长文本必须分段，否则上游直接报错
    const buf = await synthesizeLong(text, resolveVoiceId(cv, cfg), normalizeSpeed(cv && cv.speed));
    const file = saveAudio(buf);
    res.json({ file, url: `/api/audio/${file}` });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// 语速是自由 JSON 里来的，可能是字符串/NaN，统一收敛到 0.5~1.5
function normalizeSpeed(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.min(1.5, Math.max(0.5, n));
}

// 音色列表（预置 + 自定义）
router.get('/voices', (req, res) => {
  res.json({ preset: PRESET_VOICES, custom: listVoices() });
});

// 上传自定义音色
router.post('/voices/upload', upload.single('audio'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: '缺少音频' });
  const name = (req.body && req.body.name) || '自定义音色';
  const text = (req.body && req.body.text) || '';
  try {
    const uri = await uploadCustomVoice(req.file.buffer, req.file.mimetype, name, text);
    const id = crypto.randomUUID();
    res.json(saveVoice(id, name, uri));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// 试听音色
router.post('/voices/preview', async (req, res) => {
  const { voice, text } = req.body;
  if (!voice || !text) return res.status(400).json({ error: '缺少参数' });
  try {
    const buf = await synthesize(text, voice);
    const file = saveAudio(buf);
    res.json({ file, url: `/api/audio/${file}` });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ========== 实时语音通话（准双工：VAD 分段 + 流式 LLM + 分句 TTS + 打断） ==========
const calls = new Map();
const CALL_TTL_MS = 30 * 60 * 1000;   // 半小时无活动自动回收，避免 Map 泄漏

class CallSession {
  constructor(id, character, conv) {
    this.id = id;
    this.character = character;
    this.conv = conv;
    this.pendingBuf = null; // 最近一段完整录音（VAD 判定后转写）
    this.pendingMime = 'audio/webm';
    this.llmMessages = [];  // 冷启动时用最近历史预热
    this.sse = null;
    this.busy = false;
    this.queued = false;    // 角色说话期间用户又说了话：等这一轮结束再处理
    this.interrupted = false;
    this.closed = false;
    this.touchedAt = Date.now();
  }
}

// 用最近若干条历史预热通话上下文：以前通话永远从空白开始，角色"失忆"。
function primeFromHistory(session, charId) {
  try {
    const rows = recentMessages(session.conv.id, 12)
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({ role: m.role, content: m.content }));
    session.llmMessages = rows;
  } catch { session.llmMessages = []; }
}

function sendCall(session, obj) {
  if (session.sse && !session.closed) session.sse.write(`data: ${JSON.stringify(obj)}\n\n`);
}

setInterval(() => {
  const now = Date.now();
  for (const [id, session] of calls) {
    if (session.closed || now - session.touchedAt > CALL_TTL_MS) {
      session.closed = true;
      try { session.sse?.end(); } catch { /* 已断开 */ }
      calls.delete(id);
    }
  }
}, 60000).unref?.();

// 一轮：识别最近一段完整录音 → 触发角色回复（分句 TTS）
async function handleTurn(session) {
  session.touchedAt = Date.now();
  if (session.closed) return;
  if (session.busy) {
    // 以前这里直接 return，用户插话会被静默丢掉；现在排队等这一轮结束再处理。
    session.queued = true;
    return;
  }
  if (!session.pendingBuf) return;
  const buf = session.pendingBuf;
  const mime = session.pendingMime;
  session.pendingBuf = null;
  session.busy = true;
  session.interrupted = false;
  try {
    const text = await transcribe(buf, mime);
    if (!text || !text.trim()) return;
    const userText = text.trim();
    sendCall(session, { type: 'asr', text: userText });
    await replyCall(session, userText);
  } catch (e) {
    sendCall(session, { type: 'error', message: e.message });
  } finally {
    session.busy = false;
    if (session.queued && !session.closed) {
      session.queued = false;
      handleTurn(session);
    }
  }
}

async function replyCall(session, userText) {
  const char = session.character;
  const [memories, lore] = await Promise.all([
    retrieveMemories(char.id, userText, { limit: 8 }),
    Promise.resolve(matchLorebook(char.id, userText)),
  ]);
  // 通话以前漏传 userText / adultStyle：同一个角色在文字里露骨、在通话里突然变保守。
  // 也没有「本轮明确同意」覆盖。现在与文字聊天走同一套上下文。
  const sys = buildSystem(char, memories, lore, session.conv.summary, userText, getAdultStyle(getSetting), personaOfConversation(session.conv.id));
  session.llmMessages.push({ role: 'user', content: userText });
  const messages = [{ role: 'system', content: sys }, ...session.llmMessages.slice(-12)];
  let full = '';
  try {
    // 流式：首段文字一就绪就先合成语音，缩短首字延迟
    const segments = [];
    let pending = '';
    let flushing = false;
    const flush = async () => {
      if (flushing) return;
      flushing = true;
      try {
        while (segments.length || pending.trim()) {
          if (session.closed || session.interrupted) break;
          if (!segments.length) { segments.push(...splitTextSegments(pending, 50)); pending = ''; }
          const seg = segments.shift();
          if (!seg || !seg.trim()) continue;
          try {
            const cvNow = getCharacterVoice(char.id);
            const buf = await synthesize(seg, resolveVoiceId(cvNow, getModelConfig()), normalizeSpeed(cvNow && cvNow.speed));
            if (session.closed || session.interrupted) break;
            const file = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.mp3`;
            fs.writeFileSync(path.join(AUDIO_DIR, file), buf);
            sendCall(session, { type: 'audio', file, text: seg });
          } catch (e) {
            console.error('通话 TTS 失败', e.message);
            sendCall(session, { type: 'text', text: seg });
          }
        }
      } finally { flushing = false; }
    };

    const result = await streamChat({
      messages,
      onToken: (t) => {
        pending += t;
        // 够一句就先说一句
        if (pending.length >= 24 || /[。！？!?\n]$/.test(pending)) flush();
      },
    });
    full = result.text;
    if (pending.trim() || segments.length) { segments.push(...splitTextSegments(pending, 50)); pending = ''; await flush(); }
  } catch (e) {
    sendCall(session, { type: 'error', message: e.message });
    return;
  }
  session.llmMessages.push({ role: 'assistant', content: full });
  sendCall(session, { type: 'done', text: full });
  // 持久化这轮消息（标成 voice，聊天列表里能看出这是通话内容）
  try {
    const now = Date.now();
    insertMessage(session.conv.id, { characterId: char.id, role: 'user', content: userText, createdAt: now });
    insertMessage(session.conv.id, { characterId: char.id, role: 'assistant', content: full, type: 'voice', meta: { source: 'call', text: full }, createdAt: now + 1 });
    syncConversation(session.conv.id);
  } catch (e) { console.error('通话消息持久化失败', e.message); }
}

router.post('/call/start', (req, res) => {
  const { character_id, conversation_id } = req.body;
  const char = getChar(character_id);
  if (!char) return res.status(404).json({ error: '角色不存在' });
  let conv = conversation_id ? getConversation(conversation_id) : null;
  if (conversation_id && (!conv || conv.character_id !== character_id)) return res.status(400).json({ error: '会话不属于该角色' });
  if (!conv) {
    conv = createConversation(character_id, '语音通话');
  }
  const sessionId = crypto.randomUUID();
  const session = new CallSession(sessionId, char, conv);
  primeFromHistory(session, character_id);
  calls.set(sessionId, session);
  res.json({ sessionId, conversation_id: conv.id });
});

// 打断：用户开口时先把正在播的 TTS 队列停掉（客户端负责停 audio），
// 服务端这里停止继续合成后续分句。
router.post('/call/:id/interrupt', (req, res) => {
  const session = calls.get(req.params.id);
  if (!session) return res.status(404).json({ error: '通话不存在' });
  session.interrupted = true;
  session.touchedAt = Date.now();
  res.json({ ok: true });
});

router.post('/call/:id/audio', upload.single('audio'), (req, res) => {
  const session = calls.get(req.params.id);
  if (!session) return res.status(404).json({ error: '通话不存在' });
  session.touchedAt = Date.now();
  if (req.file && req.file.buffer && req.file.buffer.length) {
    // 每段是前端 VAD 切分后的完整录音（单个合法 webm/mp4），覆盖式保存，避免拼接多个文件头
    session.pendingBuf = req.file.buffer;
    session.pendingMime = req.file.mimetype || 'audio/webm';
  }
  if (req.body && req.body.silence === 'true') {
    handleTurn(session);
  }
  res.json({ ok: true });
});

router.get('/call/:id/events', (req, res) => {
  const session = calls.get(req.params.id);
  if (!session) return res.status(404).json({ error: '通话不存在' });
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  session.sse = res;
  res.write(`data: ${JSON.stringify({ type: 'ready', conversation_id: session.conv.id })}\n\n`);
  req.on('close', () => { session.sse = null; });
});

router.post('/call/:id/stop', (req, res) => {
  const session = calls.get(req.params.id);
  if (session) { session.closed = true; if (session.sse) session.sse.end(); calls.delete(req.params.id); }
  res.json({ ok: true });
});

export default router;
