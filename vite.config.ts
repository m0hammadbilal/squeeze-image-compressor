import { defineConfig } from 'vite';
export default defineConfig({
  worker: { format: 'es' },
  build: { assetsInlineLimit: 0, rollupOptions: { input: { main: 'index.html', admin: 'admin.html' } } }
});
