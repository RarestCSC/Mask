import { getCharacter } from '../db/repositories/characters.js';
import { activeLore } from '../db/repositories/lorebook.js';

export function getChar(id) {
  const r = getCharacter(id);
  return r ? { ...r, tags: JSON.parse(r.tags || '[]') } : null;
}

export function matchLorebook(characterId, text) {
  const entries = activeLore(characterId);
  const hits = [];
  for (const entry of entries) {
    const source = entry.case_sensitive ? (text || '') : (text || '').toLowerCase();
    const keys = JSON.parse(entry.keys || '[]');
    if (keys.some((key) => typeof key === 'string' && key.length > 0 && source.includes(entry.case_sensitive ? key : key.toLowerCase()))) {
      hits.push(entry);
    }
  }
  hits.sort((a, b) => a.order_idx - b.order_idx);
  return hits.map((entry) => entry.content);
}

export function buildSystem(char, memories, lore, summary) {
  // 行为规则放在角色设定之前，确保对话模式优先于导入的角色卡。
  let sys = '';
  if (char.reply_language === 'zh') sys += '【回复语言】请始终使用简体中文回复。即使角色卡原文是英文，也要保留角色设定但用简体中文表达。';
  if (char.reply_language === 'en') sys += '【Reply language】Always reply in English unless the user explicitly asks for another language.';
  sys += `\n【角色身份】以 ${char.name} 的设定参与互动，根据用户输入、场景和角色卡决定回应形式。`;
  sys += `\n【互动边界】保留用户对自身行动的决定权；尊重已有对话历史和场景连续性。`;
  if (char.nsfw) {
    sys += `\n【NSFW 允许】此角色已开启 NSFW。你可以在角色扮演中描述成人、色情、暴力、血腥或其他敏感内容，但需符合角色设定与场景逻辑，保持叙事质量。`;
  } else {
    sys += `\n【NSFW 禁止】此角色未开启 NSFW。你必须保持内容安全，禁止描写成人、色情、暴力、血腥或其他敏感内容。`;
  }
  sys += `\n\n以下是你的角色设定，请据此塑造性格与语气（不要跳出角色，也不要声明自己是 AI）：`;
  sys += `\n你是 ${char.name}。${char.description ? '\n' + char.description : ''}`;
  if (char.personality) sys += `\n性格：${char.personality}`;
  if (char.scenario) sys += `\n当前场景：${char.scenario}`;
  if (char.mes_example) sys += `\n示例对话（只用于学习语气，不要复述）：\n${char.mes_example}`;
  if (char.system_prompt) sys += `\n\n【角色卡系统提示】\n${char.system_prompt}`;
  if (char.post_history_instructions) sys += `\n\n【历史之后的指令】\n${char.post_history_instructions}`;
  if (!char.chat_mode || char.chat_mode === 'bubble') sys += '\n\n【回复排版】像自然聊天一样回应用户，使用完整语义段落，不要为了适应聊天气泡而把一句话拆成很多行。';
  if (char.chat_mode === 'story') sys += '\n\n【回复排版】允许使用动作、环境和对白混合的叙事段落；段落按语义自然分隔，不要机械逐句换行。';
  if (char.chat_mode === 'novel') sys += '\n\n【回复排版】允许较长的小说式段落和场景推进；只在视角、时间或场景真正变化时换段。';
  if (char.chat_mode === 'immersive') sys += '\n\n【回复排版】以角色视角自然推动当前剧情，允许对白、动作与场景描写；按语义分段，不要把一句话拆成许多短消息。';
  if (char.rich_ui) {
    sys += `\n\n【表现方式】当前角色启用了沉浸式表现。可以自然使用 Emoji；需要展示状态时使用 [status]...[/status]，需要展示数值进度时使用 [progress label="名称" value="当前" max="最大"]，不要为了格式强行添加，也不要把这些标签写进人设叙述。`;
  }
  let expressions = {};
  try { expressions = JSON.parse(char.expression_images || '{}'); } catch {}
  const available = Object.keys(expressions);
  if (available.length) sys += `\n【表情立绘】当情绪明显变化时，可在回复中使用 [expression=表情名] 切换立绘。已配置：${available.join('、')}。不要输出未配置的名字。`;
  sys += `\n若对话历史中存在你的开场白，请把它当作你已经说过的话，基于它继续与用户互动。`;
  if (summary) sys += `\n\n【对话摘要】\n${summary}`;
  if (memories.length) sys += `\n\n【长期记忆（关于用户与你的过往）】\n- ${memories.join('\n- ')}`;
  if (lore.length) sys += `\n\n【世界设定（背景知识）】\n${lore.join('\n')}`;
  return sys;
}
