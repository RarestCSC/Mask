// 角色卡解析与导出：兼容 SillyTavern / TavernAI V1、V2、V3（JSON 与 PNG 内嵌）
//
// 设计原则：Mask 只是容器，不制定规则。
// 导入时把「原始卡片对象」整体留存到 rawData，导出时以它为基底再覆盖 Mask 管理的字段，
// 这样 Mask 暂时不认识的字段（第三方 extensions、character_book、character_version、
// 未来的 ccv3 字段等）都能原样往返，不会因为内部转换而被丢弃。
import { readPngMetadata } from './png.js';

// V2/V3 标准里 Mask 认识的字段；其余字段一律留在 rawData 中
const KNOWN_DATA_FIELDS = new Set([
  'name', 'description', 'personality', 'scenario', 'first_mes', 'mes_example',
  'creator_notes', 'system_prompt', 'post_history_instructions', 'alternate_greetings',
  'tags', 'creator', 'character_book', 'extensions', 'talkativeness',
]);

function clone(v) {
  if (v == null || typeof v !== 'object') return v;
  try { return structuredClone(v); } catch { return JSON.parse(JSON.stringify(v)); }
}

// 判断卡片版本：显式 spec 优先，其次看 V2 独有字段。
// 注意 first_mes / mes_example 在 V1 里就已存在，不能作为 V2 判据。
const V2_ONLY_FIELDS = ['alternate_greetings', 'character_book', 'post_history_instructions', 'system_prompt', 'creator_notes', 'extensions'];

export function detectSpec(raw) {
  const spec = raw?.spec;
  if (spec === 'chara_card_v3') return 'v3';
  if (spec === 'chara_card_v2' || spec === 'chara_card_v1') return 'v2';
  // 无 spec 时：带 V2 独有字段的按 V2 处理，否则视为 V1 扁平卡
  const data = raw?.data && typeof raw.data === 'object' ? raw.data : raw;
  if (data && typeof data === 'object' && V2_ONLY_FIELDS.some((f) => f in data)) return 'v2';
  return 'v1';
}

// character_book → Mask 世界书条目（复用现有 lorebook 表，不另起炉灶）
export function normalizeCharacterBook(book) {
  if (!book) return [];
  const entries = Array.isArray(book) ? book : (Array.isArray(book.entries) ? book.entries : []);
  return entries.map((e, i) => {
    const keys = Array.isArray(e.keys) ? e.keys.filter(Boolean).map(String)
      : (e.key != null ? [String(e.key)] : (e.keywords != null ? (Array.isArray(e.keywords) ? e.keywords.map(String) : [String(e.keywords)]) : []));
    return {
      keys,
      content: typeof e.content === 'string' ? e.content : '',
      // constant 条目始终注入；selective 需要命中关键词
      enabled: e.enabled === false ? 0 : 1,
      case_sensitive: e.case_sensitive ? 1 : 0,
      order_idx: Number.isFinite(e.insertion_order) ? e.insertion_order : i,
      depth: Number.isFinite(e.extensions?.depth) ? e.extensions.depth : (Number.isFinite(e.depth) ? e.depth : 3),
      constant: !!e.constant,
    };
  }).filter((e) => e.content);
}

// 常见成人向字段的中文标签，便于直接喂给模型
const ADULT_LABELS = {
  scenario: '成人场景', kinks: '偏好玩法', kinks_limit: '禁止玩法', limits: '边界与禁止',
  consent: '同意与边界', consent_settings: '同意与边界', dynamics: '关系动态',
  progression: '关系进展', content_rules: '内容规则', allowed: '允许内容', forbidden: '禁止内容',
  must_not: '禁止内容', required: '必须包含', tone: '基调', frequency: '频率',
  escalation: '递进方式', boundaries: '边界', rules: '规则', description: '描述',
  nsfw: '成人向', enabled: '启用', notes: '备注', prompt: '补充提示',
};

// 成人向设定：不同生态把这块放在不同位置，统一抽取成可读文本。
// 目的是让它真正参与提示词，而不是作为未知字段躺在 rawData 里不生效。
export function normalizeAdult(data, extensions) {
  const raw = data?.adult ?? extensions?.adult ?? extensions?.sexual_content
    ?? extensions?.nsfw ?? extensions?.erotic ?? null;
  if (raw == null) return null;
  const toText = (v, depth = 0) => {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (Array.isArray(v)) return v.map((x) => toText(x, depth + 1)).filter(Boolean).join('\n');
    if (typeof v === 'object' && depth < 3) {
      return Object.entries(v)
        .filter(([, val]) => val != null && val !== false)
        .map(([k, val]) => {
          const label = ADULT_LABELS[k] || k;
          const text = toText(val, depth + 1);
          if (!text) return '';
          return text.includes('\n') ? `${label}：\n${text}` : `${label}：${text}`;
        })
        .filter(Boolean)
        .join('\n');
    }
    return '';
  };
  const text = toText(raw);
  return text ? { text, json: raw } : null;
}

