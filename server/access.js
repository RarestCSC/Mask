// 局域网设备首次用配对链接换取 HttpOnly Cookie；本机桌面访问无需配对。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DATA_DIR } from './config.js';

const TOKEN_FILE = path.join(DATA_DIR, 'access-token');
function loadToken() {
  if (process.env.MASK_ACCESS_TOKEN) return process.env.MASK_ACCESS_TOKEN;
  try {
    const saved = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
    if (saved) return saved;
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const created = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(TOKEN_FILE, created, { flag: 'wx', mode: 0o600 });
  return created;
}

const accessToken = loadToken();
const COOKIE_NAME = 'mask_access';

export function pairingUrl(host, port, scheme = 'http') {
  return `${scheme}://${host}:${port}/pair?token=${encodeURIComponent(accessToken)}`;
}

function isLocal(address) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

function sameToken(token) {
  if (typeof token !== 'string') return false;
  const a = Buffer.from(token);
  const b = Buffer.from(accessToken);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function hasCookie(header = '') {
  const item = header.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE_NAME}=`));
  if (!item) return false;
  return sameToken(item.slice(COOKIE_NAME.length + 1));
}

function devOriginAllowed(origin) {
  if (process.env.FRONTEND_DEV !== '1' || origin.protocol !== 'http:' || origin.port !== '5173') return false;
  if (origin.hostname === 'localhost' || origin.hostname === '127.0.0.1') return true;
  return Object.values(os.networkInterfaces()).flat().some((address) => address?.address === origin.hostname);
}

// Electron/浏览器可能用 localhost 访问，而请求 Host 是 127.0.0.1（或反过来）。
// 这两个地址都只代表本机，且必须协议和端口完全一致，不能因此放宽到局域网来源。
function sameLoopbackOrigin(origin, req) {
  const localNames = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
  const host = String(req.headers.host || '').split(':')[0];
  return origin.protocol === `${req.protocol}:`
    && origin.port === String(req.socket.localPort || (req.protocol === 'https' ? 443 : 80))
    && localNames.has(origin.hostname)
    && localNames.has(host);
}

function allowedHost(host) {
  if (!host) return false;
  const name = host.split(':')[0];
  if (name === 'localhost' || name === '127.0.0.1' || name === '[::1]') return true;
  return Object.values(os.networkInterfaces()).flat().some((address) => address?.address === name);
}

export function accessMiddleware(req, res, next) {
  // 阻止恶意域名解析到本机服务后通过同源策略读取数据（DNS rebinding）。
  if (!allowedHost(req.headers.host)) return res.status(403).json({ error: '访问地址无效' });

  // 配对诊断：不泄露 token，只报告这台设备当前处于什么状态。
  // 用于排查「某台设备能连上但一直提示未配对」。
  if (req.path === '/api/pair-status') {
    const paired = hasCookie(req.headers.cookie);
    const raw = String(req.headers.cookie || '').split(';').map((p) => p.trim()).find((p) => p.startsWith(`${COOKIE_NAME}=`));
    return res.json({
      paired,
      cookiePresent: !!raw,
      host: req.headers.host,
      remote: req.socket.remoteAddress,
      local: isLocal(req.socket.remoteAddress),
      ua: String(req.headers['user-agent'] || '').slice(0, 120),
      hint: paired
        ? '已配对。若仍提示未配对，请确认访问的是同一地址（换 IP 或换协议会重新变成未配对）。'
        : '未配对：必须用 Safari 打开完整的 /pair?token=... 链接。微信/QQ/邮件等内置浏览器不会保存 Cookie；若已在 Safari 打开过，检查「设置 → Safari → 高级 → 阻止所有 Cookie」是否关闭。',
    });
  }
  if (req.path === '/pair') {
    if (!sameToken(req.query.token)) return res.status(403).json({ error: '配对链接无效' });
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=${accessToken}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${req.secure ? '; Secure' : ''}`);
    res.setHeader('Cache-Control', 'no-store');
    return res.redirect(302, '/');
  }

  // 开发模式下 Vite 从回环地址代理请求；使用其写入的真实客户端 IP 判断是否需要配对。
  const address = isLocal(req.socket.remoteAddress) && process.env.FRONTEND_DEV === '1'
    ? (req.headers['x-mask-client-ip'] || req.socket.remoteAddress)
    : req.socket.remoteAddress;
  if (!isLocal(address) && !hasCookie(req.headers.cookie)) {
    return res.status(401).json({ error: '请使用 Mask 启动日志中的配对链接访问' });
  }

  // 同源写入检查，避免其他网页利用浏览器对本地服务发起跨站修改请求。
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin) {
    try {
      const origin = new URL(req.headers.origin);
      const expected = `${req.protocol}://${req.headers.host}`;
      if (origin.origin !== expected && !sameLoopbackOrigin(origin, req) && !devOriginAllowed(origin)) {
        return res.status(403).json({ error: '不允许跨站修改' });
      }
    } catch {
      return res.status(403).json({ error: '请求来源无效' });
    }
  }
  next();
}
