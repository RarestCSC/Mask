import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  define: {
    // 构建版本号（时间戳）：显示在设置页，用于肉眼判断端上跑的是不是最新构建
    __BUILD_VER__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ')),
  },
  server: {
    host: true,
    port: 5173,
    proxy: { '/api': 'http://localhost:3000' },
  },
  build: { outDir: '../dist', emptyOutDir: true },
});
