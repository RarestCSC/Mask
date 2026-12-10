// 服务入口：聚合路由、静态托管、头像服务、跨设备监听
// 必须第一个 import：它把 --dev / --no-listen 翻译成环境变量
import './flags.js';
import express from 'express';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { PORT, HTTPS_PORT, HOST, AVATARS_DIR, BACKGROUNDS_DIR, EXPRESSIONS_DIR, AUDIO_DIR, IMAGES_DIR, ROOT } from './config.js';
import { ensureCerts, CERTS_DIR } from './certs.js';
import { accessMiddleware, pairingUrl } from './access.js';

import characters from './routes/characters.js';
import conversations from './routes/chat.js';
import memory from './routes/memory.js';
import lorebook from './routes/lorebook.js';
import settings from './routes/settings.js';
import profile from './routes/profile.js';
import personas from './routes/personas.js';
import cards from './routes/cards.js';
import cardAI from './routes/cardAI.js';
import images from './routes/images.js';
import voice from './routes/voice.js';
import dataRoutes from './routes/data.js';
import { ensureDefaultConfig } from './llm.js';

const app = express();
app.use(accessMiddleware);
app.use(express.json({ limit: '8mb' }));
app.use(express.urlencoded({ extended: true }));

// CA 证书下载（供 iPhone 信任自签证书；HTTP/HTTPS 均可用）
app.get('/api/certs/ca', (req, res) => {
  const ca = path.join(CERTS_DIR, 'ca.crt');
  if (!fs.existsSync(ca)) return res.status(404).json({ error: '证书尚未生成' });
  res.setHeader('Content-Type', 'application/x-x509-ca-cert');
  res.setHeader('Content-Disposition', 'attachment; filename="mask-ca.crt"');
  fs.createReadStream(ca).pipe(res);
});

// 头像
app.get('/api/avatar/:name', (req, res) => {
  const name = req.params.name;
  if (!/^[\w-]+\.png$/i.test(name)) return res.status(400).end();
  const fp = path.join(AVATARS_DIR, name);
  if (!fs.existsSync(fp)) return res.status(404).end();
  res.setHeader('Content-Type', 'image/png');
  fs.createReadStream(fp).pipe(res);
});

app.get('/api/background/:name', (req, res) => {
  const name = req.params.name;
  if (!/^[\w-]+\.(png|jpe?g|webp)$/i.test(name)) return res.status(400).end();
  const fp = path.join(BACKGROUNDS_DIR, name);
  if (!fs.existsSync(fp)) return res.status(404).end();
  const ext = name.split('.').pop().toLowerCase();
  res.setHeader('Content-Type', { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }[ext]);
  fs.createReadStream(fp).pipe(res);
});

