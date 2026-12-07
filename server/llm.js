// LLM 适配层：OpenAI 兼容（含 DeepSeek 等）+ Gemini，支持流式
import { getSetting, setSetting } from './db.js';

// 默认模型信息不包含凭据；用户在「设置」中自行配置 Key。
const DEFAULT_MODEL_CONFIG = {
  provider: 'openai',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  temperature: 0.9,
  maxTokens: 2048,
  // embedding：硅基流动 OpenAI 兼容接口
  embProvider: 'openai',
  embBaseUrl: 'https://api.siliconflow.cn/v1',
  embApiKey: '',
  embModel: 'BAAI/bge-large-zh-v1.5',
  // v2：语音/图片能力（硅基流动 OpenAI 兼容）
  sfApiKey: '',                              // 硅基流动 key（缺省回退 embApiKey）
  ttsModel: 'FunAudioLLM/CosyVoice2-0.5B',
  ttsVoice: 'alex',
  asrModel: 'FunAudioLLM/SenseVoiceSmall',
  visionModel: 'Qwen/Qwen3-VL-8B-Instruct',  // 识图（视觉模型）
  imgModel: 'Qwen/Qwen-Image',               // 生图
  nsfwImgApiKey: '',                         // stablediffusionapi.com key（NSFW 生图）
  nsfwImgModel: 'nsfw',
  allowNsfwGen: false,                       // 全局 NSFW 生图开关
};

export function getModelConfig() {
  return getSetting('model_config', DEFAULT_MODEL_CONFIG);
}

// 环境变量注入的凭据：优先级高于「设置」里手填的值。
// 仅在运行时用于发请求，绝不写入数据库（避免密钥随 mask.db 备份外泄），
// 也不会回显到 /api/settings。变量未设置时行为与原来完全一致。
const ENV_CREDENTIAL_FIELDS = {
  apiKey: ['DEEPSEEK_API_KEY'],
  embApiKey: ['SILICONFLOW_API_KEY'],
  sfApiKey: ['SILICONFLOW_API_KEY'],
};

// 运行时配置 = 数据库配置 + 环境变量凭据。
// 注意：数据库没有记录时 getSetting 会直接返回 DEFAULT_MODEL_CONFIG 本体，
// 所以必须复制后再覆盖，不能就地修改。
export function getRuntimeConfig() {
  const cfg = { ...getModelConfig() };
  for (const [field, envNames] of Object.entries(ENV_CREDENTIAL_FIELDS)) {
    for (const name of envNames) {
      const v = (process.env[name] || '').trim();
      if (v) { cfg[field] = v; break; }
    }
  }
  return cfg;
}

// 硅基流动基础地址（语音/视觉/生图共用）
export const SF_BASE = 'https://api.siliconflow.cn/v1';

// 硅基流动 key：优先 sfApiKey，缺省回退 embedding 的 key
export function getSiliconflowKey() {
  const cfg = getRuntimeConfig();
  return cfg.sfApiKey || cfg.embApiKey || '';
}

// 启动时只补全非空的预置模型参数，不覆盖用户已有配置和凭据。
export function ensureDefaultConfig() {
  const cur = getSetting('model_config');
  if (!cur || typeof cur !== 'object') {
    setSetting('model_config', DEFAULT_MODEL_CONFIG);
    return;
  }
  let changed = false;
  for (const [k, v] of Object.entries(DEFAULT_MODEL_CONFIG)) {
    if (v !== '' && (cur[k] === undefined || cur[k] === null || cur[k] === '')) { cur[k] = v; changed = true; }
  }
  if (changed) setSetting('model_config', cur);
}

function authHeaders(cfg, isEmb = false) {
  const key = isEmb ? (cfg.embApiKey || cfg.apiKey) : cfg.apiKey;
  return { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
}

// 非流式补全（用于记忆抽取/摘要），可要求 JSON 输出
export async function complete({ messages, temperature, json = false, maxTokens, model, presencePenalty } = {}) {
  const cfg = getRuntimeConfig();
  if (!cfg.apiKey) throw new Error('未配置 API Key，请在「设置」中填写');
  const t = temperature ?? cfg.temperature;
  const m = model || cfg.model;
  if (cfg.provider === 'openai') {
    const base = cfg.baseUrl.replace(/\/$/, '');
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: authHeaders(cfg),
      body: JSON.stringify({
        model: m,
        messages,
        temperature: t,
        max_tokens: maxTokens || cfg.maxTokens,
        presence_penalty: presencePenalty,
        response_format: json ? { type: 'json_object' } : undefined,
      }),
    });
    if (!res.ok) throw new Error(`LLM 错误 ${res.status}: ${await res.text()}`);
    const data = await res.json();
    return data.choices?.[0]?.message?.content || '';
  } else if (cfg.provider === 'gemini') {
    const url = `${cfg.baseUrl.replace(/\/$/, '')}/models/${cfg.model}:generateContent?key=${cfg.apiKey}`;
    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
    const sys = messages.find((m) => m.role === 'system');
    const body = {
      contents,
      generationConfig: { temperature: t, maxOutputTokens: maxTokens || cfg.maxTokens, responseMimeType: json ? 'application/json' : 'text/plain' },
    };
    if (sys) body.systemInstruction = { parts: [{ text: sys.content }] };
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`LLM 错误 ${res.status}: ${await res.text()}`);
    const data = await res.json();
    return data.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || '';
  }
  throw new Error('不支持的 provider: ' + cfg.provider);
}

// 流式对话：逐 token 回调，返回完整文本
export async function streamChat({ messages, onToken, signal } = {}) {
  const cfg = getRuntimeConfig();
  if (!cfg.apiKey) throw new Error('未配置 API Key，请在「设置」中填写');
  if (cfg.provider === 'openai') {
    const base = cfg.baseUrl.replace(/\/$/, '');
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: authHeaders(cfg),
      body: JSON.stringify({ model: cfg.model, messages, temperature: cfg.temperature, max_tokens: cfg.maxTokens, stream: true }),
      signal,
    });
    if (!res.ok) throw new Error(`LLM 错误 ${res.status}: ${await res.text()}`);
    return await consumeSSE(res.body, onToken, (d) => d.choices?.[0]?.delta?.content);
  } else if (cfg.provider === 'gemini') {
    const url = `${cfg.baseUrl.replace(/\/$/, '')}/models/${cfg.model}:streamGenerateContent?alt=sse&key=${cfg.apiKey}`;
    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
    const sys = messages.find((m) => m.role === 'system');
    const body = { contents, generationConfig: { temperature: cfg.temperature, maxOutputTokens: cfg.maxTokens } };
    if (sys) body.systemInstruction = { parts: [{ text: sys.content }] };
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
    if (!res.ok) throw new Error(`LLM 错误 ${res.status}: ${await res.text()}`);
    return await consumeSSE(res.body, onToken, (d) => d.candidates?.[0]?.content?.parts?.map((p) => p.text).join(''));
  }
  throw new Error('不支持的 provider: ' + cfg.provider);
}

// 通用 SSE 解析：逐行 data: 提取增量
async function consumeSSE(body, onToken, pick) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') continue;
      try {
        const d = JSON.parse(payload);
        const token = pick(d);
        if (token) { full += token; onToken?.(token); }
      } catch { /* 忽略不完整分片 */ }
    }
  }
  return full;
}
