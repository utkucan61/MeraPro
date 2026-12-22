import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const buildNum = Number(process.env.GITHUB_RUN_NUMBER || '0');
const appVersion = `1.0.${buildNum}`;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  define: {
    __APP_BUILD__: JSON.stringify(buildNum),
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: 'es2020',
    rollupOptions: {
      output: {
        manualChunks: {
          maplibre: ['maplibre-gl'],
        },
      },
    },
  },
});
