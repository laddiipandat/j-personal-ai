import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    // pdf.js uses modern JavaScript features.
    target: 'es2022',
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
});
