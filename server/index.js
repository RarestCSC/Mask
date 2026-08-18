// 服务入口：聚合路由、静态托管、头像服务、跨设备监听
import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PORT, HOST, AVATARS_DIR, ROOT } from './config.js';

import characters from './routes/characters.js';
import conversations from './routes/chat.js';
import memory from './routes/memory.js';
import lorebook from './routes/lorebook.js';
import settings from './routes/settings.js';
import profile from './routes/profile.js';
import cards from './routes/cards.js';
import { ensureDefaultConfig } from './llm.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '8mb' }));
app.use(express.urlencoded({ extended: true }));

// 头像
app.get('/api/avatar/:name', (req, res) => {
  const name = req.params.name;
  if (!/^[\w-]+\.png$/i.test(name)) return res.status(400).end();
  const fp = path.join(AVATARS_DIR, name);
  if (!fs.existsSync(fp)) return res.status(404).end();
  res.setHeader('Content-Type', 'image/png');
  fs.createReadStream(fp).pipe(res);
});

// 启动时确保预置模型/Embedding 配置已落库（DeepSeek 对话 + 硅基流动 Embedding）
ensureDefaultConfig();

app.use('/api/characters', characters);
app.use('/api/conversations', conversations);
app.use('/api/memories', memory);
app.use('/api/lorebook', lorebook);
app.use('/api/settings', settings);
app.use('/api/profile', profile);
app.use('/api/cards', cards);

// 生产：托管前端构建产物（构建输出位于项目根 dist，而非 server/dist）
const dist = path.join(ROOT, '..', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api')) return res.status(404).json({ error: 'not found' });
    res.sendFile(path.join(dist, 'index.html'));
  });
}

// 错误兜底
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message || '服务器错误' });
});

function getLanIps() {
  const list = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs) {
      if (a.internal || a.family !== 'IPv4') continue;
      list.push({ interface: name, ip: a.address });
    }
  }
  return list;
}

export const serverApp = app;

function printStartBanner(port, mode = 'prod') {
  const ips = getLanIps();
  const devPort = 5173;
  console.log('');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('  欢迎使用 Mask 本地 AI 角色扮演系统');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('');
  console.log('  移动端浏览器访问地址');
  if (ips.length) {
    ips.forEach(({ interface: ifc, ip }) => {
      if (mode === 'dev') {
        console.log(`    [${ifc}] http://${ip}:${devPort}`);
      } else {
        console.log(`    [${ifc}] http://${ip}:${port}`);
      }
    });
  } else {
    console.log('    未找到可用局域网 IPv4 地址');
  }
  console.log('');
}

if (!process.env.ELECTRON_NO_LISTEN) {
  const server = app.listen(PORT, HOST, () => {
    printStartBanner(PORT, process.env.FRONTEND_DEV === '1' ? 'dev' : 'prod');
  });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\n[Mask] 端口 ${PORT} 已被占用（EADDRINUSE）。`);
      console.error('请先关闭占用该端口的程序，或设置其它端口：PORT=3100 npm start\n');
    } else {
      console.error('[Mask] 服务启动失败:', err);
    }
    process.exit(1);
  });
}

export default app;
