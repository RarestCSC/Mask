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
  deleteCharacter: (id) => req('DELETE', `/api/characters/${id}`),

  // 会话
  listConversations: (characterId) => req('GET', `/api/conversations?characterId=${characterId}`),
  createConversation: (characterId) => req('POST', '/api/conversations', { character_id: characterId }),
  getMessages: (convId) => req('GET', `/api/conversations/${convId}/messages`),
  deleteConversation: (id) => req('DELETE', `/api/conversations/${id}`),
  clearConversations: (characterId) => req('DELETE', `/api/conversations/clear/${characterId}`),

  // 记忆
  listMemories: (cid) => req('GET', `/api/memories/${cid}`),
  addMemory: (cid, data) => req('POST', `/api/memories/${cid}`, data),
  deleteMemory: (cid, id) => req('DELETE', `/api/memories/${cid}/${id}`),
  deleteAllMemories: (cid) => req('DELETE', `/api/memories/${cid}/all`),
  pinMemory: (id, pinned) => req('POST', `/api/memories/${id}/pin`, { pinned }),

  // 世界书
  listLore: (cid) => req('GET', `/api/lorebook/${cid}`),
  createLore: (cid, data) => req('POST', `/api/lorebook/${cid}`, data),
  updateLore: (cid, id, data) => req('PUT', `/api/lorebook/${cid}/${id}`, data),
  deleteLore: (cid, id) => req('DELETE', `/api/lorebook/${cid}/${id}`),

  // 设置
  getSettings: () => req('GET', '/api/settings'),
  saveSettings: (data) => req('POST', '/api/settings', data),

  // 用户资料（跨设备同步）
  getProfile: () => req('GET', '/api/profile'),
  saveProfile: (data) => req('POST', '/api/profile', data),

  // 角色卡
  importCards: (files) => {
    const fd = new FormData();
    for (const f of files) fd.append('files', f);
    return req('POST', '/api/cards/import', fd, true);
  },
  exportJsonUrl: (id) => `${base}/api/cards/${id}/export/json`,
  exportPngUrl: (id) => `${base}/api/cards/${id}/export/png`,
};

export function avatarUrl(avatar) {
  return avatar ? `${base}/api/avatar/${avatar}` : null;
}

// 流式聊天：逐 token 回调
export async function chatStream({ conversation_id, character_id, message, regenerate }, handlers = {}) {
  const res = await fetch(base + '/api/conversations/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ conversation_id, character_id, message, regenerate }),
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
      const data = JSON.parse(line.slice(5).trim());
      if (data.type === 'token') handlers.onToken?.(data.text);
      else if (data.type === 'conv') handlers.onConv?.(data.id);
      else if (data.type === 'done') handlers.onDone?.(data.messages || data.message);
      else if (data.type === 'memory') handlers.onMemory?.(data.count);
      else if (data.type === 'error') handlers.onError?.(data.message);
    }
  }
}
