import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';
export default defineConfig(() => ({
  plugins: [react(),tailwindcss()],
  resolve: { alias: { '@':path.resolve(import.meta.dirname,'.') } },
  server: {
    host:'127.0.0.1',
    hmr:process.env.DISABLE_HMR !== 'true',
    watch:process.env.DISABLE_HMR === 'true' ? null : {},
  },
  build: { sourcemap:false },
  worker: { format: 'es' as const },
}));
