// 世界书（Lorebook）API
import express from 'express';
import { getCharacter } from '../db/repositories/characters.js';
import * as loreRepo from '../db/repositories/lorebook.js';

const router = express.Router();

router.get('/:characterId', (req, res) => {
  res.json(loreRepo.listLore(req.params.characterId));
});

router.post('/:characterId', (req, res) => {
  if (!getCharacter(req.params.characterId)) return res.status(404).json({ error: '角色不存在' });
  const { keys = [], content = '', enabled = 1, case_sensitive = 0, order_idx = 0, depth = 3 } = req.body;
  res.status(201).json(loreRepo.createLore(req.params.characterId, { keys, content, enabled, case_sensitive, order_idx, depth }));
});

router.put('/:characterId/:id', (req, res) => {
  const { keys, content, enabled, case_sensitive, order_idx, depth } = req.body;
  const cur = loreRepo.getLore(req.params.characterId, req.params.id);
  if (!cur) return res.status(404).json({ error: '条目不存在' });
  res.json(loreRepo.updateLore(req.params.characterId, req.params.id, {
    keys: keys ?? JSON.parse(cur.keys || '[]'), content: content ?? cur.content,
    enabled: enabled != null ? enabled : cur.enabled, case_sensitive: case_sensitive != null ? case_sensitive : cur.case_sensitive,
    order_idx: order_idx ?? cur.order_idx, depth: depth ?? cur.depth,
  }));
});

router.delete('/:characterId/:id', (req, res) => {
  if (!loreRepo.deleteLore(req.params.characterId, req.params.id)) return res.status(404).json({ error: '条目不存在' });
  res.json({ ok: true });
});

export default router;
