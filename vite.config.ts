import { defineConfig } from 'vite';

// Relatívna base: build funguje na zrebec.github.io/financemanager/ aj lokálne.
// Verziu dá npm do prostredia pri `npm run build` aj `npm run dev`; bez npm ostane prázdna.
export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? ''),
  },
});
