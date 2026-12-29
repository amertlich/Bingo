import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The API serves the built app from its wwwroot, so one App Service hosts both.
// In development Vite serves the app and forwards /api to the API.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: '../Bingo.Api/wwwroot',
    emptyOutDir: true,
  },
  server: {
    proxy: {
      '/api': 'http://localhost:5140',
    },
  },
})
