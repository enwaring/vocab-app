import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Use relative base so GitHub Pages subpath hosting works seamlessly
export default defineConfig({
  base: './',
  plugins: [react()],
});
