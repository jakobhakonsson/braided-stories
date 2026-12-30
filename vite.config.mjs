import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
// base './': the page is opened from disk, so its links must be relative.
export default defineConfig({ base: './', plugins: [react()], build: { target: 'chrome140', chunkSizeWarningLimit: 2000 } })
