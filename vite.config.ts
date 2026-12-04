import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cp, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'

export default defineConfig({
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:8787',
    },
  },
  plugins: [react(), {
    name: 'copy-generated-audio',
    async writeBundle() {
      const source = resolve(process.cwd(), 'audio')
      await mkdir(source, { recursive: true })
      await cp(source, resolve(process.cwd(), 'dist/audio'), { recursive: true })
    },
  }],
})