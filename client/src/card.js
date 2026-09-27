// 手机端粘贴角色卡 JSON 的轻量解析器，与服务端 V1/V2/V3 字段兼容。
export function parseCharacterCardText(input) {
  const text = String(input || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  if (!text) throw new Error('请先粘贴角色卡 JSON');
  let raw;
  try { raw = JSON.parse(text); } catch { throw new Error('JSON 格式无效，请复制完整的角色卡内容'); }
  const data = raw?.data && (typeof raw.data === 'object') ? raw.data : raw;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('没有识别到角色卡对象');
  if (!data.name && !data.名称 && !data.character_name && !data.description && !data.描述) throw new Error('没有识别到角色名称或描述，请粘贴完整角色卡');
  const list = (value) => Array.isArray(value) ? value.map(String).filter(Boolean) : String(value || '').split(',').map((s) => s.trim()).filter(Boolean);
  return {
    name: data.name || data.名称 || data.character_name || '未命名角色',
    description: data.description || data.描述 || data.背景 || '',
    personality: data.personality || data.性格 || '',
    scenario: data.scenario || data.场景 || '',
    first_mes: data.first_mes || data.first_message || data.greeting || data.开场白 || '',
    mes_example: data.mes_example || data.example_dialogue || data.example_conversation || '',
    creator: data.creator || '',
    tags: list(data.tags || data.标签).join(', '),
    talkativeness: typeof data.talkativeness === 'number' ? data.talkativeness : (typeof data.talk_rate === 'number' ? data.talk_rate : 0.5),
    system_prompt: data.system_prompt || '',
    post_history_instructions: data.post_history_instructions || '',
    alternate_greetings: Array.isArray(data.alternate_greetings) ? data.alternate_greetings : [],
    chat_mode: ['bubble', 'story', 'novel', 'immersive'].includes(data.extensions?.mask?.chat_mode) ? data.extensions.mask.chat_mode : 'bubble',
    rich_ui: !!data.extensions?.mask?.rich_ui,
    reply_language: data.extensions?.mask?.reply_language || 'auto',
  };
}
