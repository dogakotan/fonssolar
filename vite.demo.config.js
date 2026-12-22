import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// Tıklanabilir demo: gerçek ekranlar, tarayıcı içindeki örnek veriyle. Canlı veritabanına bağlanmaz.
// npx vite build --config vite.demo.config.js
const relativeImages = {
  name: 'demo-relative-images', enforce: 'pre',
  transform: (code, id) => (/\/src\/.*\.jsx?$/.test(id) ? code.replace(/(["'])\/images\//g, '$1images/') : null),
}

export default defineConfig({
  root: path.resolve(__dirname, 'demo'),
  base: './',
  publicDir: path.resolve(__dirname, 'public'),
  plugins: [relativeImages, react()],
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://demo.invalid'),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('demo'),
  },
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  // Sayfa olarak yüklemesi kolay olsun diye tek betik ve tek stil dosyası.
  build: {
    outDir: path.resolve(__dirname, 'dist-demo'), emptyOutDir: true, chunkSizeWarningLimit: 6000, assetsInlineLimit: 200000, cssCodeSplit: false,
    rollupOptions: { output: { inlineDynamicImports: true, entryFileNames: 'app.js', assetFileNames: '[name][extname]' } },
  },
})
