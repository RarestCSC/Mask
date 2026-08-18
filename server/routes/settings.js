// 设置 API（模型配置）
import express from 'express';
import db, { getSetting, setSetting } from '../db.js';
import { getModelConfig } from '../llm.js';

const router = express.Router();

router.get('/', (req, res) => res.json(getModelConfig()));

router.post('/', (req, res) => {
  const incoming = req.body || {};
  const cur = getModelConfig();
  const merged = { ...cur, ...incoming };
  // 基本校验
  if (!merged.provider) merged.provider = 'openai';
  if (!['openai', 'gemini'].includes(merged.provider)) return res.status(400).json({ error: 'provider 仅支持 openai / gemini' });
  if (!merged.baseUrl) merged.baseUrl = merged.provider === 'gemini'
    ? 'https://generativelanguage.googleapis.com/v1beta'
    : 'https://api.openai.com/v1';
  setSetting('model_config', merged);
  res.json(merged);
});

export default router;
