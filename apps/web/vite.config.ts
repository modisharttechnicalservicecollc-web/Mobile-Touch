import fs from 'node:fs'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

function swCacheVersionPlugin(): Plugin {
  return {
    name: 'sw-cache-version',
    closeBundle() {
      const swDistPath = path.resolve(__dirname, 'dist', 'sw.js')
      if (!fs.existsSync(swDistPath)) return
      const content = fs.readFileSync(swDistPath, 'utf8')
      const version = Date.now().toString(36)
      fs.writeFileSync(swDistPath, content.replaceAll('__SW_CACHE_VERSION__', version), 'utf8')
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), swCacheVersionPlugin()],
})
