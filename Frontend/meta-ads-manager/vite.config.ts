import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()], cacheDir: '../../.cache/vite-meta-ads-manager',
  server: { host: '127.0.0.1', port: 5180, strictPort: true, proxy: { '/api': { target: `http://127.0.0.1:${loadEnv(mode, '../../Backend/meta-ads-manager', 'PORT').PORT || '4100'}`, changeOrigin: false } } },
  build: { chunkSizeWarningLimit: 1200 },
}));
