import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: true,
    port: 3000,
  },
  build: {
    target: 'es2020',
    minify: 'terser',
    rollupOptions: {
      input: {
        game: 'index.html',
        graphicsPreview: 'graphics-preview.html',
      },
    },
    terserOptions: {
      compress: {
        drop_console: true,
      },
    },
  },
  optimizeDeps: {
    exclude: ['@mediapipe/tasks-vision'],
  },
});
