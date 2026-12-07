// API 客户端
const base = '';

async function req(method, url, body, isForm = false) {
  const opts = { method, headers: {} };
  if (body !== undefined) {
    if (isForm) { opts.body = body; }
    else { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  }
  const res = await fetch(base + url, opts);
  if (!res.ok) {
    let msg = `请求失败 (${res.status})`;
    try { const d = await res.json(); if (d.error) msg = d.error; } catch {}
    throw new Error(msg);
  }
  if (res.status === 204) return null;
  return res.json();
}

export const api = {
  // 角色
  listCharacters: (q = '', tag = '') => req('GET', `/api/characters?q=${encodeURIComponent(q)}&tag=${encodeURIComponent(tag)}`),
  getCharacter: (id) => req('GET', `/api/characters/${id}`),
  createCharacter: (fd) => req('POST', '/api/characters', fd, true),
  updateCharacter: (id, fd) => req('PUT', `/api/characters/${id}`, fd, true),
  uploadExpression: (id, name, file) => {
    const fd = new FormData();
    fd.append('expression', name);
    fd.append('image', file);
    return req('POST', `/api/characters/${id}/expressions`, fd, true);
  },
  deleteExpression: (id, name) => req('DELETE', `/api/characters/${id}/expressions/${encodeURIComponent(name)}`),
  deleteCharacter: (id) => req('DELETE', `/api/characters/${id}`),

  // 会话
  listConversations: (characterId) => req('GET', `/api/conversations?characterId=${characterId}`),
  createConversation: (characterId, title) => req('POST', '/api/conversations', { character_id: characterId, title }),
  renameConversation: (id, title) => req('PATCH', `/api/conversations/${id}`, { title }),
  getMessages: (convId) => req('GET', `/api/conversations/${convId}/messages`),
  greetings: (characterId) => req('GET', `/api/conversations/greetings/${characterId}`),
  deleteMessage: (convId, msgId) => req('DELETE', `/api/conversations/${convId}/messages/${msgId}`),
  editMessage: (convId, msgId, content) => req('PATCH', `/api/conversations/${convId}/messages/${msgId}`, { content }),
  deleteMessagesAfter: (convId, msgId) => req('DELETE', `/api/conversations/${convId}/messages/${msgId}/after`),
  siblings: (convId, msgId) => req('GET', `/api/conversations/${convId}/messages/${msgId}/siblings`),
  activateMessage: (convId, msgId) => req('POST', `/api/conversations/${convId}/messages/${msgId}/activate`, {}),
  deleteConversation: (id) => req('DELETE', `/api/conversations/${id}`),
  clearConversations: (characterId) => req('DELETE', `/api/conversations/clear/${characterId}`),

  // 记忆
  listMemories: (cid) => req('GET', `/api/memories/${cid}`),
  addMemory: (cid, data) => req('POST', `/api/memories/${cid}`, data),
  editMemory: (cid, id, data) => req('PATCH', `/api/memories/${cid}/${id}`, data),
  deleteMemory: (cid, id) => req('DELETE', `/api/memories/${cid}/${id}`),
  deleteAllMemories: (cid) => req('DELETE', `/api/memories/${cid}/all`),
  pinMemory: (cid, id, pinned) => req('POST', `/api/memories/${cid}/${id}/pin`, { pinned }),

  // 世界书
  listLore: (cid) => req('GET', `/api/lorebook/${cid}`),
  createLore: (cid, data) => req('POST', `/api/lorebook/${cid}`, data),
  updateLore: (cid, id, data) => req('PUT', `/api/lorebook/${cid}/${id}`, data),
  deleteLore: (cid, id) => req('DELETE', `/api/lorebook/${cid}/${id}`),

  // 设置
  getSettings: () => req('GET', '/api/settings'),
  saveSettings: (data) => req('POST', '/api/settings', data),
  testConnection: () => req('POST', '/api/settings/test', {}),
  testEmbedding: () => req('POST', '/api/settings/test-embedding', {}),
  adultPreset: () => req('GET', '/api/settings/adult-preset'),

  // 数据
  dataStats: () => req('GET', '/api/data/stats'),
  exportJsonUrl: () => '/api/data/export.json',
  exportDbUrl: () => '/api/data/db',

  // 用户资料（跨设备同步）
  getProfile: () => req('GET', '/api/profile'),
  saveProfile: (data) => req('POST', '/api/profile', data),

  // 用户人设（Persona）
  listPersonas: () => req('GET', '/api/personas'),
  createPersona: (data) => req('POST', '/api/personas', data),
  updatePersona: (id, data) => req('PUT', `/api/personas/${id}`, data),
  deletePersona: (id) => req('DELETE', `/api/personas/${id}`),

  // 角色卡
  importCards: (files) => {
    const fd = new FormData();
    for (const f of files) fd.append('files', f);
    return req('POST', '/api/cards/import', fd, true);
  },
  exportJsonUrl: (id) => `${base}/api/cards/${id}/export/json`,
  exportPngUrl: (id) => `${base}/api/cards/${id}/export/png`,
  exportMdUrl: (id) => `${base}/api/cards/${id}/export/md`,
  exportTxtUrl: (id) => `${base}/api/cards/${id}/export/txt`,
  exportRawUrl: (id) => `${base}/api/cards/${id}/export/raw`,
  characterRaw: (id) => req('GET', `/api/cards/${id}/export/raw`),

  // AI 角色卡：生成 / 增量修改 / 扩写 / 文本提取 / 一键导入并开始
  aiGenerate: (description, complexity) => req('POST', '/api/card-ai/generate', { description, complexity }),
  aiModify: (payload) => req('POST', '/api/card-ai/modify', payload),
  aiExpand: (payload) => req('POST', '/api/card-ai/expand', payload),
  aiExtract: (text, hint) => req('POST', '/api/card-ai/extract', { text, hint }),
  aiInstant: (raw) => req('POST', '/api/card-ai/instant', { raw }),

  // 图片
  uploadImage: (file) => {
    const fd = new FormData();
    fd.append('image', file);
    return req('POST', '/api/images/upload', fd, true);
  },
  describeImage: (file) => {
    const fd = new FormData();
    fd.append('image', file);
    return req('POST', '/api/images/describe', fd, true);
  },
  generateImage: (characterId, conversationId, prompt, nsfw, size) => req('POST', '/api/images/generate', { character_id: characterId, conversation_id: conversationId, prompt, nsfw, size }),
  listImages: (characterId) => req('GET', `/api/images/list/${characterId}`),
  deleteImage: (characterId, id) => req('DELETE', `/api/images/${characterId}/${id}`),

  // 语音
  uploadAudio: (blob) => {
    const fd = new FormData();
    fd.append('audio', blob);
    return req('POST', '/api/voice/asr', fd, true);
  },
  tts: (text, characterId) => req('POST', '/api/voice/tts', { text, character_id: characterId }),
  listVoices: () => req('GET', '/api/voice/voices'),
  uploadVoice: (blob, name, text) => {
    const fd = new FormData();
    fd.append('audio', blob);
    if (name) fd.append('name', name);
    if (text) fd.append('text', text);
    return req('POST', '/api/voice/voices/upload', fd, true);
  },
  previewVoice: (voice, text) => req('POST', '/api/voice/voices/preview', { voice, text }),

  // 通话
  startCall: (characterId, conversationId) => req('POST', '/api/voice/call/start', { character_id: characterId, conversation_id: conversationId }),
  stopCall: (sessionId) => req('POST', `/api/voice/call/${sessionId}/stop`, {}),
  interruptCall: (sessionId) => req('POST', `/api/voice/call/${sessionId}/interrupt`, {}),
  sendCallAudio: (sessionId, blob, silence) => {
    const fd = new FormData();
    if (blob) fd.append('audio', blob);
    if (silence) fd.append('silence', 'true');
    return req('POST', `/api/voice/call/${sessionId}/audio`, fd, true);
  },
};

export function avatarUrl(avatar) {
  return avatar ? `${base}/api/avatar/${avatar}` : null;
}

export function backgroundUrl(background) {
  return background ? `${base}/api/background/${background}` : null;
}

export function expressionUrl(file) {
  return file ? `${base}/api/expression/${file}` : null;
}

export function imageUrl(file) {
  return file ? `${base}/api/image/${file}` : null;
}

export function audioUrl(file) {
  return file ? `${base}/api/audio/${file}` : null;
}

// 流式聊天：逐 token 回调。支持 AbortSignal（停止生成）与 reset/notice 事件
// （模型拒答时服务端会自动重试，先发 reset 清空已渲染的 token，再发 notice 说明）
export async function chatStream({ conversation_id, character_id, message, regenerate, images, voice, greetingIdx, signal }, handlers = {}) {
  const res = await fetch(base + '/api/conversations/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ conversation_id, character_id, message, regenerate, images, voice, greetingIdx }),
    signal,
  });
  if (!res.ok || !res.body) {
    let msg = '对话请求失败';
    try { const d = await res.json(); if (d.error) msg = d.error; } catch {}
    handlers.onError?.(msg);
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        const line = chunk.trim();
        if (!line.startsWith('data:')) continue;
        let data;
        try { data = JSON.parse(line.slice(5).trim()); } catch { continue; }
        if (data.type === 'token') handlers.onToken?.(data.text);
        else if (data.type === 'conv') handlers.onConv?.(data.id);
        else if (data.type === 'reset') handlers.onReset?.();
        else if (data.type === 'notice') handlers.onNotice?.(data.text);
        else if (data.type === 'done') handlers.onDone?.(data.messages || data.message);
        else if (data.type === 'memory') handlers.onMemory?.(data.count);
        else if (data.type === 'error') handlers.onError?.(data.message);
      }
    }
  } catch (e) {
    if (e?.name !== 'AbortError') throw e;
  }
}

// 通话事件流（SSE）
export async function callEvents(sessionId, handlers = {}) {
  const res = await fetch(base + `/api/voice/call/${sessionId}/events`, { headers: { Accept: 'text/event-stream' } });
  if (!res.ok || !res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const line = chunk.trim();
      if (!line.startsWith('data:')) continue;
      try {
        const data = JSON.parse(line.slice(5).trim());
        if (data.type === 'asr') handlers.onAsr?.(data.text);
        else if (data.type === 'audio') handlers.onAudio?.(data);
        else if (data.type === 'text') handlers.onText?.(data.text);
        else if (data.type === 'done') handlers.onDone?.();
        else if (data.type === 'error') handlers.onError?.(data.message);
      } catch {}
    }
  }
}
