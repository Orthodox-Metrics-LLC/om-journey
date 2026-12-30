import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Build separately from the local preview. Neither the Figma plugin nor
// the preview's API and sample data are included in this artifact.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: '/om-journey/',
  publicDir: false,
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
})
