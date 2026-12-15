import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// In development the API, WebSocket and previews are proxied to the backend,
// so the browser talks to a single origin and no URLs are hard-coded.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = env.DEEPFORGE_BACKEND ?? 'http://127.0.0.1:8000';
  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      proxy: {
        '/api': target,
        '/preview': target,
        '/ws': { target: target.replace(/^http/, 'ws'), ws: true },
      },
    },
    build: {
      chunkSizeWarningLimit: 1600,
      rolldownOptions: {
        output: {
          advancedChunks: {
            groups: [
              { name: 'three', test: /node_modules[\\/](three|@react-three|postprocessing)/ },
              { name: 'charts', test: /node_modules[\\/](recharts|d3-)/ },
            ],
          },
        },
      },
    },
  };
});
