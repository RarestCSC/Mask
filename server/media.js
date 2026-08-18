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

// NSFW 生图：stablediffusionapi.com 无审核通道
async function genNsfw(prompt, negativePrompt) {
  const cfg = getModelConfig();
  if (!cfg.nsfwImgApiKey) throw new Error('未配置 NSFW 生图 API Key');
  const res = await fetch('https://stablediffusionapi.com/api/v4/dreambooth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      key: cfg.nsfwImgApiKey,
      model_id: cfg.nsfwImgModel || 'nsfw',
      prompt,
      negative_prompt: negativePrompt || null,
      width: '512',
      height: '768',
      samples: '1',
      num_inference_steps: '30',
      guidance_scale: '7.5',
      safety_checker: 'no',
      enhance_prompt: 'yes',
      seed: null,
    }),
  });
  if (!res.ok) throw new Error(`NSFW 生图失败 ${res.status}: ${await res.text()}`);
  const data = await res.json();
  let url = null;
  if (Array.isArray(data.output)) url = data.output[0];
  else if (typeof data.output === 'string') url = data.output;
  else if (data.images?.[0]?.url) url = data.images[0].url;
  if (!url) throw new Error('NSFW 生图失败：未返回图片');
  const imgRes = await fetch(url);
  if (!imgRes.ok) throw new Error('下载生成图失败');
  return saveImage(Buffer.from(await imgRes.arrayBuffer()));
}

// 生图统一入口
export async function generateImage({ prompt, negativePrompt, nsfw = false, size }) {
  if (nsfw) return genNsfw(prompt, negativePrompt);
  return genSiliconflow(prompt, negativePrompt, size);
}
