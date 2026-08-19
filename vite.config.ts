import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// GitHub Pages serves the app from https://<user>.github.io/<repo>/ so the
// asset base has to match the repo name. Override with VITE_BASE if you rename
// the repo or move to a custom domain (where base should just be "/").
export default defineConfig(({ mode }) => ({
  base: mode === 'production' ? (process.env.VITE_BASE ?? '/vefive-sales/') : '/',
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        // Charts and the Supabase client are big and change rarely — keeping
        // them in their own chunks lets the browser cache them across deploys.
        manualChunks: {
          charts: ['recharts'],
          supabase: ['@supabase/supabase-js'],
        },
      },
    },
  },
}))
