// 设置 API（模型配置）
import express from 'express';
import { setSetting } from '../db.js';
import { getModelConfig } from '../llm.js';

const router = express.Router();
const SECRET_FIELDS = ['apiKey', 'embApiKey', 'sfApiKey', 'nsfwImgApiKey'];
const CONFIG_FIELDS = [
  'provider', 'baseUrl', 'model', 'temperature', 'maxTokens',
  'embProvider', 'embBaseUrl', 'embModel', 'ttsModel', 'ttsVoice',
  'asrModel', 'visionModel', 'imgModel', 'nsfwImgModel', 'allowNsfwGen',
  ...SECRET_FIELDS,
];

function publicConfig(config) {
  const visible = { configuredKeys: {} };
  for (const field of CONFIG_FIELDS) {
    if (!SECRET_FIELDS.includes(field) && Object.hasOwn(config, field)) visible[field] = config[field];
  }
  for (const field of SECRET_FIELDS) {
    visible.configuredKeys[field] = !!config[field];
    visible[field] = '';
  }
  return visible;
}

router.get('/', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(publicConfig(getModelConfig()));
});

router.post('/', (req, res) => {
  const incoming = req.body || {};
  const cur = getModelConfig();
  const merged = { ...cur };
  for (const field of CONFIG_FIELDS) {
    if (!Object.hasOwn(incoming, field)) continue;
    if (SECRET_FIELDS.includes(field)) {
      // 密码框留空表示保留旧 Key；显式发送 null 可清除。
      if (incoming[field] === null) merged[field] = '';
      else if (typeof incoming[field] === 'string' && incoming[field].trim()) merged[field] = incoming[field].trim();
    } else {
      merged[field] = incoming[field];
    }
  }
  // 基本校验
  if (!merged.provider) merged.provider = 'openai';
  if (!['openai', 'gemini'].includes(merged.provider)) return res.status(400).json({ error: 'provider 仅支持 openai / gemini' });
  if (!merged.baseUrl) merged.baseUrl = merged.provider === 'gemini'
    ? 'https://generativelanguage.googleapis.com/v1beta'
    : 'https://api.openai.com/v1';
  setSetting('model_config', merged);
  res.setHeader('Cache-Control', 'no-store');
  res.json(publicConfig(merged));
});

export default router;
