// 长期记忆引擎：抽取 → 向量化 → RRF 融合检索 → 跨会话注入；锚定；摘要
import crypto from 'node:crypto';
import db from './db.js';
import { getEmbedding, cosine } from './embeddings.js';
import { complete, getModelConfig } from './llm.js';

const RRF_K = 60;

function bufToVec(buf) {
  if (!buf) return null;
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  return new Float32Array(b.buffer, b.byteOffset, b.length / 4);
}
function vecToBuf(arr) {
  return Buffer.from(new Float32Array(arr).buffer);
}

// 从最近对话文本中自动抽取记忆
export async function extractMemories(characterId, transcript) {
  const prompt = [
    { role: 'system', content: '你是记忆抽取器。阅读用户与角色的对话片段，提取值得长期记住的信息（关于用户或角色的事实、偏好、重要事件、人物关系等）。只输出 JSON，格式：[{"type":"fact|preference|event|relationship|other","content":"一句话陈述","importance":0到1的数字,"keywords":["关键词1","关键词2"]}]。不要输出多余文字。若无值得记忆的内容，输出 []。' },
    { role: 'user', content: transcript },
  ];
  try {
    const text = await complete({ messages: prompt, json: true, temperature: 0.2, maxTokens: 1024 });
    const items = JSON.parse(text.replace(/```json|```/g, '').trim());
    if (!Array.isArray(items)) return 0;
    let n = 0;
    for (const it of items) {
      if (!it || !it.content) continue;
      const keywords = Array.isArray(it.keywords) ? it.keywords.map(String).slice(0, 12) : [];
      await storeMemory(characterId, {
        type: it.type || 'other',
        content: String(it.content),
        importance: typeof it.importance === 'number' ? Math.max(0, Math.min(1, it.importance)) : 0.5,
        keywords,
        source: 'auto',
        pinned: 0,
      });
      n++;
    }
    return n;
  } catch (e) {
    console.error('记忆抽取失败:', e.message);
    return 0;
  }
}

export async function storeMemory(characterId, { type, content, importance, keywords, source = 'manual', pinned = 0 }) {
  const emb = await getEmbedding(`${content} ${(keywords || []).join(' ')}`).catch(() => null);
  const kw = JSON.stringify(keywords || []);
  const info = db.prepare('INSERT INTO memories(character_id,type,content,importance,keywords,embedding,pinned,source,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(characterId, type, content, importance ?? 0.5, kw, emb ? vecToBuf(emb) : null, pinned ? 1 : 0, source, Date.now());
  const id = info.lastInsertRowid;
  try {
    db.prepare('INSERT INTO memories_fts(rowid, content, keywords) VALUES(?,?,?)').run(id, content, (keywords || []).join(' '));
  } catch (e) { console.error('FTS 写入失败', e.message); }
  return id;
}

// 向量 + 关键词 RRF 融合检索
export async function retrieveMemories(characterId, query, { limit = 8 } = {}) {
  const results = new Map(); // id -> {score, content}
  const add = (id, score, content) => {
    const cur = results.get(id) || { score: 0, content };
    cur.score += score;
    results.set(id, cur);
  };

  // 1) 向量检索
  const qEmb = query ? await getEmbedding(query).catch(() => null) : null;
  if (qEmb) {
    const rows = db.prepare('SELECT id,content,embedding FROM memories WHERE character_id=? AND pinned=0').all(characterId);
    const scored = [];
    for (const r of rows) {
      const v = bufToVec(r.embedding);
      if (!v) continue;
      scored.push({ id: r.id, s: cosine(qEmb, v) });
    }
    scored.sort((a, b) => b.s - a.s);
    scored.slice(0, 20).forEach((r, i) => add(r.id, 1 / (RRF_K + i + 1), r.content));
  }

  // 2) 关键词检索（FTS5）
  if (query) {
    try {
      const q = `"${query.replace(/"/g, '')}"`;
      const fts = db.prepare('SELECT rowid FROM memories_fts WHERE memories_fts MATCH ? ORDER BY rank LIMIT 20').all(q);
      fts.forEach((r, i) => add(r.rowid, 1 / (RRF_K + i + 1)));
    } catch { /* FTS 查询异常忽略 */ }
  }

  // 3) 锚定记忆始终注入
  const pinned = db.prepare('SELECT id,content FROM memories WHERE character_id=? AND pinned=1').all(characterId);
  for (const p of pinned) results.set(p.id, { score: 1e9, content: p.content });

  const ranked = [...results.values()].sort((a, b) => b.score - a.score).slice(0, limit);
  return ranked.map((r) => r.content);
}

// 对话摘要（上下文压缩）
export async function summarize(messages, prevSummary) {
  const convo = messages.map((m) => `${m.role === 'user' ? '用户' : '角色'}: ${m.content}`).join('\n');
  const sys = prevSummary
    ? `你是对话摘要器。以下是之前的摘要：\n${prevSummary}\n请结合新对话，输出一份整合后的简明摘要（保留关键事实、偏好、事件、关系），不要遗漏旧摘要中的要点。`
    : '你是对话摘要器。请将对话压缩为一份简明摘要，保留关键事实、用户偏好、重要事件与人物关系。只输出摘要，不要多余文字。';
  try {
    return await complete({ messages: [{ role: 'system', content: sys }, { role: 'user', content: convo }], temperature: 0.3, maxTokens: 1024 });
  } catch (e) { console.error('摘要失败', e.message); return prevSummary || ''; }
}

export function listMemories(characterId) {
  return db.prepare('SELECT id,type,content,importance,keywords,pinned,source,created_at FROM memories WHERE character_id=? ORDER BY pinned DESC, importance DESC, created_at DESC').all(characterId)
    .map((r) => ({ ...r, keywords: JSON.parse(r.keywords || '[]') }));
}

export function deleteMemory(id) {
  db.prepare('DELETE FROM memories WHERE id=?').run(id);
  try { db.prepare('DELETE FROM memories_fts WHERE rowid=?').run(id); } catch {}
}
export function deleteAllMemories(characterId) {
  // 先清理 FTS 索引（此时主表行仍在，子查询才能取到 id），再删主表，
  // 否则先删主表会导致子查询查不到任何行、FTS 残留孤儿索引。
  try {
    db.prepare('DELETE FROM memories_fts WHERE rowid IN (SELECT id FROM memories WHERE character_id=?)').run(characterId);
  } catch (e) { console.error('FTS 清理失败', e.message); }
  db.prepare('DELETE FROM memories WHERE character_id=?').run(characterId);
}
export function setPinned(id, pinned) {
  db.prepare('UPDATE memories SET pinned=? WHERE id=?').run(pinned ? 1 : 0, id);
}
