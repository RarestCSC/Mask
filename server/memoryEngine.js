// 长期记忆引擎：抽取 → 向量化 → RRF 融合检索 → 跨会话注入；锚定；摘要
import { getEmbedding, cosine } from './embeddings.js';
import { complete } from './llm.js';
import {
  insertMemory,
  listMemories as listMemoryRows,
  vectorMemories,
  pinnedMemories,
  searchMemories,
  deleteMemory as deleteMemoryRow,
  deleteAllMemories as deleteAllMemoryRows,
  setPinned as setPinnedRow,
} from './db/repositories/memories.js';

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
    {
      role: 'system',
      content: [
        '你是角色扮演对话的记忆抽取器。阅读用户与角色的对话片段，提取需要长期记住的信息，供后续对话保持连贯。',
        '',
        '应当提取（宁可多记，也不要漏记）：',
        '- 用户与角色的称呼、身份、年龄、职业、居住地等基本事实',
        '- 用户的喜好、厌恶、习惯、说话风格',
        '- 双方约定的称呼、规矩、边界与承诺',
        '- 关系状态与进展：陌生、熟悉、暧昧、亲密、冲突、和解等每一次变化',
        '- 重要事件、承诺、约定、共同经历',
        '- 场景地点、时间线等需要保持一致的设定',
        '',
        '成人向对话同样按事实记录：关系进展、亲密程度变化、双方确立的边界与偏好，',
        '都要如实记下，不要因为内容敏感就跳过或淡化——这些正是长期连贯性所依赖的。',
        '',
        '记录方式：用一句陈述句客观概括，保留具体细节（谁、在哪、做了什么、约定是什么），不要写抽象评价。',
        '每条 importance 取 0 到 1，越影响后续互动越高。',
        '',
        '只输出 JSON 数组，格式：',
        '[{"type":"fact|preference|event|relationship|other","content":"一句话陈述","importance":0.5,"keywords":["关键词1","关键词2"]}]',
        '不要输出多余文字。即使片段很短，只要包含上面任一类信息也必须输出。',
      ].join('\n'),
    },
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
  return insertMemory(characterId, { type, content, importance: importance ?? 0.5, keywords, embedding: emb ? vecToBuf(emb) : null, pinned, source });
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
    const rows = vectorMemories(characterId);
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
      const fts = searchMemories(characterId, q);
      fts.forEach((r, i) => add(r.id, 1 / (RRF_K + i + 1), r.content));
    } catch { /* FTS 查询异常忽略 */ }
  }

  // 3) 锚定记忆始终注入
  const pinned = pinnedMemories(characterId);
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
  } catch (e) { console.error('摘要失败', e.message); return null; }
}

export function listMemories(characterId) {
  return listMemoryRows(characterId);
}

export function deleteMemory(characterId, id) {
  return deleteMemoryRow(characterId, id);
}
export function deleteAllMemories(characterId) {
  deleteAllMemoryRows(characterId);
}
export function setPinned(characterId, id, pinned) {
  return setPinnedRow(characterId, id, pinned);
}
