import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const localServer = {
  host: '127.0.0.1',
  port: 3000,
  strictPort: true,
  cors: false,
  allowedHosts: [],
  headers: {
    'Cross-Origin-Embedder-Policy': 'credentialless',
    'Content-Security-Policy': "frame-ancestors 'none'",
  },
};

export default defineConfig({
  plugins: [react()],
  server: { ...localServer },
  preview: { ...localServer },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
