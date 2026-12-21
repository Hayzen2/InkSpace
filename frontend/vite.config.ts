import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { resolveCloudAdapter } from './src/lib/services/adapters.ts'

export default defineConfig(({ mode }) => {
  // VITE_* from the shell, .env and .env.local (frontend/.env.example lists them).
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  // Fail the build, dev server and preview on an unknown adapter instead of shipping a broken bundle.
  resolveCloudAdapter(env.VITE_CLOUD_ADAPTER)
  return {
    plugins: [vue(), tailwindcss()],
    server: {
      host: '0.0.0.0',
      port: 5173,
      strictPort: true,
      proxy: {
        // `vite preview` inherits this proxy.
        '/api': env.VITE_API_PROXY_TARGET || 'http://localhost:8080',
      },
    },
  }
})
