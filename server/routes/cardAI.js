// AI 角色卡生成 / 修改 / 提取 / 扩写，以及「一键导入并开始」
import express from 'express';
import { generateCard, modifyCard, expandCard, extractCardFromText } from '../cardGenerator.js';
import { importCardObject } from '../card.js';
import { saveCharacter, getCharacter } from '../db/repositories/characters.js';
import { createLore } from '../db/repositories/lorebook.js';
import { createConversation } from '../db/repositories/conversations.js';
import crypto from 'node:crypto';

const router = express.Router();

// 把生成结果落库，并可选地建会话直接开聊
function persistCard(card) {
  const id = crypto.randomUUID();
  const nsfwHay = `${(card.tags || []).join(',')} ${card.description || ''} ${card.personality || ''} ${card.scenario || ''}`;
  const nsfw = /nsfw|18\+|r18|成人|色情|淫/i.test(nsfwHay) ? 1 : 0;
  saveCharacter({
    name: card.name,
    display_name: card.name,
    description: card.description || '',
    personality: card.personality || '',
    scenario: card.scenario || '',
    first_mes: card.first_mes || '',
    mes_example: card.mes_example || '',
    creator: card.creator || '',
    creator_notes: card.creator_notes || '',
    tags: JSON.stringify(card.tags || []),
    spec: card.spec === 'v1' ? 'v1' : 'v2',
    talkativeness: card.talkativeness ?? 0.5,
    nsfw,
    minor: 0,
    chat_mode: card.chat_mode || 'bubble',
    rich_ui: card.rich_ui ? 1 : 0,
    reply_language: card.reply_language || 'auto',
    system_prompt: card.system_prompt || '',
    post_history_instructions: card.post_history_instructions || '',
    alternate_greetings: JSON.stringify(card.alternate_greetings || []),
    adult: card.adult ? JSON.stringify(card.adult.json) : null,
    raw_card: card.rawData ? JSON.stringify(card.rawData) : null,
  }, id);
  for (const entry of card.character_book || []) createLore(id, entry);
  return id;
}

// 对外返回给前端的预览结构（不含内部字段）
function preview(card) {
  return {
    name: card.name,
    description: card.description || '',
    personality: card.personality || '',
    scenario: card.scenario || '',
    first_mes: card.first_mes || '',
    mes_example: card.mes_example || '',
    creator_notes: card.creator_notes || '',
    system_prompt: card.system_prompt || '',
    post_history_instructions: card.post_history_instructions || '',
    alternate_greetings: card.alternate_greetings || [],
    tags: card.tags || [],
    chat_mode: card.chat_mode || 'bubble',
    nsfw: /nsfw|18\+|r18|成人|色情|淫/i.test(`${(card.tags || []).join(',')} ${card.description || ''} ${card.personality || ''}`),
    loreCount: (card.character_book || []).length,
    hasAdult: !!card.adult,
    raw: card.rawData || null,
  };
}

const guard = (fn) => (req, res) => {
  Promise.resolve(fn(req, res)).catch((e) => res.status(400).json({ error: e.message }));
};

// 从自然语言生成角色卡
router.post('/generate', guard(async (req, res) => {
  const card = await generateCard({ description: req.body?.description, complexity: req.body?.complexity || 'auto' });
  res.json({ card: preview(card), raw: card.rawData });
}));

// 对已有角色卡做增量修改
router.post('/modify', guard(async (req, res) => {
  const source = req.body?.characterId
    ? getCharacter(req.body.characterId)
    : (req.body?.card ? importCardObject(req.body.card) : null);
  if (!source) return res.status(400).json({ error: '缺少要修改的角色卡' });
  const card = await modifyCard({ card: source, instruction: req.body?.instruction });
  res.json({ card: preview(card), raw: card.rawData });
}));

// 扩写 / 简化
router.post('/expand', guard(async (req, res) => {
  const source = req.body?.characterId
    ? getCharacter(req.body.characterId)
    : (req.body?.card ? importCardObject(req.body.card) : null);
  if (!source) return res.status(400).json({ error: '缺少角色卡' });
  const card = await expandCard({ card: source, mode: req.body?.mode || 'enrich' });
  res.json({ card: preview(card), raw: card.rawData });
}));

// 小说 / 设定文本 → 角色卡
router.post('/extract', guard(async (req, res) => {
  const card = await extractCardFromText({ text: req.body?.text, hint: req.body?.hint });
  res.json({ card: preview(card), raw: card.rawData });
}));

// 一键导入并开始：保存 → 建角色 → 建默认会话 → 返回可直接进入聊天的地址
router.post('/instant', guard(async (req, res) => {
  const raw = req.body?.raw;
  if (!raw) return res.status(400).json({ error: '缺少角色卡数据' });
  const card = importCardObject(raw);
  const id = persistCard(card);
  const conversationId = createConversation(id).id;
  res.json({ id, conversationId, name: card.name });
}));

export default router;
