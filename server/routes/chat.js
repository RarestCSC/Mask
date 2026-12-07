// 会话 Controller：HTTP 校验与 SSE 输出；业务编排位于 ../chat/service.js。
import express from 'express';
import { getCharacter } from '../db/repositories/characters.js';
import {
  listConversations, getConversation, createConversation, deleteConversation, renameConversation,
  clearConversations, listMessages, deleteMessage,
} from '../db/repositories/conversations.js';
import { streamConversation } from '../chat/service.js';

const router = express.Router();

router.get('/', (req, res) => res.json(listConversations(req.query.characterId || null)));

router.post('/', (req, res) => {
  const { character_id, title } = req.body;
  if (!character_id) return res.status(400).json({ error: '缺少 character_id' });
  if (!getCharacter(character_id)) return res.status(404).json({ error: '角色不存在' });
  res.status(201).json(createConversation(character_id, title || '新对话'));
});

// 重命名会话（Session 管理）
router.patch('/:id', (req, res) => {
  const title = req.body?.title;
  if (typeof title !== 'string' || !title.trim()) return res.status(400).json({ error: '标题无效' });
  if (!renameConversation(req.params.id, title.trim())) return res.status(404).json({ error: '会话不存在' });
  res.json({ ok: true });
});

router.get('/:id/messages', (req, res) => {
  if (!getConversation(req.params.id)) return res.status(404).json({ error: '会话不存在' });
  res.json(listMessages(req.params.id));
});

router.delete('/:id', (req, res) => {
  if (!deleteConversation(req.params.id)) return res.status(404).json({ error: '会话不存在' });
  res.json({ ok: true });
});

router.delete('/:id/messages/:msgId', (req, res) => {
  if (!getConversation(req.params.id)) return res.status(404).json({ error: '会话不存在' });
  res.json({ ok: deleteMessage(req.params.id, req.params.msgId) });
});

router.delete('/clear/:characterId', (req, res) => {
  res.json({ ok: true, deleted: clearConversations(req.params.characterId) });
});

router.post('/chat', async (req, res) => {
  const { conversation_id, character_id, message, regenerate, images, voice } = req.body || {};
  const character = getCharacter(character_id);
  if (!character) return res.status(404).json({ error: '角色不存在' });
  if (message != null && typeof message !== 'string') return res.status(400).json({ error: '消息格式无效' });
  if (images != null && !Array.isArray(images)) return res.status(400).json({ error: '图片格式无效' });
  if (!regenerate && !message?.trim() && !images?.length && !voice?.file) return res.status(400).json({ error: '消息不能为空' });
  if (regenerate && !conversation_id) return res.status(400).json({ error: '没有可重新生成的会话' });
  if (conversation_id) {
    const conversation = getConversation(conversation_id);
    if (!conversation) return res.status(404).json({ error: '会话不存在' });
    if (conversation.character_id !== character_id) return res.status(400).json({ error: '会话不属于该角色' });
  }
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  const send = (event) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`); };
  try {
    await streamConversation({ character, characterId: character_id, conversationId: conversation_id, message, regenerate, images, voice }, send);
  } catch (error) {
    send({ type: 'error', message: error.message });
  } finally {
    if (!res.writableEnded) res.end();
  }
});

export default router;
