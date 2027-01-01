import { defineConfig } from 'vite'

const target = 'http://127.0.0.1:' + (process.env.LICHESSDB_PORT ?? '3000')
export default defineConfig({
  server: {
    host: '127.0.0.1', port: 5173, strictPort: true,
    proxy: { '/api': { target, changeOrigin: true } },
  },
})
