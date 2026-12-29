import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // 默认走本地代理（proxy/server.js）。本地没有数据库，周报/社媒/专题看不到真实数据；
    // 想对着线上数据调前端，就用 API_TARGET=https://fansai-aihot.vercel.app npm run dev
    proxy: {
      '/api': { target: process.env.API_TARGET || 'http://localhost:8787', changeOrigin: true },
    },
  },
});
