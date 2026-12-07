// Embedding 适配层：OpenAI 兼容 + Gemini
import { getSetting } from './db.js';
import { getRuntimeConfig } from './llm.js';

export async function getEmbedding(text) {
  const cfg = getRuntimeConfig();
  const embProvider = cfg.embProvider || cfg.provider;
  const base = (cfg.embBaseUrl || cfg.baseUrl || '').replace(/\/$/, '');
  const key = cfg.embApiKey || cfg.apiKey;
  const model = cfg.embModel || 'text-embedding-3-small';
  if (!key) return null; // 未配置则退化为仅关键词检索

  if (embProvider === 'openai') {
    const res = await fetch(`${base}/embeddings`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: text, model }),
    });
    if (!res.ok) throw new Error(`Embedding 错误 ${res.status}: ${await res.text()}`);
    const data = await res.json();
    return data.data?.[0]?.embedding || null;
  } else if (embProvider === 'gemini') {
    const url = `${base}/models/${model}:embedContent?key=${key}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: { parts: [{ text }] } }),
    });
    if (!res.ok) throw new Error(`Embedding 错误 ${res.status}: ${await res.text()}`);
    const data = await res.json();
    return data.embedding?.values || null;
  }
  return null;
}

// 余弦相似度
export function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}
