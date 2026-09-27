// 全局路径与运行配置
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const ROOT = __dirname;
export const DATA_DIR = process.env.MASK_DATA_DIR || path.join(ROOT, 'data');
export const AVATARS_DIR = path.join(DATA_DIR, 'avatars');
export const BACKGROUNDS_DIR = path.join(DATA_DIR, 'backgrounds');
export const EXPRESSIONS_DIR = path.join(DATA_DIR, 'expressions');
export const AUDIO_DIR = path.join(DATA_DIR, 'audio');
export const IMAGES_DIR = path.join(DATA_DIR, 'images');
export const DB_PATH = path.join(DATA_DIR, 'mask.db');
export const PORT = process.env.PORT || 3000;
export const HTTPS_PORT = process.env.HTTPS_PORT || 3443;
export const HOST = '0.0.0.0';

import fs from 'node:fs';
for (const dir of [DATA_DIR, AVATARS_DIR, BACKGROUNDS_DIR, EXPRESSIONS_DIR, AUDIO_DIR, IMAGES_DIR]) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}
