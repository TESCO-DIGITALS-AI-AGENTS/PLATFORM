import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
export default defineConfig(({ mode }) => {
  const port = loadEnv(mode, '../../Backend/video-editing', 'PORT').PORT || '4000', target = `http://127.0.0.1:${port}`;
  return { plugins: [react(), tailwindcss()], cacheDir: '../../.cache/vite-video-editing', resolve: { dedupe: ['react', 'react-dom', 'remotion'] }, server: { host: '127.0.0.1', port: 5173, proxy: { '/api': { target, changeOrigin: false }, '/media': { target, changeOrigin: false }, '/ws': { target, ws: true, changeOrigin: false } } }, build: { chunkSizeWarningLimit: 1500 } };
});
