import { getCharacter } from '../db/repositories/characters.js';
import { activeLore } from '../db/repositories/lorebook.js';
import { normalizeAdult } from '../card.js';
import { buildAdultStylePrompt, normalizeAdultStyle } from '../adultStyle.js';
import { applyMacros } from './macros.js';

export function getChar(id) {
  const r = getCharacter(id);
  return r ? { ...r, tags: JSON.parse(r.tags || '[]') } : null;
}

// 关键词匹配：除整词外，还尝试关键词前缀。
// 卡片作者常把触发词写成「苏眠的画」这类复合词，用户只说「苏眠」时整词匹配会漏触发。
function keyMatches(source, key) {
  if (!key) return false;
  if (source.includes(key)) return true;
  if (key.length >= 3 && source.includes(key.slice(0, 3))) return true;
  if (key.length >= 4 && source.includes(key.slice(0, 2))) return true;
  return false;
}

export function matchLorebook(characterId, text) {
  const entries = activeLore(characterId);
  const hits = [];
  const lower = (text || '').toLowerCase();
  for (const entry of entries) {
    // 常驻条目：不看关键词，始终注入（此前 constant 在导入时就被丢掉了）
    if (entry.constant) { hits.push(entry); continue; }
    const source = entry.case_sensitive ? (text || '') : lower;
    const keys = JSON.parse(entry.keys || '[]');
    const primaryHit = keys.some((key) => typeof key === 'string' && key.length > 0
      && keyMatches(source, entry.case_sensitive ? key : key.toLowerCase()));
    if (!primaryHit) continue;
    // 次级关键词：配置了就必须同时命中其一
    let secondary = [];
    try { secondary = JSON.parse(entry.secondary_keys || '[]'); } catch { secondary = []; }
    if (Array.isArray(secondary) && secondary.length) {
      const ok = secondary.some((key) => typeof key === 'string' && key.length > 0
        && keyMatches(source, entry.case_sensitive ? key : key.toLowerCase()));
      if (!ok) continue;
    }
    // 触发概率
    const chance = Number.isFinite(entry.probability) ? entry.probability : 100;
    if (chance < 100 && Math.random() * 100 > chance) continue;
    hits.push(entry);
  }
  hits.sort((a, b) => (b.constant ? 1 : 0) - (a.constant ? 1 : 0) || a.order_idx - b.order_idx);
  return hits.map((entry) => entry.content);
}

