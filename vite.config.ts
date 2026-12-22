import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  build: {
    lib: {
      entry: 'src/index.ts',
      formats: ['es'],
      fileName: () => 'vue-html-editor.js',
      cssFileName: 'style',
    },
    rollupOptions: { external: ['vue', 'dompurify'] },
  },
  test: { environment: 'jsdom', include: ['tests/**/*.test.ts'] },
})
