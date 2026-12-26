import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

import { cpSync, mkdirSync } from 'node:fs'
const runtime = 'public/runtime'
mkdirSync(runtime, { recursive: true })
for (const asset of ['bin', 'runtime-manifest.v1.json']) {
  cpSync('node_modules/@live-codes/clang-wasm/assets/' + asset, runtime + '/' + asset, { recursive: true })
}
cpSync('node_modules/@antonz/python-wasi/dist/python.wasm', runtime + '/python.wasm')
for (const file of [
  '@antonz/python-wasi/LICENSE',
  '@live-codes/clang-wasm/LICENSE',
  '@live-codes/clang-wasm/THIRD-PARTY-NOTICES.md',
]) {
  cpSync('node_modules/' + file, runtime + '/' + file.replaceAll('/', '-'))
}
export default defineConfig({
  base: '/',
  plugins: [vue()],
  server: {
    host: '127.0.0.1',
    fs: { deny: ['.env', '.env.*', '**/.git/**', '**/server/**', '**/api/**', '*.{crt,pem}'] },
  },
})
