import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

const apiPort = process.env.API_PORT ?? '3300';

const root = fileURLToPath(new URL('../..', import.meta.url));

// Vite refuses hostnames it does not know, so allow the one people are told to open.
function publicHosts(mode: string): string[] {
  const url = loadEnv(mode, root, 'PUBLIC_URL').PUBLIC_URL;
  return url ? [new URL(url.includes('://') ? url : `https://${url}`).hostname] : [];
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    allowedHosts: publicHosts(mode),
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${apiPort}`,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
}));
