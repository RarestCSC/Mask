// 世界书（Lorebook）API
import express from 'express';
import crypto from 'node:crypto';
import db from '../db.js';

const router = express.Router();

router.get('/:characterId', (req, res) => {
  res.json(db.prepare('SELECT * FROM lorebook WHERE character_id=? ORDER BY order_idx ASC, id ASC').all(req.params.characterId));
});

router.post('/:characterId', (req, res) => {
  const { keys = [], content = '', enabled = 1, case_sensitive = 0, order_idx = 0, depth = 3 } = req.body;
  const id = db.prepare('INSERT INTO lorebook(character_id,keys,content,enabled,case_sensitive,order_idx,depth,created_at) VALUES(?,?,?,?,?,?,?,?)')
    .run(req.params.characterId, JSON.stringify(keys), content, enabled ? 1 : 0, case_sensitive ? 1 : 0, order_idx, depth, Date.now()).lastInsertRowid;
  res.status(201).json(db.prepare('SELECT * FROM lorebook WHERE id=?').get(id));
});

router.put('/:characterId/:id', (req, res) => {
  const { keys, content, enabled, case_sensitive, order_idx, depth } = req.body;
  const cur = db.prepare('SELECT * FROM lorebook WHERE id=?').get(req.params.id);
  if (!cur) return res.status(404).json({ error: '条目不存在' });
  db.prepare(`UPDATE lorebook SET keys=?,content=?,enabled=?,case_sensitive=?,order_idx=?,depth=? WHERE id=?`)
    .run(
      JSON.stringify(keys ?? JSON.parse(cur.keys || '[]')),
      content ?? cur.content,
      enabled != null ? (enabled ? 1 : 0) : cur.enabled,
      case_sensitive != null ? (case_sensitive ? 1 : 0) : cur.case_sensitive,
      order_idx ?? cur.order_idx,
      depth ?? cur.depth,
      req.params.id,
    );
  res.json(db.prepare('SELECT * FROM lorebook WHERE id=?').get(req.params.id));
});

router.delete('/:characterId/:id', (req, res) => {
  db.prepare('DELETE FROM lorebook WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

export default router;
