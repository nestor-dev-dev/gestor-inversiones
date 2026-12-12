import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // Rutas relativas para funcionar en cualquier repositorio de GitHub Pages sin hardcodear el nombre
  base: './',
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'node',
    globals: true,
  },
});