import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const MANUAL_CHUNK_MAP: Record<string, string> = {
  react: 'react',
  'react-dom': 'react',
  'react-router-dom': 'react',
  'react-router': 'react',
  '@tanstack/react-query': 'query',
  '@radix-ui/react-alert-dialog': 'radix',
  '@radix-ui/react-dialog': 'radix',
  '@radix-ui/react-dropdown-menu': 'radix',
  '@radix-ui/react-select': 'radix',
  '@radix-ui/react-tabs': 'radix',
  '@radix-ui/react-tooltip': 'radix',
  zod: 'forms',
  sonner: 'forms',
  qrcode: 'qr',
  jsqr: 'qr'
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@shared': path.resolve(__dirname, '../types')
    }
  },
  server: {
    port: 5173,
    strictPort: false,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true
      }
    }
  },
  build: {
    outDir: path.resolve(__dirname, '../dist/client'),
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          const normalizedId = id.replace(/\\/g, '/');
          const match = normalizedId.match(/.*(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/?]+)/);
          if (!match) return undefined;
          return MANUAL_CHUNK_MAP[match[1]];
        }
      }
    }
  }
});
