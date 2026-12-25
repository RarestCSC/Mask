// 设置 API（模型配置）
import express from 'express';
import { getSetting, setSetting } from '../db.js';
import { getModelConfig, getRuntimeConfig } from '../llm.js';
import { getAdultStyle, normalizeAdultStyle, VOCAB_PRESET } from '../adultStyle.js';

const router = express.Router();
const SECRET_FIELDS = ['apiKey', 'embApiKey', 'sfApiKey', 'nsfwImgApiKey'];
const CONFIG_FIELDS = [
  'provider', 'baseUrl', 'model', 'temperature', 'maxTokens', 'topP', 'presencePenalty', 'frequencyPenalty',
  'embProvider', 'embBaseUrl', 'embModel', 'ttsModel', 'ttsVoice',
  'asrModel', 'visionModel', 'imgModel', 'nsfwImgModel', 'nsfwImgBaseUrl', 'allowNsfwGen',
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

const clampReplyMax = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 300;
  return Math.min(4000, Math.round(n));
};

router.get('/', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  // 用运行时配置读取，让 configuredKeys 反映环境变量注入的凭据；
  // publicConfig 已对密钥字段脱敏，不会回显真实值。
  res.json({
    ...publicConfig(getRuntimeConfig()),
    adultStyle: getAdultStyle(getSetting),
    replyMaxChars: clampReplyMax(getSetting('reply_max_chars', 300)),
  });
});

router.post('/', (req, res) => {
  const incoming = req.body || {};
  // 这里必须用 getModelConfig（仅数据库）而非 getRuntimeConfig，
  // 否则环境变量里的密钥会被一起写进 mask.db。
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
  if (Object.hasOwn(incoming, 'adultStyle')) setSetting('adult_style', normalizeAdultStyle(incoming.adultStyle));
  if (Object.hasOwn(incoming, 'replyMaxChars')) setSetting('reply_max_chars', clampReplyMax(incoming.replyMaxChars));
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ...publicConfig(merged),
    adultStyle: getAdultStyle(getSetting),
    replyMaxChars: clampReplyMax(getSetting('reply_max_chars', 300)),
  });
});

// 内置表达包：前端一键载入词库用（默认不生效，载入后才写进设置）
router.get('/adult-preset', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ preset: VOCAB_PRESET });
});

// 测试连接：用户填错 baseUrl / key 时，以前只能到聊天页试错。
router.post('/test', async (req, res) => {
  const startedAt = Date.now();
  try {
    const { complete, getRuntimeConfig } = await import('../llm.js');
    const cfg = getRuntimeConfig();
    const out = await complete({
      messages: [{ role: 'user', content: '回复 OK 两个字母即可' }],
      maxTokens: 8,
      temperature: 0,
      timeoutMs: 20000,
    });
    res.json({ ok: true, latencyMs: Date.now() - startedAt, model: cfg.model, provider: cfg.provider, reply: String(out || '').slice(0, 60) });
  } catch (error) {
    res.status(400).json({ ok: false, latencyMs: Date.now() - startedAt, error: error.message });
  }
});

// 测试 embedding：语义记忆是否真的可用（界面之前只能靠本地猜）
router.post('/test-embedding', async (req, res) => {
  const startedAt = Date.now();
  try {
    const { getEmbedding } = await import('../embeddings.js');
    const vec = await getEmbedding('测试');
    if (!vec) return res.status(400).json({ ok: false, error: '未配置可用的 Embedding Key' });
    res.json({ ok: true, latencyMs: Date.now() - startedAt, dim: vec.length });
  } catch (error) {
    res.status(400).json({ ok: false, latencyMs: Date.now() - startedAt, error: error.message });
  }
});

export default router;
