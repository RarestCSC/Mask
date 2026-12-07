// 角色卡文本格式解析：JSON / YAML / Markdown front-matter / 自由文本
// 自由文本不直接报错，而是标记为需要 AI 整理（见 routes/cards.js 的处理）。
import YAML from 'yaml';
import { importCardObject } from './card.js';

export function isImageFile(name = '', mime = '') {
  return mime?.startsWith('image/') || /\.(png|webp|jpeg|jpg|gif)$/i.test(name);
}

export function isTextFile(name = '') {
  return /\.(txt|md|markdown|ya?ml|json|csv)$/i.test(name);
}

// 剥离 Markdown front-matter，返回 { meta, body }
export function splitFrontMatter(text) {
  const m = /^\uFEFF?\s*---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return { meta: null, body: text };
  return { meta: m[1], body: m[2] };
}

function looksLikeCard(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const data = obj.data && typeof obj.data === 'object' ? obj.data : obj;
  return !!(data.name || data.名称 || data.character_name || data.description || data.描述
    || data.personality || data.性格 || data.first_mes || data.开场白);
}

// 把任意文本解析成卡片；无法识别时返回 { needsAI: true, text }
export function parseCardText(text, filename = '') {
  const src = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!src) return { needsAI: true, text: '', reason: '文件是空的' };

  // 1) JSON
  if (src.startsWith('{') || src.startsWith('[')) {
    try {
      const json = JSON.parse(src);
      if (Array.isArray(json)) return { batch: json.map((x) => importCardObject(x)) };
      return { card: importCardObject(json) };
    } catch {
      return { needsAI: true, text: src, reason: 'JSON 格式异常' };
    }
  }

  // 2) Markdown front-matter
  const { meta, body } = splitFrontMatter(src);
  if (meta) {
    let metaObj = null;
    try { metaObj = YAML.parse(meta); } catch { /* 交给下方按正文处理 */ }
    const fromBody = parseMarkdownCard(body);
    if (looksLikeCard(metaObj)) {
      // front-matter 与正文小标题常常各写一半（front-matter 只放 name，
      // 正文放描述/性格/场景），必须合并而不是二选一，否则会丢掉正文内容。
      return { card: importCardObject(fromBody ? { ...fromBody, ...metaObj } : metaObj) };
    }
    if (fromBody) return { card: fromBody };
    return { needsAI: true, text: src, reason: 'front-matter 不含角色卡字段' };
  }

  // 3) 纯 YAML
  if (/\.ya?ml$/i.test(filename)) {
    try {
      const obj = YAML.parse(src);
      if (looksLikeCard(obj)) return { card: importCardObject(obj) };
      return { needsAI: true, text: src, reason: 'YAML 中未找到角色卡字段' };
    } catch (e) {
      return { needsAI: true, text: src, reason: 'YAML 解析失败：' + e.message };
    }
  }

  // 4) Markdown 整篇是角色设定：尝试按常见小标题切字段
  const md = parseMarkdownCard(body);
  if (md) return { card: md };

  return { needsAI: true, text: src, reason: '未能识别标准角色卡格式' };
}

// Markdown 小标题 → 字段。兼容社区里常见的写法
const MD_FIELDS = [
  [/(?:^|\n)#{1,4}\s*\[?(?:名称|姓名|name)\]?/i, 'name'],
  [/(?:^|\n)#{1,4}\s*\[?(?:描述|简介|背景|description)\]?/i, 'description'],
  [/(?:^|\n)#{1,4}\s*\[?(?:性格|personality)\]?/i, 'personality'],
  [/(?:^|\n)#{1,4}\s*\[?(?:场景|scenario|情境)\]?/i, 'scenario'],
  [/(?:^|\n)#{1,4}\s*\[?(?:开场白|first[ _]?mes|开场)\]?/i, 'first_mes'],
  [/(?:^|\n)#{1,4}\s*\[?(?:示例对话|对话示例|mes[ _]?example)\]?/i, 'mes_example'],
  [/(?:^|\n)#{1,4}\s*\[?(?:系统提示|system[ _]?prompt)\]?/i, 'system_prompt'],
  [/(?:^|\n)#{1,4}\s*\[?(?:标签|tags)\]?/i, 'tags'],
];

function parseMarkdownCard(md) {
  const text = String(md || '').replace(/\r/g, '');
  if (!/^#{1,4}\s*\S/m.test(text) && !/^【.+】$/m.test(text)) return null;
  const obj = {};
  const found = [];
  for (const [re, field] of MD_FIELDS) found.push([re, field]);
  // 按标题出现顺序切分
  const positions = [];
  for (const [re, field] of found) {
    const m = re.exec(text);
    if (m) positions.push({ index: m.index, field, length: m[0].length });
  }
  if (positions.length < 2) return null; // 至少两个字段才认为这是角色卡
  positions.sort((a, b) => a.index - b.index);
  for (let i = 0; i < positions.length; i++) {
    const start = positions[i].index + positions[i].length;
    const end = i + 1 < positions.length ? positions[i + 1].index : text.length;
    const value = text.slice(start, end).trim();
    if (value) obj[positions[i].field] = value;
  }
  // 去掉值里残留的 markdown 标题线
  for (const k of Object.keys(obj)) obj[k] = obj[k].replace(/^[-=]+\s*$/gm, '').trim();
  // 常见写法是用「# 角色名」当标题。缺 name 时用它补上，
  // 否则整份正文会因为没有 name 而被整体丢弃。
  if (!obj.name) {
    const h1 = /^#\s+(.+)$/m.exec(text);
    if (h1) obj.name = h1[1].trim();
  }
  if (!obj.name) return null;
  return importCardObject(obj);
}
