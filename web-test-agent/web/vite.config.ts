import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // Forward all /api/* requests to Express backend during dev
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      // Forward /reports/* for static report file links
      '/reports': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: '../src/server/public/dist',
    emptyOutDir: true,
  },
})
