// Electron 主进程：单独启动一个 Node 22 子进程跑 Express 服务（需要 node:sqlite），
// 本进程只负责承载桌面窗口。这样 node:sqlite 在 Electron 内置的 Node 20 之外运行。
const { app, BrowserWindow, dialog } = require('electron');
const path = require('node:path');
const { spawn } = require('node:child_process');

// 若环境错误地把 Electron 设为 Node 模式，会导致 require('electron') 失败，必须清除
if (process.env.ELECTRON_RUN_AS_NODE) delete process.env.ELECTRON_RUN_AS_NODE;

const ROOT = path.join(__dirname, '..');
const PORT = process.env.PORT || 3000;

let mainWindow;
let serverProc;

function findNodeBin() {
  if (process.env.MASK_NODE_BIN) return process.env.MASK_NODE_BIN;
  const fs = require('node:fs');
  const candidates = [
    '/Users/rarestcsc/.workbuddy/binaries/node/versions/22.22.2/bin/node',
    '/opt/homebrew/bin/node',
    '/usr/local/bin/node',
  ];
  for (const p of candidates) if (fs.existsSync(p)) return p;
  return 'node';
}

// 释放被占用的端口：关闭任何遗留的 Mask 后端服务进程（多为上次关窗未退出的孤儿进程）
function freePort(port) {
  return new Promise((resolve) => {
    if (process.env.MASK_NO_PORT_FREE) return resolve();
    try {
      const { execSync } = require('node:child_process');
      const out = execSync(`lsof -ti tcp:${port} -sTCP:LISTEN 2>/dev/null || true`).toString().trim();
      const pids = out.split('\n').filter(Boolean).map(Number);
      if (pids.length) {
        pids.forEach((p) => { try { process.kill(p, 'SIGTERM'); } catch { /* 已退出 */ } });
      }
    } catch { /* 忽略 */ }
    resolve();
  });
}

function startServer() {
  return new Promise((resolve, reject) => {
    const nodeBin = findNodeBin();
    const serverEntry = path.join(ROOT, 'server', 'index.js');
    // 清理可能从 npm 脚本继承来的 ELECTRON_NO_LISTEN / ELECTRON_RUN_AS_NODE，避免服务器不监听
    const env = { ...process.env };
    delete env.ELECTRON_NO_LISTEN;
    delete env.ELECTRON_RUN_AS_NODE;

    // 打包后：数据目录迁移到用户目录（.app 内只读，SQLite 无法写入）；开发模式保持 server/data
    if (app.isPackaged) {
      try {
        const fs = require('node:fs');
        const dataDir = path.join(app.getPath('userData'), 'data');
        const srcDir = path.join(ROOT, 'server', 'data');
        if (fs.existsSync(srcDir) && !fs.existsSync(path.join(dataDir, 'mask.db'))) {
          fs.mkdirSync(dataDir, { recursive: true });
          for (const f of fs.readdirSync(srcDir)) {
            const s = path.join(srcDir, f);
            const d = path.join(dataDir, f);
            try {
              if (fs.statSync(s).isDirectory()) fs.cpSync(s, d, { recursive: true });
              else fs.copyFileSync(s, d);
            } catch { /* 忽略单个文件 */ }
          }
        }
        env.MASK_DATA_DIR = dataDir;
      } catch (e) { console.error('数据目录迁移失败', e.message); }
    }

    let stderrBuf = '';
    let done = false;

    const launch = () => {
      serverProc = spawn(nodeBin, ['--experimental-sqlite', serverEntry], {
        cwd: ROOT,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      serverProc.stdout.on('data', (d) => process.stdout.write(`[server] ${d}`));
      serverProc.stderr.on('data', (d) => {
        stderrBuf += d.toString();
        process.stderr.write(`[server] ${d}`);
      });
      serverProc.on('error', (e) => { if (!done) reject(e); });
      serverProc.on('exit', (code) => {
        if (done) return;
        const isPort = stderrBuf.includes('EADDRINUSE') || stderrBuf.includes('address already in use');
        const msg = isPort
          ? `端口 ${PORT} 仍被占用，无法启动后端。请先关闭占用该端口的程序后重试。`
          : `后端服务已退出（退出码 ${code}）。\n${stderrBuf.slice(-800)}`;
        reject(new Error(msg));
      });
    };

    // 启动前先释放可能残留的端口占用（解决「关窗后服务未退出」导致的 EADDRINUSE）
    (async () => {
      await freePort(PORT);
      await new Promise((r) => setTimeout(r, 600));
      launch();
    })();

    // 轮询端口，直到服务就绪
    const startedAt = Date.now();
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`http://localhost:${PORT}/api/characters`);
        if (res.ok) {
          clearInterval(timer);
          done = true;
          // 服务就绪后，替换 exit 监听器：仅在窗口仍存在时提示意外停止
          serverProc.removeAllListeners('exit');
          serverProc.on('exit', () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              dialog.showErrorBox('Mask 后端已退出', '本地服务意外停止，请重启应用。');
            }
          });
          resolve();
          return;
        }
      } catch { /* 还没起来 */ }
      if (Date.now() - startedAt > 25000) {
        clearInterval(timer);
        done = true;
        reject(new Error(`服务在 25 秒内未能启动。\n${stderrBuf.slice(-800)}`));
      }
    }, 300);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 780,
    minWidth: 900,
    minHeight: 600,
    title: 'Mask',
    titleBarStyle: 'hiddenInset',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const load = async (retries = 0) => {
    try {
      await mainWindow.loadURL(`http://localhost:${PORT}/?desktop=1`);
    } catch (e) {
      if (retries < 10) {
        setTimeout(() => load(retries + 1), 400);
      } else {
        dialog.showErrorBox('Mask 启动失败', `无法加载主窗口：${e.message}\n请检查本地服务是否正常运行。`);
      }
    }
  };
  load();
  mainWindow.on('closed', () => { mainWindow = null; });
}

app.whenReady().then(async () => {
  if (process.platform === 'darwin') {
    app.dock.setIcon(path.join(__dirname, 'assets', 'icon.png'));
  }
  try {
    await startServer();
    createWindow();
  } catch (e) {
    console.error('服务启动失败:', e.message);
    dialog.showErrorBox('Mask 服务启动失败', e.message);
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  // 无论何种平台，关掉所有窗口时一并结束后端服务并退出，避免服务在后台残留占用端口
  if (serverProc) { try { serverProc.kill('SIGTERM'); } catch { /* 已退出 */ } }
  app.quit();
});

app.on('will-quit', () => {
  if (serverProc) { try { serverProc.kill('SIGTERM'); } catch { /* 已退出 */ } }
});
