// 语音：ASR / TTS / 音色管理（通话系列路由在里程碑 3 补充）
import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import db from '../db.js';
import { AUDIO_DIR } from '../config.js';
import { getModelConfig, streamChat } from '../llm.js';
import { transcribe, synthesize, uploadCustomVoice, getCharacterVoice, resolveVoiceId } from '../voice.js';
import { getChar, matchLorebook, buildSystem, splitTextSegments } from './chat.js';
import { retrieveMemories } from '../memoryEngine.js';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

const PRESET_VOICES = ['alex', 'benjamin', 'charles', 'david', 'anna', 'bella', 'claire', 'diana'];

function saveAudio(buf) {
  const file = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.mp3`;
  fs.writeFileSync(path.join(AUDIO_DIR, file), buf);
  return file;
}

// ASR：音频转文字
router.post('/asr', upload.single('audio'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: '缺少音频' });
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
  try {
    const cfg = getModelConfig();
    const cv = getCharacterVoice(character_id);
    const buf = await synthesize(text, resolveVoiceId(cv, cfg), (cv && cv.speed) || 1);
    const file = saveAudio(buf);
    res.json({ file, url: `/api/audio/${file}` });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// 音色列表（预置 + 自定义）
router.get('/voices', (req, res) => {
  const custom = db.prepare('SELECT id,name,uri FROM voices ORDER BY created_at DESC').all();
  res.json({ preset: PRESET_VOICES, custom });
});

// 上传自定义音色
router.post('/voices/upload', upload.single('audio'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: '缺少音频' });
  const name = (req.body && req.body.name) || '自定义音色';
  const text = (req.body && req.body.text) || '';
  try {
    const uri = await uploadCustomVoice(req.file.buffer, req.file.mimetype, name, text);
    const id = crypto.randomUUID();
    db.prepare('INSERT INTO voices(id,name,uri,created_at) VALUES(?,?,?,?)').run(id, name, uri, Date.now());
    res.json({ id, name, uri });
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

// ========== 实时语音通话（准全双工：VAD 分段 + 分句 TTS + 打断） ==========
const calls = new Map();

class CallSession {
  constructor(id, character, conv) {
    this.id = id;
    this.character = character;
    this.conv = conv;
    this.pendingBuf = null; // 最近一段完整录音（VAD 判定后转写）
    this.pendingMime = 'audio/webm';
    this.llmMessages = [];
    this.sse = null;
    this.busy = false;
    this.closed = false;
  }
}

function sendCall(session, obj) {
  if (session.sse && !session.closed) session.sse.write(`data: ${JSON.stringify(obj)}\n\n`);
}

// 一轮：识别最近一段完整录音 → 触发角色回复（分句 TTS）
async function handleTurn(session) {
  if (session.busy || session.closed || !session.pendingBuf) return;
  const buf = session.pendingBuf;
  const mime = session.pendingMime;
  session.pendingBuf = null;
  session.busy = true;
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
  }
}

async function replyCall(session, userText) {
  const char = session.character;
  const [memories, lore] = await Promise.all([
    retrieveMemories(char.id, userText, { limit: 8 }),
    Promise.resolve(matchLorebook(char.id, userText)),
  ]);
  const sys = buildSystem(char, memories, lore, session.conv.summary);
  session.llmMessages.push({ role: 'user', content: userText });
  const messages = [{ role: 'system', content: sys }, ...session.llmMessages.slice(-12)];
  let full = '';
  try {
    full = await streamChat({ messages });
  } catch (e) {
    sendCall(session, { type: 'error', message: e.message });
    return;
  }
  session.llmMessages.push({ role: 'assistant', content: full });
  // 分句 TTS
  const cv = getCharacterVoice(char.id);
  const cfg = getModelConfig();
  const voiceId = resolveVoiceId(cv, cfg);
  const speed = (cv && cv.speed) || 1;
  const segments = splitTextSegments(full, 50);
  for (const seg of segments) {
    if (session.closed) break;
    try {
      const buf = await synthesize(seg, voiceId, speed);
      const file = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.mp3`;
      fs.writeFileSync(path.join(AUDIO_DIR, file), buf);
      sendCall(session, { type: 'audio', file, text: seg });
    } catch (e) {
      console.error('通话 TTS 失败', e.message);
      sendCall(session, { type: 'text', text: seg });
    }
  }
  sendCall(session, { type: 'done' });
  // 持久化这轮消息
  try {
    const now = Date.now();
    db.prepare('INSERT INTO messages(id,conversation_id,character_id,role,content,type,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(crypto.randomUUID(), session.conv.id, char.id, 'user', userText, 'text', now);
    db.prepare('INSERT INTO messages(id,conversation_id,character_id,role,content,type,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(crypto.randomUUID(), session.conv.id, char.id, 'assistant', full, 'text', now);
    db.prepare('UPDATE conversations SET message_count=message_count+2, updated_at=? WHERE id=?').run(now, session.conv.id);
  } catch (e) { console.error('通话消息持久化失败', e.message); }
}

router.post('/call/start', (req, res) => {
  const { character_id, conversation_id } = req.body;
  const char = getChar(character_id);
  if (!char) return res.status(404).json({ error: '角色不存在' });
  let conv = conversation_id ? db.prepare('SELECT * FROM conversations WHERE id=?').get(conversation_id) : null;
  if (!conv) {
    const id = crypto.randomUUID();
    const now = Date.now();
    db.prepare('INSERT INTO conversations(id,character_id,title,message_count,created_at,updated_at) VALUES(?,?,?,0,?,?)')
      .run(id, character_id, '语音通话', now, now);
    conv = db.prepare('SELECT * FROM conversations WHERE id=?').get(id);
  }
  const sessionId = crypto.randomUUID();
  calls.set(sessionId, new CallSession(sessionId, char, conv));
  res.json({ sessionId, conversation_id: conv.id });
});

router.post('/call/:id/audio', upload.single('audio'), (req, res) => {
  const session = calls.get(req.params.id);
  if (!session) return res.status(404).json({ error: '通话不存在' });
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
