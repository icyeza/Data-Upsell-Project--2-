import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        // Override with API_TARGET=http://localhost:8001 to run against a
        // second backend without stopping the one on the default port.
        target: process.env.API_TARGET || 'http://localhost:8000',
        changeOrigin: true,
      }
    }
  }
})
