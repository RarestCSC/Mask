// 用户资料 API：昵称、头像、主题等用户级数据。
// 关键点：这些数据必须存服务端（SQLite settings 表），而不是浏览器 localStorage，
// 这样 PC（Electron）和移动端（浏览器）连接同一个本地服务时，用户资料才能跨设备同步。
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { AVATARS_DIR } from '../config.js';
import { getSetting, setSetting } from '../db.js';

const router = express.Router();

const KEY = 'user_profile';
const AVATAR_FILE = 'user-avatar.png';
const DEF = { nickname: '我', avatar: null, theme: null };

function read() {
  const cur = getSetting(KEY, {});
  return { ...DEF, ...(cur || {}) };
}

function write(patch) {
  const next = { ...read(), ...patch };
  setSetting(KEY, next);
  return next;
}

// 把 data:image/png;base64,... 解码并落盘为固定文件名，返回文件名供前端通过 /api/avatar 访问
function saveAvatarFile(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const m = dataUrl.match(/^data:image\/\w+;base64,(.+)$/);
  if (!m) return null;
  try {
    const buf = Buffer.from(m[1], 'base64');
    fs.writeFileSync(path.join(AVATARS_DIR, AVATAR_FILE), buf);
    return AVATAR_FILE;
  } catch {
    return null;
  }
}

router.get('/', (req, res) => {
  res.json(read());
});

router.post('/', (req, res) => {
  const incoming = req.body || {};
  const patch = {};
  if (typeof incoming.nickname === 'string') {
    patch.nickname = incoming.nickname.trim().slice(0, 20) || '我';
  }
  if (incoming.avatar !== undefined) {
    // 前端可能传来 dataURL（刚上传的新图）或已存的文件名
    if (typeof incoming.avatar === 'string' && incoming.avatar.startsWith('data:')) {
      patch.avatar = saveAvatarFile(incoming.avatar) || read().avatar;
    } else if (incoming.avatar === null) {
      patch.avatar = null;
    } else if (typeof incoming.avatar === 'string') {
      patch.avatar = incoming.avatar;
    }
  }
  if (incoming.theme === 'light' || incoming.theme === 'dark') {
    patch.theme = incoming.theme;
  }
  res.json(write(patch));
});

export default router;
