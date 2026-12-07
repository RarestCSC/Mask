// 世界书（Lorebook）API
import express from 'express';
import { getCharacter } from '../db/repositories/characters.js';
import * as loreRepo from '../db/repositories/lorebook.js';

const router = express.Router();

const FIELDS = ['keys', 'content', 'enabled', 'case_sensitive', 'order_idx', 'depth',
  'constant', 'position', 'role', 'secondary_keys', 'scan_depth', 'probability'];

router.get('/:characterId', (req, res) => {
  res.json(loreRepo.listLore(req.params.characterId));
});

router.post('/:characterId', (req, res) => {
  if (!getCharacter(req.params.characterId)) return res.status(404).json({ error: '角色不存在' });
  const body = req.body || {};
  const payload = {};
  for (const key of FIELDS) if (body[key] !== undefined) payload[key] = body[key];
  res.status(201).json(loreRepo.createLore(req.params.characterId, payload));
});

router.put('/:characterId/:id', (req, res) => {
  const cur = loreRepo.getLore(req.params.characterId, req.params.id);
  if (!cur) return res.status(404).json({ error: '条目不存在' });
  const body = req.body || {};
  const patch = {};
  for (const key of FIELDS) {
    if (body[key] !== undefined) patch[key] = body[key];
    else if (key === 'keys') patch.keys = JSON.parse(cur.keys || '[]');
    else if (key === 'secondary_keys') patch.secondary_keys = JSON.parse(cur.secondary_keys || '[]');
    else if (key === 'content') patch.content = cur.content;
    else patch[key] = cur[key];
  }
  res.json(loreRepo.updateLore(req.params.characterId, req.params.id, patch));
});

// 批量导入（SillyTavern 世界书 JSON / character_book 数组）
router.post('/:characterId/import', (req, res) => {
  if (!getCharacter(req.params.characterId)) return res.status(404).json({ error: '角色不存在' });
  const raw = req.body?.entries ?? req.body;
  // ST 的世界书是 { entries: { "0": {...}, "1": {...} } }，也兼容数组
  const entries = Array.isArray(raw) ? raw : Object.values(raw || {});
  const count = loreRepo.importLoreEntries(req.params.characterId, entries);
  res.status(201).json({ ok: true, count });
});

router.delete('/:characterId/:id', (req, res) => {
  if (!loreRepo.deleteLore(req.params.characterId, req.params.id)) return res.status(404).json({ error: '条目不存在' });
  res.json({ ok: true });
});

export default router;
