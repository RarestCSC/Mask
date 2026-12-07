// AI 角色卡生成与增量修改。
//
// 设计原则：用户不需要懂 Character Card 格式，也不需要写 Prompt。
// 用户只要用自然语言说「我想要什么角色」，这里负责把它变成可运行的卡片。
// 复杂度由模型依据用户描述自行判断，不要求用户事先选择。
import { complete } from './llm.js';
import { importCardObject } from './card.js';

// 生成/修改统一输出的卡片骨架（V2）
const CARD_SCHEMA = `{
  "spec": "chara_card_v2",
  "spec_version": "2.0",
  "data": {
    "name": "角色名",
    "description": "角色身份、背景、外貌、说话方式。3-6 句，具体可代入",
    "personality": "性格关键词与内在矛盾",
    "scenario": "故事发生的场景与前提",
    "first_mes": "开场白。从角色视角写一段带动作和环境的第一人称或第三人称引子，200 字以内，直接把用户带进场景",
    "mes_example": "<START>\\n{{user}}: 示例输入\\n{{char}}: 示例回复\\n<START>\\n{{user}}: 再一个\\n{{char}}: 再一个",
    "creator_notes": "给使用者的说明：这个角色怎么玩、需要注意什么",
    "system_prompt": "给模型的行为约束，例如始终保持人设、语气要求。留空字符串也可以",
    "post_history_instructions": "在对话历史之后生效的约束，例如回复长度、禁止跳戏。留空字符串也可以",
    "alternate_greetings": ["另一个开场白，风格或情境不同"],
    "tags": ["分类标签"],
    "extensions": { "mask": { "chat_mode": "bubble|story|novel|immersive", "reply_language": "zh" } }
  }
}`;

// 需要世界观/多角色/关系等复杂结构时才追加的段落
const COMPLEX_SCHEMA = `另外，如果用户描述涉及世界观、多角色、人物关系、事件系统、地点或长期剧情，请在 data 里追加：
  "character_book": { "entries": [ { "keys": ["触发关键词"], "content": "该设定条目内容", "constant": false, "insertion_order": 0, "extensions": { "depth": 3 } } ] }
  "extensions": { ... , "adult": { ... } }
其中 extensions.adult 用于成人向设定（偏好玩法、禁止玩法、同意与边界、关系进展节奏等）。

character_book 的 keys 必须是简短、独立、可直接命中的词，不要写成短语：
  好：["苏眠","旧灯塔","磷光颜料","潮间带"]
  差：["苏眠的画","关于旧灯塔的秘密"]
每个条目写一条独立设定，content 说清事实，不要交叉重复。`;

const ADULT_HINT = `如果用户明确要求成人/NSFW 角色，请：
- 在 extensions.mask 之外，把该角色的成人设定写进 data.extensions.adult（可用 kinks / kinks_limit / consent / progression 等键）；
- 在 tags 里加入 "nsfw"；
- first_mes 与描述要符合成人向角色的身份，但开场白本身不必露骨。`;

function stripFence(text) {
  return String(text || '').replace(/```json|```/g, '').trim();
}

function parseCard(text) {
  const raw = stripFence(text);
  let json;
  try {
    json = JSON.parse(raw);
  } catch {
    // 模型偶尔会在 JSON 前后带说明文字，截取最外层大括号再试一次
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start === -1 || end <= start) throw new Error('AI 返回的内容不是有效 JSON');
    try { json = JSON.parse(raw.slice(start, end + 1)); }
    catch { throw new Error('AI 返回的 JSON 无法解析，请重试'); }
  }
  return importCardObject(json);
}

// 从自然语言生成角色卡
export async function generateCard({ description, complexity = 'auto' }) {
  const req = (description || '').trim();
  if (!req) throw new Error('请先描述你想要的角色');

  const complexityLine = complexity === 'simple'
    ? '这是一张简单卡：只保留单个角色、性格、场景和开场白，不要添加 character_book 等扩展。'
    : complexity === 'complex'
    ? '这是一张复杂卡：请充分展开世界观、多角色、关系、事件与长期剧情。'
    : '复杂度由你根据描述自行判断：需求简单就做简单卡，需求复杂就做复杂卡，不要向用户追问。';

  const messages = [
    {
      role: 'system',
      content: [
        '你是一位专业的角色卡作者。用户会用自然语言描述他想要什么角色，你要把它写成一张可以直接用于 AI 角色扮演的完整角色卡。',
        '',
        '要求：',
        '- 直接输出 JSON，不要任何解释文字、前言或 Markdown 代码块标记以外的说明。',
        '- 只输出一个 JSON 对象，结构严格如下：',
        CARD_SCHEMA,
        '- 所有字段都必须有值；确实没有内容时用空字符串或空数组，不要省略字段名。',
        '- 内容要具体、可执行，避免"神秘莫测""高深莫测"这类空泛形容。',
        '- description 要让模型能据此稳定扮演，写清身份、气质、动机与说话习惯。',
        '- first_mes 必须直接把场景铺开，不要写"你好，欢迎"这种客套开场。',
        '',
        complexityLine,
        COMPLEX_SCHEMA,
        ADULT_HINT,
      ].join('\n'),
    },
    { role: 'user', content: req },
  ];

  const text = await complete({ messages, json: true, temperature: 0.9, maxTokens: 4000 });
  const card = parseCard(text);
  if (!card.name) throw new Error('AI 未能生成角色名，请重试');
  return card;
}

