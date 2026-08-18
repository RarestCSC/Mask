// Electron 预加载脚本（CommonJS）：暴露少量安全接口给渲染进程
const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('maskDesktop', {
  platform: 'desktop',
});
