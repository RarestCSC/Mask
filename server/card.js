// 角色卡解析与导出：兼容 SillyTavern / TavernAI V1、V2（JSON 与 PNG 内嵌）
import { readPngMetadata } from './png.js';

// 从任意卡片对象（V1 扁平 / V2、V3 {spec,data}）提取内部字段
export function importCardObject(raw) {
  let data = raw;
  if (raw && (raw.spec === 'chara_card_v2' || raw.spec === 'chara_card_v3') && raw.data) data = raw.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('角色卡内容不是对象');
  const get = (k, fb = '') => (data[k] != null ? data[k] : fb);
  const mask = data.extensions?.mask || {};

  let tags = get('tags', []);
  if (typeof tags === 'string') tags = tags.split(',').map((s) => s.trim()).filter(Boolean);
  if (!Array.isArray(tags)) tags = [];

  // 兼容不同来源卡片的字段别名（如 first_message / example_dialogue / talk_rate）
  const first_mes = get('first_mes', '') || get('first_message', '') || get('greeting', '');
  const mes_example = get('mes_example', '') || get('example_dialogue', '') || get('example_conversation', '');
  const talkativeness = typeof data.talkativeness === 'number' ? data.talkativeness
    : (typeof data.talk_rate === 'number' ? data.talk_rate : 0.5);

  return {
    name: get('name', '未命名角色'),
    description: get('description', ''),
    personality: get('personality', ''),
    scenario: get('scenario', ''),
    first_mes,
    mes_example,
    creator: get('creator', ''),
    tags,
    spec: (raw?.spec === 'chara_card_v2' || raw?.spec === 'chara_card_v3') ? 'v2' : 'v1',
    talkativeness,
    alternate_greetings: Array.isArray(get('alternate_greetings', [])) ? get('alternate_greetings', []) : [],
    system_prompt: get('system_prompt', ''),
    chat_mode: mask.chat_mode || 'bubble',
    rich_ui: !!mask.rich_ui,
    reply_language: mask.reply_language || 'auto',
  };
}

// 从 PNG 文件读取角色卡（兼容 tEXt 'chara' 或 'ccv2'，base64 JSON）
export function importCardFromPng(buffer) {
  const meta = readPngMetadata(buffer);
  const rawStr = meta['chara'] || meta['ccv2'];
  if (!rawStr) return null;
  let json;
  try { json = JSON.parse(Buffer.from(rawStr, 'base64').toString('utf8')); }
  catch { try { json = JSON.parse(rawStr); } catch { return null; } }
  const card = importCardObject(json);
  card._avatarBuffer = buffer;
  return card;
}

// 构建标准 V2 卡片对象用于导出
export function exportCardObject(char) {
  const tags = Array.isArray(char.tags) ? char.tags : [];
  return {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: char.name,
      description: char.description || '',
      personality: char.personality || '',
      scenario: char.scenario || '',
      first_mes: char.first_mes || '',
      mes_example: char.mes_example || '',
      creator_notes: '',
       system_prompt: char.system_prompt || '',
       post_history_instructions: char.post_history_instructions || '',
      tags,
      creator: char.creator || '',
      character_version: '1.0',
      alternate_greetings: Array.isArray(char.alternate_greetings) ? char.alternate_greetings : [],
       extensions: { mask: { chat_mode: char.chat_mode || 'bubble', rich_ui: !!char.rich_ui, reply_language: char.reply_language || 'auto' } },
    },
  };
}
