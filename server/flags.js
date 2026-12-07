// 启动标志：在其它模块读取环境变量之前先把 CLI 参数翻译成 env。
// 这样 npm 脚本不必再写 `FRONTEND_DEV=1 node ...`（Windows 下不生效）。
// ESM 按依赖顺序求值，本文件在 index.js 里第一个 import，因此一定先执行。
if (process.argv.includes('--dev')) {
  process.env.FRONTEND_DEV = '1';
}
if (process.argv.includes('--no-listen')) {
  process.env.ELECTRON_NO_LISTEN = '1';
}
