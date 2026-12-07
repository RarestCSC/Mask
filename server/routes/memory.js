// 记忆管理 API
import express from 'express';
import { getCharacter } from '../db/repositories/characters.js';
import { listMemories, storeMemory, deleteMemory, deleteAllMemories, setPinned, updateMemory } from '../memoryEngine.js';

const router = express.Router();

router.get('/:characterId', (req, res) => res.json(listMemories(req.params.characterId)));

router.post('/:characterId', async (req, res) => {
  const { type = 'manual', content, keywords = [], pinned = 0, importance } = req.body;
  if (!content) return res.status(400).json({ error: '内容不能为空' });
  if (!getCharacter(req.params.characterId)) return res.status(404).json({ error: '角色不存在' });
  const id = await storeMemory(req.params.characterId, {
    type, content, keywords: Array.isArray(keywords) ? keywords : [], pinned,
    importance: Number.isFinite(Number(importance)) ? Number(importance) : 0.6,
  });
  res.status(201).json({ id });
});

// 编辑记忆内容（改完会重算向量）
router.patch('/:characterId/:id', async (req, res) => {
  const updated = await updateMemory(req.params.characterId, req.params.id, req.body || {});
  if (!updated) return res.status(404).json({ error: '记忆不存在' });
  res.json({ ...updated, keywords: JSON.parse(updated.keywords || '[]') });
});

router.post('/:characterId/:id/pin', (req, res) => {
  if (!setPinned(req.params.characterId, req.params.id, req.body.pinned ? 1 : 0)) return res.status(404).json({ error: '记忆不存在' });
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
  if (!deleteMemory(req.params.characterId, req.params.id)) return res.status(404).json({ error: '记忆不存在' });
  res.json({ ok: true });
});

export default router;
