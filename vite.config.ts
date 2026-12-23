import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
/** `vite build` makes the GitHub Pages site. `vite build --mode single` makes one self-contained HTML file. */
export default defineConfig(({ mode }) => ({ base: './', plugins: mode === 'single' ? [viteSingleFile()] : [], build: { target: 'es2022', chunkSizeWarningLimit: 2500, outDir: mode === 'single' ? 'dist-single' : 'dist' }, worker: { format: 'iife' } }));