// 从任意卡片对象（V1 扁平 / V2、V3 {spec,data}）提取内部字段
export function importCardObject(raw) {
  let data = raw;
  if (raw && (raw.spec === 'chara_card_v2' || raw.spec === 'chara_card_v3' || raw.spec === 'chara_card_v1') && raw.data) {
    data = raw.data;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('角色卡内容不是对象');
  const get = (k, fb = '') => (data[k] != null ? data[k] : fb);
  const extensions = data.extensions && typeof data.extensions === 'object' ? data.extensions : {};
  const mask = extensions.mask && typeof extensions.mask === 'object' ? extensions.mask : {};

  let tags = get('tags', []);
  if (typeof tags === 'string') tags = tags.split(',').map((s) => s.trim()).filter(Boolean);
  if (!Array.isArray(tags)) tags = [];

  // 兼容不同来源卡片的字段别名（如 first_message / example_dialogue / talk_rate）
  const first_mes = get('first_mes', '') || get('first_message', '') || get('greeting', '');
  const mes_example = get('mes_example', '') || get('example_dialogue', '') || get('example_conversation', '');
  const talkativeness = typeof data.talkativeness === 'number' ? data.talkativeness
    : (typeof data.talk_rate === 'number' ? data.talk_rate : 0.5);
  const alternate_greetings = Array.isArray(data.alternate_greetings) ? data.alternate_greetings : [];

  return {
    name: get('name', '未命名角色'),
    description: get('description', ''),
    personality: get('personality', ''),
    scenario: get('scenario', ''),
    first_mes,
    mes_example,
    creator: get('creator', ''),
    creator_notes: get('creator_notes', ''),
    tags,
    spec: detectSpec(raw),
    spec_version: raw?.spec_version || data?.spec_version || '',
    talkativeness,
    alternate_greetings,
    system_prompt: get('system_prompt', ''),
    // 此前只在导出时使用、导入从不读取，导致该字段实际恒为空；context.js 一直在消费它
    post_history_instructions: get('post_history_instructions', ''),
    chat_mode: mask.chat_mode || 'bubble',
    rich_ui: !!mask.rich_ui,
    reply_language: mask.reply_language || 'auto',
    // 第三方 extensions 原样保留，不只取 mask.*
    extensions,
    // character_book 转成世界书条目
    character_book: normalizeCharacterBook(data.character_book),
    // 成人向设定：单独抽出，使其能注入提示词
    adult: normalizeAdult(data, extensions),
    // 原始卡片整体留存（含未知字段），导出时作为基底，保证往返无损
    rawData: clone(raw),
  };
}

// 从 PNG 文件读取角色卡（兼容 tEXt 'chara' 或 'ccv2'，base64 JSON）
export function importCardFromPng(buffer) {
  const meta = readPngMetadata(buffer);
  const rawStr = meta['chara'] || meta['ccv2'] || meta['ccv3'];
  if (!rawStr) return null;
  let json;
  try { json = JSON.parse(Buffer.from(rawStr, 'base64').toString('utf8')); }
  catch { try { json = JSON.parse(rawStr); } catch { return null; } }
  const card = importCardObject(json);
  card._avatarBuffer = buffer;
  return card;
}

// 构建标准 V2 卡片对象用于导出。
// 以 rawData 为基底覆盖 Mask 管理的字段，因此：
//   - 未知字段、第三方 extensions、character_version、spec_version 都能保留
//   - 编辑过的可视化字段以当前值为准
export function exportCardObject(char) {
  // raw_card 是数据库列（JSON 字符串），rawData 是导入结果里的内存对象，两种来源都要支持
  const rawSource = char.raw_card ?? char.rawData ?? null;
  const raw = typeof rawSource === 'string'
    ? (() => { try { return JSON.parse(rawSource); } catch { return null; } })()
    : rawSource;
  const isWrapped = raw && typeof raw === 'object' && !Array.isArray(raw)
    && typeof raw.spec === 'string' && raw.data && typeof raw.data === 'object';
  // 基底：原始 data（V2/V3）或原始扁平对象（V1）
  const baseData = (isWrapped ? clone(raw.data) : (raw ? clone(raw) : {}));
  const baseExtensions = baseData.extensions && typeof baseData.extensions === 'object' ? baseData.extensions : {};

  const managed = {
    name: char.name,
    description: char.description || '',
    personality: char.personality || '',
    scenario: char.scenario || '',
    first_mes: char.first_mes || '',
    mes_example: char.mes_example || '',
    creator_notes: char.creator_notes || '',
    system_prompt: char.system_prompt || '',
    post_history_instructions: char.post_history_instructions || '',
    tags: Array.isArray(char.tags) ? char.tags : [],
    creator: char.creator || '',
    alternate_greetings: Array.isArray(char.alternate_greetings) ? char.alternate_greetings : [],
  };

  // character_book 若已有原始数据则原样保留（世界书以 lorebook 表为准，不在导出时覆盖）
  if (baseData.character_book === undefined && Array.isArray(char.character_book) && char.character_book.length) {
    managed.character_book = char.character_book;
  }

  const extensions = {
    ...baseExtensions,
    mask: { ...(baseExtensions.mask || {}), chat_mode: char.chat_mode || 'bubble', rich_ui: !!char.rich_ui, reply_language: char.reply_language || 'auto' },
  };

  const data = { ...baseData, ...managed, extensions };

  // V1 来源的卡片保持 V1 扁平结构导出，避免强行套一层 spec/data
  if (char.spec === 'v1' && !isWrapped) {
    const { spec, spec_version, ...flat } = data;
    return flat;
  }
  return {
    spec: char.spec === 'v3' ? 'chara_card_v3' : 'chara_card_v2',
    spec_version: char.spec_version || (char.spec === 'v3' ? '3.0' : '2.0'),
    data,
  };
}
