import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const base = process.env.VITE_BASE_PATH ?? '/';
const validBase = base.startsWith('/') && !base.startsWith('//') && base.endsWith('/')
  && !/[?#\\\s]/.test(base) && new URL(base, 'https://vite-base.invalid').pathname === base;

if (!validBase) {
  throw new Error('VITE_BASE_PATH debe ser una ruta absoluta de URL con barras inicial y final, por ejemplo /alter-cleaning-demo/.');
}

export default defineConfig({ base, plugins: [react()] });
