import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
  server: {
    port: 5173,
    // El panel llama a /api sin conocer el host de la API: Vite hace de proxy
    // en desarrollo y en producción lo resuelve el servidor web.
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: true },
      '/health': { target: 'http://localhost:3000', changeOrigin: true },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    rollupOptions: {
      output: {
        // Recharts y Leaflet pesan más que el resto de la aplicación junta;
        // separarlos deja que el navegador los cachee entre despliegues.
        manualChunks: {
          graficos: ['recharts'],
          mapa: ['leaflet', 'react-leaflet'],
          react: ['react', 'react-dom', 'react-router-dom'],
        },
      },
    },
  },
});