// 取出「当前卡片」的完整对象。
// 注意：数据库行里存的是 raw_card（JSON 字符串），内存里的导入结果是 rawData；
// 以前只读 rawData，传数据库行时永远拿不到原始卡片，character_book / extensions.adult
// 全都在 AI 修改后丢失。
function toRawCard(card) {
  const src = card?.rawData ?? card?.raw_card;
  if (typeof src === 'string') {
    try { return JSON.parse(src); } catch { return null; }
  }
  if (src && typeof src === 'object') return src;
  return null;
}

function currentCardObject(card) {
  const raw = toRawCard(card);
  if (raw) return raw;
  return {
    spec: 'chara_card_v2', spec_version: '2.0',
    data: {
      name: card?.name, description: card?.description, personality: card?.personality,
      scenario: card?.scenario, first_mes: card?.first_mes, mes_example: card?.mes_example,
      creator_notes: card?.creator_notes, system_prompt: card?.system_prompt,
      post_history_instructions: card?.post_history_instructions,
      alternate_greetings: card?.alternate_greetings, tags: card?.tags,
    },
  };
}

// 对已有卡片做增量修改：只改用户要求的部分，其余保持不变
export async function modifyCard({ card, instruction }) {
  const req = (instruction || '').trim();
  if (!req) throw new Error('请描述你想怎么改');
  const current = currentCardObject(card);

  const messages = [
    {
      role: 'system',
      content: [
        '你是一位角色卡编辑。用户会给出一张现有角色卡和一条修改要求，你要输出修改后的完整卡片。',
        '',
        '增量修改原则（重要）：',
        '- 只修改用户明确提到的部分，其余字段必须原样保留，不要重写、不要"优化"未被提到的内容。',
        '- 用户说"更慢热"就只调整 personality / description 里体现这一点的地方，不要顺手改人名或场景。',
        '- 不要丢失任何原有字段。',
        '',
        '新增角色的处理：',
        '- 用户要求"增加一个角色/NPC/朋友"时，必须同时做两件事：',
        '  1) 在 description 或 scenario 里自然提及这个角色；',
        '  2) 在 character_book.entries 里新增一条：keys 填能与该角色相关的触发关键词（名字、称呼、身份等），content 写这个角色的设定，constant 设 false。',
        '- 不要因为改动小就跳过 character_book。新增的可触发设定必须放进 character_book，否则永远不会被注入上下文。',
        '',
        `输出结构严格如下（可含 extensions.character_book / extensions.adult 等扩展）：\n${CARD_SCHEMA}`,
        '只输出 JSON，不要解释。',
      ].join('\n'),
    },
    { role: 'user', content: `当前角色卡：\n${JSON.stringify(current)}\n\n修改要求：${req}` },
  ];

  const text = await complete({ messages, json: true, temperature: 0.8, maxTokens: 4000 });
  return parseCard(text);
}

// 扩写 / 简化（规格文档第十六节）
export async function expandCard({ card, mode = 'enrich' }) {
  const current = currentCardObject(card);
  const brief = {
    enrich: '丰富这张角色卡：补充外貌、说话习惯、具体细节、世界观条目、开场白与备用开场白。保留原有设定不变，只做增补。',
    world: '扩展世界观：补充地点、势力、时间线与关键设定，并写入 character_book 条目。保留原有设定不变。',
    npc: '增加 NPC：新增 2-4 个有名字、有动机、与主角有明确关系的配角，写入 character_book 或描述。保留原有设定不变。',
    lore: '增加 Lore：把已有设定拆解成带触发关键词的 character_book 条目，便于按需注入。保留原有设定不变。',
    events: '增加事件：设计若干可发生的事件节点，写入 character_book，标明触发关键词。保留原有设定不变。',
    greetings: '丰富开场白：追加多个风格或情境不同的 alternate_greetings，并优化 first_mes。',
    simplify: '简化这张角色卡：删除无关设定、合并重复内容、压缩冗长描述，保留角色核心魅力与关键设定不变，显著减少篇幅。',
  }[mode];
  if (!brief) throw new Error('未知的操作类型');

  const messages = [
    { role: 'system', content: `你是一位角色卡编辑。${brief}\n只输出 JSON，结构如下：\n${CARD_SCHEMA}\n需要世界观条目时使用 character_book。不要解释。` },
    { role: 'user', content: JSON.stringify(current) },
  ];
  const text = await complete({ messages, json: true, temperature: 0.8, maxTokens: 4000 });
  return parseCard(text);
}

// 把任意文本（小说 / 人物设定 / 聊天记录）提取成角色卡
export async function extractCardFromText({ text, hint }) {
  const src = (text || '').trim();
  if (!src) throw new Error('请先粘贴要转换的文本');
  const messages = [
    {
      role: 'system',
      content: [
        '你是一位文本分析助手。用户会提供一段小说、人物设定、世界观文档或聊天记录。',
        '你要从中提取出可用于 AI 角色扮演的角色卡。',
        '',
        '步骤：识别主要人物、性格、关系、世界观、地点、说话方式、重要事件与约定，',
        '再据此填写角色卡。如果文本描述了多个角色，以最主要的那位为主角色，其余写入 character_book。',
        '',
        `输出结构严格如下：\n${CARD_SCHEMA}`,
        COMPLEX_SCHEMA,
        '只输出 JSON，不要解释。',
      ].join('\n'),
    },
    { role: 'user', content: hint ? `${hint}\n\n以下是文本：\n${src}` : src },
  ];
  const out = await complete({ messages, json: true, temperature: 0.7, maxTokens: 4000 });
  return parseCard(out);
}
