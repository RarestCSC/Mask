// 记忆管理 API
import express from 'express';
import db from '../db.js';
import { listMemories, storeMemory, deleteMemory, deleteAllMemories, setPinned } from '../memoryEngine.js';

const router = express.Router();

router.get('/:characterId', (req, res) => res.json(listMemories(req.params.characterId)));

router.post('/:characterId', async (req, res) => {
  const { type = 'manual', content, keywords = [], pinned = 0 } = req.body;
  if (!content) return res.status(400).json({ error: '内容不能为空' });
  const id = await storeMemory(req.params.characterId, { type, content, keywords: Array.isArray(keywords) ? keywords : [], pinned });
  res.status(201).json({ id });
});

router.post('/:id/pin', (req, res) => {
  setPinned(req.params.id, req.body.pinned ? 1 : 0);
  res.json({ ok: true });
});

// 注意：/:characterId/all 必须定义在 /:characterId/:id 之前，
// 否则 DELETE /xxx/all 会被 /:characterId/:id 抢先匹配（id 变成字面量 "all"），
// 导致「清空全部」变成空操作。
router.delete('/:characterId/all', (req, res) => {
  deleteAllMemories(req.params.characterId);
  res.json({ ok: true });
});

router.delete('/:characterId/:id', (req, res) => {
  deleteMemory(req.params.id);
  res.json({ ok: true });
});

export default router;
