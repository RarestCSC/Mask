// 用户人设 API
import express from 'express';
import { listPersonas, getPersona, savePersona, deletePersona, defaultPersona } from '../db/repositories/personas.js';

const router = express.Router();

router.get('/', (req, res) => {
  res.json({ personas: listPersonas(), defaultId: defaultPersona()?.id || null });
});

router.post('/', (req, res) => {
  const body = req.body || {};
  if (!body.name || !String(body.name).trim()) return res.status(400).json({ error: '请填写人设名字' });
  res.status(201).json(savePersona(body));
});

router.put('/:id', (req, res) => {
  if (!getPersona(req.params.id)) return res.status(404).json({ error: '人设不存在' });
  res.json(savePersona(req.body || {}, req.params.id));
});

router.delete('/:id', (req, res) => {
  if (!deletePersona(req.params.id)) return res.status(404).json({ error: '人设不存在' });
  res.json({ ok: true });
});

export default router;
