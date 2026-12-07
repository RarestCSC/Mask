// 语音能力：ASR（语音转文字）+ TTS（文字转语音）+ 自定义音色（硅基流动）
import db from './db.js';
import { SF_BASE, getSiliconflowKey, getModelConfig } from './llm.js';
import { toWavIfNeeded } from './audio.js';
import { splitTextSegments } from './chat/text.js';

function sfKey() {
  const k = getSiliconflowKey();
  if (!k) throw new Error('未配置硅基流动 API Key，无法使用语音功能');
  return k;
}

function extOf(mime) {
  const m = (mime || '').toLowerCase().split(';')[0];
  if (m.includes('wav')) return 'wav';
  if (m.includes('mp3') || m.includes('mpeg')) return 'mp3';
  if (m.includes('mp4') || m.includes('m4a')) return 'm4a';
  if (m.includes('flac')) return 'flac';
  if (m.includes('webm')) return 'webm';
  if (m.includes('ogg')) return 'ogg';
  return 'wav';
}

// ASR：音频 → 文本
export async function transcribe(buffer, mime) {
  const { buffer: buf, mime: m } = await toWavIfNeeded(buffer, mime);
  const cfg = getModelConfig();
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: m }), `audio.${extOf(m)}`);
  fd.append('model', cfg.asrModel || 'FunAudioLLM/SenseVoiceSmall');
  const res = await fetch(`${SF_BASE}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${sfKey()}` },
    body: fd,
  });
  if (!res.ok) throw new Error(`语音识别失败 ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return data.text || '';
}

// TTS：文本 → mp3 Buffer
export async function synthesize(text, voiceId, speed = 1) {
  const cfg = getModelConfig();
  const model = cfg.ttsModel || 'FunAudioLLM/CosyVoice2-0.5B';
  // 预置音色需带模型前缀（如 FunAudioLLM/CosyVoice2-0.5B:alex）；自定义音色 uri（speech:...）已含冒号，直接用
  let voice = voiceId || cfg.ttsVoice || 'alex';
  if (!voice.includes(':')) voice = `${model}:${voice}`;
  const res = await fetch(`${SF_BASE}/audio/speech`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${sfKey()}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(120000),
    body: JSON.stringify({
      model,
      input: text,
      voice,
      response_format: 'mp3',
      speed,
    }),
  });
  if (!res.ok) throw new Error(`语音合成失败 ${res.status}: ${await res.text()}`);
  return Buffer.from(await res.arrayBuffer());
}

// 长文本合成：上游单次输入有上限，长回复必须分段再拼。
// 分句复用 chat/text.js 的切分，避免在一句话中间断开。
export async function synthesizeLong(text, voiceId, speed = 1, maxLen = 260) {
  const src = String(text || '').trim();
  if (!src) return Buffer.alloc(0);
  if (src.length <= maxLen) return synthesize(src, voiceId, speed);
  const segments = splitTextSegments(src, maxLen);
  const chunks = [];
  for (const seg of segments) {
    if (!seg.trim()) continue;
    chunks.push(await synthesize(seg, voiceId, speed));
  }
  return Buffer.concat(chunks);
}

// 自定义音色：上传参考音频 → 返回 uri（需 model/customName/text，参考音频 ≤30s）
// 注意：硅基流动的 customName 仅允许字母/数字/_/-（≤64 字符），中文会被拒，
// 因此中文名只作为本地显示名，这里自动生成合法的 ASCII 标识。
export async function uploadCustomVoice(buffer, mime, name = '自定义音色', text = '') {
  const safeName = /^[A-Za-z0-9_-]{1,64}$/.test(name || '')
    ? name
    : `voice_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const fd = new FormData();
  fd.append('model', 'FunAudioLLM/CosyVoice2-0.5B');
  fd.append('customName', safeName);
  fd.append('text', text || '你好呀，我们聊聊天吧');
  fd.append('file', new Blob([buffer], { type: mime || 'audio/wav' }), `ref.${extOf(mime)}`);
  const res = await fetch(`${SF_BASE}/uploads/audio/voice`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${sfKey()}` },
    body: fd,
  });
  if (!res.ok) throw new Error(`音色上传失败 ${res.status}: ${await res.text()}`);
  const data = await res.json();
  if (data && data.code) throw new Error(`音色上传失败: ${data.message || data.code}`);
  return data.uri || '';
}

// 读取角色音色配置：{ voice, uri, speed, replyVoice }
export function getCharacterVoice(charId) {
  if (!charId) return null;
  const c = db.prepare('SELECT voice FROM characters WHERE id=?').get(charId);
  if (!c || !c.voice) return null;
  try { return JSON.parse(c.voice); } catch { return null; }
}

// 解析最终音色 id：自定义音色用 uri，预置音色用名字
export function resolveVoiceId(cv, cfg) {
  if (cv && cv.voice === 'custom' && cv.uri) return cv.uri;
  if (cv && cv.voice && cv.voice !== 'custom') return cv.voice;
  return (cfg && cfg.ttsVoice) || 'alex';
}
