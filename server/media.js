// 多模态能力：识图（视觉模型旁路）+ 生图（普通硅基流动 / NSFW 第三方）
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { IMAGES_DIR } from './config.js';
import { SF_BASE, getSiliconflowKey, getModelConfig } from './llm.js';

function sfHeaders() {
  return { Authorization: `Bearer ${getSiliconflowKey()}`, 'Content-Type': 'application/json' };
}

function saveImage(buffer) {
  const file = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.png`;
  fs.writeFileSync(path.join(IMAGES_DIR, file), buffer);
  return file;
}

// 识图：把图片转 base64 送给视觉模型，返回简体中文描述（旁路注入文本上下文，不替换主对话模型）
export async function describeImage(buffer, mime, hint) {
  const cfg = getModelConfig();
  const key = getSiliconflowKey();
  if (!key) throw new Error('未配置硅基流动 API Key，无法识图');
  const b64 = buffer.toString('base64');
  const res = await fetch(`${SF_BASE}/chat/completions`, {
    method: 'POST',
    headers: sfHeaders(),
    body: JSON.stringify({
      model: cfg.visionModel || 'Qwen/Qwen3-VL-8B-Instruct',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: `请用简体中文客观描述这张图片的关键内容${hint ? '，重点：' + hint : ''}。直接描述，不要任何解释。` },
            { type: 'image_url', image_url: { url: `data:${mime || 'image/png'};base64,${b64}` } },
          ],
        },
      ],
    }),
  });
  if (!res.ok) throw new Error(`识图失败 ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content || '';
}

// 普通生图：硅基流动 /images/generations，返回落盘文件名
async function genSiliconflow(prompt, negativePrompt, size) {
  const cfg = getModelConfig();
  const key = getSiliconflowKey();
  if (!key) throw new Error('未配置硅基流动 API Key，无法生图');
  const res = await fetch(`${SF_BASE}/images/generations`, {
    method: 'POST',
    headers: sfHeaders(),
    body: JSON.stringify({
      model: cfg.imgModel || 'Qwen/Qwen-Image',
      prompt,
      negative_prompt: negativePrompt || undefined,
      image_size: size || '1024x1024',
    }),
  });
  if (!res.ok) throw new Error(`生图失败 ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const url = data.images?.[0]?.url || data.data?.[0]?.url;
  if (!url) throw new Error('生图失败：未返回图片');
  const imgRes = await fetch(url);
  if (!imgRes.ok) throw new Error('下载生成图失败');
  return saveImage(Buffer.from(await imgRes.arrayBuffer()));
}

// NSFW 生图：默认走 stablediffusionapi.com 的无审核通道；
// 如果配置了其它地址（自建 SD-WebUI / ComfyUI 桥 / 任何 OpenAI 兼容生图服务），
// 就按 OpenAI images/generations 的形状调用，方便彻底绕开云端审查。
async function genNsfw(prompt, negativePrompt, size) {
  const cfg = getModelConfig();
  if (!cfg.nsfwImgApiKey) throw new Error('未配置 NSFW 生图 API Key');
  const base = (cfg.nsfwImgBaseUrl || 'https://stablediffusionapi.com/api/v4/dreambooth').replace(/\/$/, '');
  const [width, height] = String(size || '768x1024').split('x').map((n) => parseInt(n, 10) || 0);
  const w = width || 768;
  const h = height || 1024;

  const isLegacy = /stablediffusionapi\.com/i.test(base);
  let url = base;
  let body;
  if (isLegacy) {
    body = {
      key: cfg.nsfwImgApiKey,
      model_id: cfg.nsfwImgModel || 'nsfw',
      prompt,
      negative_prompt: negativePrompt || null,
      width: String(w),
      height: String(h),
      samples: '1',
      num_inference_steps: '30',
      guidance_scale: '7.5',
      safety_checker: 'no',
      enhance_prompt: 'no',
      seed: null,
    };
  } else {
    url = /\/images\/generations$/.test(base) ? base : `${base}/images/generations`;
    body = {
      model: cfg.nsfwImgModel || 'sd',
      prompt,
      negative_prompt: negativePrompt || undefined,
      size: `${w}x${h}`,
      n: 1,
    };
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.nsfwImgApiKey}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(180000),
  });
  if (!res.ok) throw new Error(`NSFW 生图失败 ${res.status}: ${await res.text()}`);
  const data = await res.json();
  let imgUrl = null;
  if (Array.isArray(data.output)) imgUrl = data.output[0];
  else if (typeof data.output === 'string') imgUrl = data.output;
  else if (data.images?.[0]?.url) imgUrl = data.images[0].url;
  else if (data.data?.[0]?.url) imgUrl = data.data[0].url;
  else if (data.data?.[0]?.b64_json) {
    return saveImage(Buffer.from(data.data[0].b64_json, 'base64'));
  }
  if (!imgUrl) throw new Error('NSFW 生图失败：未返回图片');
  const imgRes = await fetch(imgUrl);
  if (!imgRes.ok) throw new Error('下载生成图失败');
  return saveImage(Buffer.from(await imgRes.arrayBuffer()));
}

// 生图统一入口
export async function generateImage({ prompt, negativePrompt, nsfw = false, size }) {
  if (nsfw) return genNsfw(prompt, negativePrompt, size);
  return genSiliconflow(prompt, negativePrompt, size);
}
