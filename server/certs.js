// 自签 TLS 证书管理：为移动端 HTTPS 访问生成 CA + 服务器证书。
// 移动端 Safari 的 getUserMedia（麦克风）仅在 secure context 下可用，
// 局域网 HTTP 不满足该条件，因此用自签证书提供 HTTPS。
//
// 策略：
// - CA 首次生成后永久保存在 DATA_DIR/certs，用户只需在 iPhone 信任一次；
// - 服务器证书根据当前局域网 IP 动态签发（SAN 覆盖 localhost/127.0.0.1 及全部非 internal IPv4），
//   IP 变化时自动重签，因 CA 不变，无需用户重新信任。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR } from './config.js';

export const CERTS_DIR = path.join(DATA_DIR, 'certs');

function lanIps() {
  const list = [];
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a && !a.internal && a.family === 'IPv4') list.push(a.address);
    }
  }
  return list;
}

function opensslBin() {
  for (const p of ['/usr/bin/openssl', '/opt/homebrew/bin/openssl', '/usr/local/bin/openssl']) {
    if (fs.existsSync(p)) return p;
  }
  return 'openssl';
}

function ensureDir() {
  if (!fs.existsSync(CERTS_DIR)) fs.mkdirSync(CERTS_DIR, { recursive: true });
}

function run(args, opts = {}) {
  const r = spawnSync(opensslBin(), args, { encoding: 'utf8', ...opts });
  if (r.status !== 0) {
    const msg = ((r.stderr || '') + (r.stdout || '')).trim().slice(-400);
    throw new Error('openssl 失败: ' + msg);
  }
  return r.stdout || '';
}

// 生成根 CA（仅首次，永久保存）
function genCa() {
  const caKey = path.join(CERTS_DIR, 'ca.key');
  const caCrt = path.join(CERTS_DIR, 'ca.crt');
  if (fs.existsSync(caKey) && fs.existsSync(caCrt)) return;
  ensureDir();
  run(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', caKey, '-out', caCrt, '-days', '3650', '-sha256', '-subj', '/CN=Mask Local CA']);
}

// 用 CA 签发服务器证书（SAN 覆盖当前局域网 IP）
function genServerCert() {
  ensureDir();
  const caKey = path.join(CERTS_DIR, 'ca.key');
  const caCrt = path.join(CERTS_DIR, 'ca.crt');
  const key = path.join(CERTS_DIR, 'server.key');
  const csr = path.join(CERTS_DIR, 'server.csr');
  const crt = path.join(CERTS_DIR, 'server.crt');
  const srl = path.join(CERTS_DIR, 'ca.srl');

  const alt = ['DNS:localhost', 'IP:127.0.0.1', ...lanIps().map((ip) => `IP:${ip}`)];
  const san = alt.join(',');

  run(['genrsa', '-out', key, '2048']);
  run(['req', '-new', '-key', key, '-out', csr, '-subj', '/CN=localhost']);
  // SAN 扩展写入临时文件再交给 -extfile：读 /dev/stdin 依赖父进程 stdin，
  // stdin 关闭时会直接报错，为 /dev/null 时还会静默签出不含 SAN 的证书。
  const ext = path.join(CERTS_DIR, 'server.ext');
  fs.writeFileSync(ext, `subjectAltName=${san}\n`);
  run(['x509', '-req', '-in', csr, '-CA', caCrt, '-CAkey', caKey, '-CAcreateserial', '-out', crt, '-days', '825', '-sha256', '-extfile', ext]);
  for (const f of [csr, srl, ext]) { try { fs.unlinkSync(f); } catch { /* 忽略 */ } }
}

// 判断现有服务器证书是否已覆盖当前所有局域网 IP
function certCoversIps() {
  const crt = path.join(CERTS_DIR, 'server.crt');
  if (!fs.existsSync(crt)) return false;
  const out = run(['x509', '-in', crt, '-noout', '-text']);
  return lanIps().every((ip) => out.includes(ip));
}

// 确保证书就绪，返回各文件路径
export function ensureCerts() {
  genCa();
  if (!certCoversIps()) genServerCert();
  return {
    ca: path.join(CERTS_DIR, 'ca.crt'),
    cert: path.join(CERTS_DIR, 'server.crt'),
    key: path.join(CERTS_DIR, 'server.key'),
  };
}

export function getLanIps() {
  return lanIps();
}