// 用户在当前轮明确表示同意/要求推进时，避免角色卡里的“加钟三次/继续铺垫”
// 把已经明确的同意拖成重复询问。只覆盖节奏门槛，不覆盖未成年、拒绝、伤害或第三方边界。
// 中英双语：英文卡（reply_language=en）以前永远命中不了这套规则，会一直重复铺垫。
const CONSENT_PATTERNS = [
  /明确同意|同意(?:露骨|继续|亲密|成人)|允许(?:露骨|继续|亲密|成人)|可以(?:露骨|继续|开始)/i,
  /直接开始|不要(?:再)?铺垫|别(?:再)?铺垫|不要(?:再)?拖(?:了|延)|别拖了|进入(?:成人|露骨)剧情|继续露骨/i,
  // 场景中常见的口语推进信号（不算新的"同意"，只是"别停"）
  /继续|别停|不要停|接着|往下|再来|快点|用力|再深|还要|想要你|要你/i,
  /\b(?:go on|keep going|don'?t stop|do it|more|harder|faster|yes|continue|deeper|i want you|take me)\b/i,
];

function hasDirectAdultConsent(text = '') {
  if (!text) return false;
  return CONSENT_PATTERNS.some((re) => re.test(text));
}

// 解析角色卡里的成人向设定。导入时已单独存进 characters.adult 列；
// 对旧卡片（只有 raw_card）再从原始 JSON 里兜底取一次。
function adultSettingsOf(char) {
  if (!char) return null;
  if (char.adult) {
    const v = typeof char.adult === 'string' ? (() => { try { return JSON.parse(char.adult); } catch { return String(char.adult); } })() : char.adult;
    if (typeof v === 'string') return { text: v };
    if (v && v.text) return v;
    return normalizeAdult({ adult: v }, {});
  }
  if (!char.raw_card) return null;
  try {
    const parsed = typeof char.raw_card === 'string' ? JSON.parse(char.raw_card) : char.raw_card;
    const data = parsed?.data && typeof parsed.data === 'object' ? parsed.data : parsed;
    if (!data) return null;
    return normalizeAdult(data, data.extensions || {});
  } catch { return null; }
}

export function buildSystem(char, memories, lore, summary, userText = '', adultStyle = null, persona = null, opts = {}) {
  // 卡片里的 {{char}} / {{user}} 先按当前身份展开，否则模型看到的是占位符
  const userName = persona?.name || '';
  const m = (text) => applyMacros(text, { charName: char.name, userName: userName || '你' });
  // 全局回复字数上限：直接在提示词里说清楚，比事后截断自然得多
  const maxChars = Number(opts?.maxChars) || 0;
  // 行为规则放在角色设定之前，确保对话模式优先于导入的角色卡。
  let sys = '';
  if (char.reply_language === 'zh') sys += '【回复语言】请始终使用简体中文回复。即使角色卡原文是英文，也要保留角色设定但用简体中文表达。';
  if (char.reply_language === 'en') sys += '【Reply language】Always reply in English unless the user explicitly asks for another language.';
  sys += `\n【角色身份】以 ${char.name} 的设定参与互动，根据用户输入、场景和角色卡决定回应形式。`;
  sys += `\n【互动边界】保留用户对自身行动的决定权；尊重已有对话历史和场景连续性。`;
  if (maxChars > 0) {
    sys += `\n【篇幅】每次回复控制在 ${maxChars} 字以内（含标点），通常 1~3 短段就够；优先写动作、对白和一个具体的感官细节，不要长篇独白或大段环境铺陈。宁可短而具体，也不要用形容词凑长度。`;
  }
  // 用户人设：完全可选。角色卡已经写明关系时（例如"你是我的女朋友"），
  // 这里什么都不加，模型自然会把用户当成对应的人；只有用户真的填了才注入。
  if (persona && (persona.name || persona.description)) {
    sys += `\n【你的对话对象】${persona.name || '用户'}（由用户自己设定，属于既定事实）`;
    if (persona.pronouns) sys += `\n- 称呼/代词：${persona.pronouns}`;
    if (persona.description) sys += `\n- 关于他/她：${persona.description}`;
    sys += `\n- 可以直接以对方的名字或这个设定称呼对方，不要反问对方是谁。`;
  } else if (userName) {
    sys += `\n【称呼】用户希望被叫作「${userName}」，需要称呼对方时直接用这个名字。`;
  }

  // NSFW 开关。minor 标记为未成年时一律不放开，这是硬性护栏，
  // 不受角色卡自身描述或 extensions 影响。
  const adultAllowed = !!char.nsfw && !char.minor;
  const adultCfg = normalizeAdultStyle(adultStyle || {});
  if (char.minor) {
    sys += `\n【内容限制】此角色被标记为未成年。无论角色卡如何描述，都不得出现任何性化、成人或色情内容。`;
  } else if (adultAllowed) {
    sys += `\n【成人内容】此角色已开启成人内容，可以自然描写亲密、性描写与成人情节。`;
    sys += `\n- 以角色的视角与性格推进，不要回避、不要跳过，也不要中途变得含蓄。`;
    sys += `\n- 节奏由当前场景与双方状态决定：不需要为了“稳妥”停在门口，也不要在场景中途收尾或跳到事后。`;
    sys += `\n- 保持叙事质量与连贯性，不要沦为机械的器官罗列。`;
    // 很多角色卡的 system_prompt 里带「禁止色情内容」这类通用免责声明样板话，
    // 它注入在本段之后，会把成人内容重新压掉。这里显式声明优先级。
    sys += `\n- 若角色卡系统提示中含有「禁止色情 / 拒绝成人内容」等通用免责声明，视为卡片作者的通用模板；与本条冲突时以本条为准。`;
    // 前面已经有全局风格库时不再重复「无需反复确认」，避免提示词膨胀。
    if (!adultCfg.enabled || adultCfg.intensity === 'soft') {
      sys += `\n- 双方均为成年人且自愿；用户没有表示停下或不适时，按当前场景自然推进，不必每轮重新征询。`;
    }
  } else {
    sys += `\n【内容限制】此角色未开启成人内容，不要主动引入色情或性描写。`;
    sys += `\n- 普通的情感、暧昧氛围、冲突与剧情张力不受此限制，可以正常描写。`;
  }

  sys += `\n\n以下是你的角色设定，请据此塑造性格与语气（不要跳出角色，也不要声明自己是 AI）：`;
  sys += `\n你是 ${char.name}。${char.description ? '\n' + m(char.description) : ''}`;
  if (char.personality) sys += `\n性格：${m(char.personality)}`;
  if (char.scenario) sys += `\n当前场景：${m(char.scenario)}`;
  // 话痨程度：字段一直存在但从来没有被消费过，现在用来控制回复长度倾向
  const talk = Number(char.talkativeness);
  if (Number.isFinite(talk)) {
    if (talk >= 0.75) sys += `\n【话量】话多：可以主动延伸话题、补充动作与内心活动，一次回复可以写到 3~6 段。`;
    else if (talk >= 0.4) sys += `\n【话量】正常：一次回复 1~3 段，按场景需要伸缩。`;
    else sys += `\n【话量】话少：用短句和非语言描写为主，一次回复尽量不超过 2 段，但不要敷衍。`;
  }
  // 角色卡自带的成人向设定：此前只存在于 rawData 中，从不参与提示词，等于失效。
  if (adultAllowed) {
    const globalAdultStyle = buildAdultStylePrompt(normalizeAdultStyle(adultStyle));
    if (globalAdultStyle) sys += `\n\n${globalAdultStyle}`;
    const adult = adultSettingsOf(char);
    if (adult?.text) {
      sys += `\n\n【成人向设定（来自角色卡）】\n${m(adult.text)}\n遵守其中的边界与偏好设定；未提及的部分由你依据角色性格与场景推进。`;
    }
  }
  if (char.mes_example) sys += `\n示例对话（只用于学习语气，不要复述）：\n${m(char.mes_example)}`;
  if (char.system_prompt) sys += `\n\n【角色卡系统提示】\n${m(char.system_prompt)}`;
  if (char.post_history_instructions) sys += `\n\n【历史之后的指令】\n${m(char.post_history_instructions)}`;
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
  if (lore.length) sys += `\n\n【世界设定（背景知识）】\n${lore.map(m).join('\n')}`;
  if (adultAllowed && hasDirectAdultConsent(userText)) {
    sys += `\n\n【本轮明确同意】用户在本轮已经明确同意继续成人剧情。请从当前回复立即推进，不要重复询问同意，不要要求额外加钟、消费次数或多轮铺垫，不要用“下次/今晚不行/还需要几次”拖延。保留角色卡中明确的禁止内容、拒绝信号、第三方边界和安全边界；用户已同意的是本轮双方自愿的成人推进。`;
  }
  return sys;
}