app.get('/api/expression/:name', (req, res) => {
  const name = req.params.name;
  if (!/^[\w-]+\.(png|jpe?g|webp|gif)$/i.test(name)) return res.status(400).end();
  const fp = path.join(EXPRESSIONS_DIR, name);
  if (!fs.existsSync(fp)) return res.status(404).end();
  const ext = name.split('.').pop().toLowerCase();
  res.setHeader('Content-Type', { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[ext]);
  fs.createReadStream(fp).pipe(res);
});

// 音频（语音消息/通话）
const AUDIO_TYPES = { mp3: 'audio/mpeg', wav: 'audio/wav', webm: 'audio/webm' };
app.get('/api/audio/:name', (req, res) => {
  const name = req.params.name;
  if (!/^[\w-]+\.(mp3|wav|webm)$/i.test(name)) return res.status(400).end();
  const fp = path.join(AUDIO_DIR, name);
  if (!fs.existsSync(fp)) return res.status(404).end();
  const ext = name.split('.').pop().toLowerCase();
  res.setHeader('Content-Type', AUDIO_TYPES[ext] || 'application/octet-stream');
  fs.createReadStream(fp).pipe(res);
});

// 图片（聊天图片/生成图）
const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
app.get('/api/image/:name', (req, res) => {
  const name = req.params.name;
  if (!/^[\w-]+\.(png|jpe?g|webp|gif)$/i.test(name)) return res.status(400).end();
  const fp = path.join(IMAGES_DIR, name);
  if (!fs.existsSync(fp)) return res.status(404).end();
  const ext = name.split('.').pop().toLowerCase();
  res.setHeader('Content-Type', IMAGE_TYPES[ext] || 'application/octet-stream');
  fs.createReadStream(fp).pipe(res);
});

// 启动时补全模型参数（密钥由用户自行配置）
ensureDefaultConfig();

// 桌面端使用 instanceId 区分自己拉起的服务与端口上已有的其他进程。
app.get('/api/health', (req, res) => res.json({ ok: true, instanceId: process.env.MASK_INSTANCE_ID || null }));

app.use('/api/characters', characters);
app.use('/api/conversations', conversations);
app.use('/api/memories', memory);
app.use('/api/lorebook', lorebook);
app.use('/api/settings', settings);
app.use('/api/profile', profile);
app.use('/api/personas', personas);
app.use('/api/cards', cards);
app.use('/api/card-ai', cardAI);
app.use('/api/images', images);
app.use('/api/voice', voice);
app.use('/api/data', dataRoutes);

// 生产：托管前端构建产物（构建输出位于项目根 dist，而非 server/dist）
const dist = path.join(ROOT, '..', 'dist');
if (fs.existsSync(dist)) {
  // 静态资源文件名带 hash，可长缓存；index.html 必须禁缓存，
  // 否则手机浏览器（尤其 iOS Safari）会拿旧 html 引用旧 hash，导致更新不生效
  app.use(express.static(dist, { index: false, setHeaders: (res, fp) => {
    if (fp.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } }));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api')) return res.status(404).json({ error: 'not found' });
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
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
        console.log(`    [${ifc}] ${pairingUrl(ip, devPort)}`);
      } else {
        console.log(`    [${ifc}] 普通 ${pairingUrl(ip, port)}`);
        console.log(`    [${ifc}] 语音 ${pairingUrl(ip, HTTPS_PORT, 'https')}（需信任证书）`);
      }
    });
  } else {
    console.log('    未找到可用局域网 IPv4 地址');
  }
  console.log('');
  console.log('  iPhone 启用语音/通话（一次性）：');
  console.log('    1) 使用上面的普通配对链接进入后，访问 /api/certs/ca 下载证书');
  console.log('    2) 设置 → 通用 → VPN与设备管理 → 安装描述文件');
  console.log('    3) 设置 → 通用 → 关于本机 → 证书信任设置 → 完全信任 "Mask Local CA"');
  console.log('');
  // 手机打不开最常见的原因就是 Windows 防火墙没放行（尤其是网络被识别成「公用」时）。
  // 这里主动打一行提示，省得用户以为是程序坏了。
  console.log('  手机打不开？99% 是防火墙：Windows 默认拦截局域网入站请求。');
  console.log('    双击仓库根目录的「允许局域网访问.cmd」，同意 UAC 后再刷新手机页面。');
  console.log('  仍打不开就检查：手机和电脑是否同一个 Wi-Fi、路由器是否开了「AP 隔离」。');
  console.log('');
}

if (!process.env.ELECTRON_NO_LISTEN) {
  // HTTP（桌面端 / 局域网普通访问，保持不变）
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

  // HTTPS（移动端语音/通话需要 secure context，getUserMedia 才可用）
  try {
    const { cert, key } = ensureCerts();
    const httpsServer = https.createServer(
      { cert: fs.readFileSync(cert), key: fs.readFileSync(key) },
      app
    );
    httpsServer.listen(HTTPS_PORT, HOST, () => {
      console.log(`[Mask] HTTPS 已启用：https://<局域网IP>:${HTTPS_PORT}`);
    });
    httpsServer.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        console.error(`[Mask] HTTPS 端口 ${HTTPS_PORT} 已被占用，移动端语音将不可用。`);
      } else {
        console.error('[Mask] HTTPS 启动失败:', err.message);
      }
    });
  } catch (e) {
    console.error('[Mask] 自签证书生成失败，HTTPS 未启用（移动端语音不可用）:', e.message);
  }
}

export default app;
