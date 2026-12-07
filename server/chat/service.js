import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { streamChat, getModelConfig, complete } from '../llm.js';
import { retrieveMemories, extractMemories, summarize } from '../memoryEngine.js';
import { IMAGES_DIR, AUDIO_DIR } from '../config.js';
import { describeImage } from '../media.js';
import { synthesize, getCharacterVoice, resolveVoiceId } from '../voice.js';
import { buildSystem, matchLorebook } from './context.js';
import { getSetting } from '../db.js';
import { getAdultStyle } from '../adultStyle.js';
import {
  getConversation,
  createConversation,
  insertMessage,
  listMessages,
  recentMessages,
  replaceReply,
  syncConversation,
  setSummary,
  keepRecentMessages,
} from '../db/repositories/conversations.js';

function isMostlyEnglish(text) {
  const cjk = (text.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
  return cjk / Math.max(1, text.length) < 0.15;
}

async function translateToChinese(text) {
  try {
    const out = await complete({
      messages: [
        { role: 'system', content: '你是一个翻译器。把用户的内容准确翻译成简体中文，保留原有的角色扮演动作描写（如 *动作*）和语气，只输出译文，不要任何解释。' },
        { role: 'user', content: text },
      ], temperature: 0.3,
    });
    return out?.trim() || text;
  } catch { return text; }
}

async function ensureConversation({ conversationId, characterId, char, message }) {
  if (conversationId) {
    const existing = getConversation(conversationId);
    if (!existing) throw Object.assign(new Error('会话不存在'), { status: 404 });
    if (existing.character_id !== characterId) throw Object.assign(new Error('会话不属于该角色'), { status: 400 });
    return { conversation: existing, isNew: false };
  }
  const conversation = createConversation(characterId, (message || '').slice(0, 20) || '新对话');
  if (char.first_mes?.trim()) {
    let greeting = char.first_mes.trim();
    if (isMostlyEnglish(greeting)) greeting = await translateToChinese(greeting);
    insertMessage(conversation.id, { characterId, role: 'assistant', content: greeting });
    syncConversation(conversation.id);
  }
  return { conversation: getConversation(conversation.id), isNew: true };
}

function regenerationState(conversationId) {
  const rows = listMessages(conversationId);
  const oldReplyIds = [];
  let index = rows.length - 1;
  while (index >= 0 && rows[index].role === 'assistant') {
    oldReplyIds.unshift(rows[index].id);
    index--;
  }
  if (index < 0 || rows[index].role !== 'user' || oldReplyIds.length === 0) {
    throw Object.assign(new Error('没有可重新生成的回复'), { status: 400 });
  }
  return { oldReplyIds, lastUserContent: rows[index].content };
}

async function persistUserInput({ conversationId, characterId, message, images, voice }) {
  const captions = [];
  for (const image of images) {
    let caption = '';
    if (image?.file && /^[\w-]+\.(png|jpe?g|webp|gif)$/i.test(image.file)) {
      const file = path.join(IMAGES_DIR, image.file);
      if (fs.existsSync(file)) {
        try { caption = await describeImage(fs.readFileSync(file), image.mime); }
        catch (error) { console.error('识图失败', error.message); }
      }
    }
    insertMessage(conversationId, {
      characterId, role: 'user', content: caption || '[图片]', type: 'image',
      meta: { file: image?.file || '', mime: image?.mime || '', caption },
    });
    captions.push(caption || '[图片]');
  }
  if (voice?.file) {
    insertMessage(conversationId, {
      characterId, role: 'user', content: message.trim() || '[语音]', type: 'voice',
      meta: { file: voice.file, mime: voice.mime || '', dur: voice.dur || 0 },
    });
  } else if (message.trim()) {
    insertMessage(conversationId, { characterId, role: 'user', content: message });
  }
  syncConversation(conversationId);
  return captions;
}

async function persistAssistantReply({ conversationId, characterId, full, oldReplyIds, send }) {
  const voiceConfig = getCharacterVoice(characterId);
  const useVoice = !!(voiceConfig?.replyVoice && full.trim());
  const replies = [];
  if (useVoice) {
    try {
      const audio = await synthesize(full, resolveVoiceId(voiceConfig, getModelConfig()), voiceConfig.speed || 1);
      const file = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.mp3`;
      fs.writeFileSync(path.join(AUDIO_DIR, file), audio);
      replies.push({ role: 'assistant', content: full, type: 'voice', meta: { file, mime: 'audio/mpeg', dur: 0, text: full } });
    } catch (error) {
      console.error('语音回复失败，回退文本', error.message);
    }
  }
  if (!replies.length) {
    replies.push({ role: 'assistant', content: full });
  }
  const saved = oldReplyIds.length
    ? replaceReply(conversationId, characterId, oldReplyIds, replies)
    : replies.map((reply) => insertMessage(conversationId, { characterId, ...reply }));
  syncConversation(conversationId);
  const response = saved.map((message) => ({ ...message, meta: message.meta || undefined }));
  send({ type: 'done', messages: response });
  return response;
}

async function postProcess({ conversationId, characterId, previousSummary, send }) {
  try {
    const recent = recentMessages(conversationId, 6);
    const transcript = recent.map((m) => `${m.role === 'user' ? '用户' : '角色'}: ${m.content}`).join('\n');
    const count = await extractMemories(characterId, transcript);
    if (count > 0) send({ type: 'memory', count });
    if (listMessages(conversationId).length > 24) {
      const all = listMessages(conversationId).filter((m) => m.role !== 'system');
      const summary = await summarize(all, previousSummary);
      if (summary?.trim()) {
        setSummary(conversationId, summary);
        keepRecentMessages(conversationId, 16);
      }
    }
  } catch (error) { console.error('后台记忆处理失败', error.message); }
}

export async function streamConversation({ character, conversationId, characterId, message = '', regenerate = false, images, voice = null }, send) {
  // 客户端发文字时 images 可能是 null/undefined，统一成数组，避免 for...of 报错。
  const imageList = Array.isArray(images) ? images : [];
  if (!regenerate && !message.trim() && !imageList.length && !voice?.file) throw Object.assign(new Error('消息不能为空'), { status: 400 });
  if (regenerate && !conversationId) throw Object.assign(new Error('没有可重新生成的会话'), { status: 400 });
  const { conversation } = await ensureConversation({ conversationId, characterId, char: character, message });
  const regeneration = regenerate ? regenerationState(conversation.id) : { oldReplyIds: [], lastUserContent: '' };
  const imageCaptions = regenerate ? [] : await persistUserInput({ conversationId: conversation.id, characterId, message, images: imageList, voice });
  const userText = regenerate ? regeneration.lastUserContent : `${message.trim()} ${imageCaptions.join(' ')}`.trim();
  const [memories, lore] = await Promise.all([
    retrieveMemories(characterId, userText, { limit: 8 }),
    Promise.resolve(matchLorebook(characterId, userText)),
  ]);
  let system = buildSystem(character, memories, lore, conversation.summary, userText, getAdultStyle(getSetting));
  if (imageCaptions.length) system += `\n\n【用户刚发来图片，内容描述】${imageCaptions.map((caption, i) => `\n图${i + 1}：${caption}`).join('')}\n请结合图片内容自然回应。`;
  const history = listMessages(conversation.id)
    .filter((m) => m.role !== 'system' && !regeneration.oldReplyIds.includes(m.id))
    .map((m) => ({ role: m.role, content: m.content }));
  send({ type: 'conv', id: conversation.id });
  let full = '';
  full = await streamChat({ messages: [{ role: 'system', content: system }, ...history], onToken: (text) => send({ type: 'token', text }) });
  if (!full.trim()) throw new Error('模型未返回回复');
  await persistAssistantReply({ conversationId: conversation.id, characterId, full, oldReplyIds: regeneration.oldReplyIds, send });
  await postProcess({ conversationId: conversation.id, characterId, previousSummary: conversation.summary, send });
}
