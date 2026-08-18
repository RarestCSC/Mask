// 音频转码：浏览器 MediaRecorder 产物（webm/opus 或 mp4/aac）→ 16k 单声道 wav（供 ASR）
import { spawn } from 'node:child_process';
import fs from 'node:fs';

// 打包后的 .app 双击启动时 PATH 可能不含 Homebrew 目录，需检测常见安装路径
function findFfmpeg() {
  const candidates = ['/usr/local/bin/ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/bin/ffmpeg'];
  for (const p of candidates) if (fs.existsSync(p)) return p;
  return 'ffmpeg';
}

// 硅基流动 ASR 可直接识别的格式（SenseVoice 底层 FunASR 用 ffmpeg 解码，webm/mp4 均支持）
// 实测：m4a(aac) 与 wav 直传成功；webm(opus) 为 Chrome/Electron 录音格式，同样直传
const DIRECT = ['audio/wav', 'audio/x-wav', 'audio/mp3', 'audio/mpeg', 'audio/flac', 'audio/m4a', 'audio/x-m4a', 'audio/mp4', 'audio/webm', 'audio/ogg'];

export function canDirect(mime) {
  return DIRECT.includes((mime || '').toLowerCase().split(';')[0]);
}

// 用 ffmpeg 把任意音频转成 16k 单声道 wav
export function toWav(buffer) {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn(findFfmpeg(), ['-y', '-i', 'pipe:0', '-ar', '16000', '-ac', '1', '-f', 'wav', 'pipe:1'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const chunks = [];
    ffmpeg.stdout.on('data', (c) => chunks.push(c));
    ffmpeg.stderr.on('data', () => {});
    ffmpeg.on('error', () => reject(new Error('未找到 ffmpeg，请先安装：brew install ffmpeg')));
    ffmpeg.on('close', (code) => {
      if (code !== 0) return reject(new Error('ffmpeg 转码失败'));
      resolve(Buffer.concat(chunks));
    });
    ffmpeg.stdin.write(buffer);
    ffmpeg.stdin.end();
  });
}

// 送 ASR 前的统一转换：可直接识别则原样返回，否则转 wav
export async function toWavIfNeeded(buffer, mime) {
  if (canDirect(mime)) return { buffer, mime };
  const wav = await toWav(buffer);
  return { buffer: wav, mime: 'audio/wav' };
}
