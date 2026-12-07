// AI 角色卡生成 / 修改 / 提取 / 扩写，以及「一键导入并开始」
import express from 'express';
import { generateCard, modifyCard, expandCard, extractCardFromText } from '../cardGenerator.js';
import { importCardObject } from '../card.js';
import { saveCharacter, getCharacter } from '../db/repositories/characters.js';
import { createLore, listLore } from '../db/repositories/lorebook.js';
import { createConversation } from '../db/repositories/conversations.js';
import db from '../db.js';
import crypto from 'node:crypto';

const router = express.Router();

// AI 建档/导入的年龄与成人向识别统一在 cardFlags.js
import { guessMinor, guessNsfw } from '../cardFlags.js';

// 把生成结果落库，并可选地建会话直接开聊
function persistCard(card) {
  const id = crypto.randomUUID();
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
    nsfw: guessNsfw(card),
    minor: guessMinor(card),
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

// 从数据库行还原出「当前卡片对象」，并把世界书表的条目合并进 character_book，
// 否则 AI 修改后新卡会丢掉全部世界书条目。
function sourceCardFromDb(characterId) {
  const row = getCharacter(characterId);
  if (!row) return null;
  let raw = null;
  if (row.raw_card) { try { raw = JSON.parse(row.raw_card); } catch { raw = null; } }
  const base = raw || { spec: 'chara_card_v2', spec_version: '2.0', data: {} };
  const data = base.data && typeof base.data === 'object' ? base.data : base;
  const lore = listLore(characterId).map((e) => ({
    keys: JSON.parse(e.keys || '[]'),
    content: e.content,
    enabled: !!e.enabled,
    insertion_order: e.order_idx,
    constant: !!e.constant,
  }));
  if (lore.length) data.character_book = { entries: lore };
  if (!data.name) data.name = row.name;
  return { rawData: raw || base, row };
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
    ? sourceCardFromDb(req.body.characterId)
    : (req.body?.card ? importCardObject(req.body.card) : null);
  if (!source) return res.status(400).json({ error: '缺少要修改的角色卡' });
  const card = await modifyCard({ card: source, instruction: req.body?.instruction });
  res.json({ card: preview(card), raw: card.rawData });
}));

// 扩写 / 简化
router.post('/expand', guard(async (req, res) => {
  const source = req.body?.characterId
    ? sourceCardFromDb(req.body.characterId)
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
  res.json({ id, conversationId, name: card.name, minor: guessMinor(card), nsfw: guessNsfw(card) });
}));

// 把 AI 修改后的卡片写回现有角色（保留 id，重建世界书）
router.post('/apply', guard(async (req, res) => {
  const { characterId, raw } = req.body || {};
  if (!characterId || !raw) return res.status(400).json({ error: '缺少参数' });
  const row = getCharacter(characterId);
  if (!row) return res.status(404).json({ error: '角色不存在' });
  const card = importCardObject(raw);
  saveCharacter({
    ...row,
    name: card.name || row.name,
    display_name: card.name || row.display_name,
    description: card.description || '',
    personality: card.personality || '',
    scenario: card.scenario || '',
    first_mes: card.first_mes || '',
    mes_example: card.mes_example || '',
    creator: card.creator || row.creator,
    creator_notes: card.creator_notes || '',
    tags: JSON.stringify(card.tags || []),
    system_prompt: card.system_prompt || '',
    post_history_instructions: card.post_history_instructions || '',
    alternate_greetings: JSON.stringify(card.alternate_greetings || []),
    adult: card.adult ? JSON.stringify(card.adult.json) : row.adult,
    raw_card: JSON.stringify(raw),
    // minor 一旦被标上就保持：AI 改写不该把护栏改没
    minor: row.minor ? 1 : guessMinor(card),
    nsfw: guessNsfw(card) || row.nsfw,
  }, characterId);
  // 世界书整体替换为该卡片里的条目
  db.prepare('DELETE FROM lorebook WHERE character_id=?').run(characterId);
  for (const entry of card.character_book || []) createLore(characterId, entry);
  res.json({ ok: true, id: characterId });
}));

export default router;
