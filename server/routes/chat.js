// 会话 Controller：HTTP 校验与 SSE 输出；业务编排位于 ../chat/service.js。
import express from 'express';
import { getCharacter } from '../db/repositories/characters.js';
import {
  listConversations, getConversation, createConversation, deleteConversation, renameConversation,
  clearConversations, listMessages, deleteMessage, updateMessage, deleteMessagesAfter,
  siblingsOf, activateMessage,
} from '../db/repositories/conversations.js';
import { streamConversation, greetingList } from '../chat/service.js';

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

// 编辑消息（内容 + 可选「改完重发」）
router.patch('/:id/messages/:msgId', (req, res) => {
  const conv = getConversation(req.params.id);
  if (!conv) return res.status(404).json({ error: '会话不存在' });
  const content = req.body?.content;
  if (typeof content !== 'string' || !content.trim()) return res.status(400).json({ error: '内容不能为空' });
  const updated = updateMessage(req.params.id, req.params.msgId, content.trim());
  if (!updated) return res.status(404).json({ error: '消息不存在' });
  const { rowid, ...message } = updated;
  res.json(message);
});

// 删除这条之后的所有消息（保留这条）
router.delete('/:id/messages/:msgId/after', (req, res) => {
  if (!getConversation(req.params.id)) return res.status(404).json({ error: '会话不存在' });
  res.json({ ok: true, deleted: deleteMessagesAfter(req.params.id, req.params.msgId) });
});

// 同一父节点下的所有版本（swipe 左右切换用）
router.get('/:id/messages/:msgId/siblings', (req, res) => {
  if (!getConversation(req.params.id)) return res.status(404).json({ error: '会话不存在' });
  res.json(siblingsOf(req.params.id, req.params.msgId));
});

// 切到某个版本（把同组其它版本置为失效）
router.post('/:id/messages/:msgId/activate', (req, res) => {
  if (!getConversation(req.params.id)) return res.status(404).json({ error: '会话不存在' });
  const messages = activateMessage(req.params.id, req.params.msgId);
  if (!messages) return res.status(404).json({ error: '消息不存在' });
  res.json({ ok: true, messages });
});

router.delete('/clear/:characterId', (req, res) => {
  res.json({ ok: true, deleted: clearConversations(req.params.characterId) });
});

// 开场白候选（含备用开场白），供新建会话时选择
router.get('/greetings/:characterId', (req, res) => {
  const character = getCharacter(req.params.characterId);
  if (!character) return res.status(404).json({ error: '角色不存在' });
  let alternates = character.alternate_greetings;
  if (typeof alternates === 'string') { try { alternates = JSON.parse(alternates); } catch { alternates = []; } }
  res.json(greetingList({ ...character, alternate_greetings: alternates }));
});

router.post('/chat', async (req, res) => {
  const { conversation_id, character_id, message, regenerate, regenerateFrom, images, voice, greetingIdx } = req.body || {};
  const character = getCharacter(character_id);
  if (!character) return res.status(404).json({ error: '角色不存在' });
  if (message != null && typeof message !== 'string') return res.status(400).json({ error: '消息格式无效' });
  if (images != null && !Array.isArray(images)) return res.status(400).json({ error: '图片格式无效' });
  if (!regenerate && !regenerateFrom && !message?.trim() && !images?.length && !voice?.file) return res.status(400).json({ error: '消息不能为空' });
  if ((regenerate || regenerateFrom) && !conversation_id) return res.status(400).json({ error: '没有可重新生成的会话' });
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
  // 客户端关闭连接（点了「停止」或切走页面）就中止上游请求，
  // 已经生成的部分由 service 层补存，不会白花 token 也不会丢内容。
  // 注意：必须监听 res 而不是 req —— req 的 close 在请求体读完后就会触发。
  const controller = new AbortController();
  res.on('close', () => { if (!res.writableEnded) controller.abort(new Error('client closed')); });
  try {
    await streamConversation(
      { character, characterId: character_id, conversationId: conversation_id, message, regenerate, regenerateFrom, greetingIdx, images, voice, signal: controller.signal },
      send
    );
  } catch (error) {
    if (!controller.signal.aborted) send({ type: 'error', message: error.message });
  } finally {
    if (!res.writableEnded) res.end();
  }
});

export default router;
