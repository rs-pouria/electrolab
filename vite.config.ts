import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Use relative base path so assets resolve cleanly on GitHub Pages subpaths
export default defineConfig({
  base: './',
  plugins: [react()],
})
