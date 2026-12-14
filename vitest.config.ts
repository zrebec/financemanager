import { defineConfig } from 'vitest/config';

// Predvolené prostredie je node. Testy, ktoré potrebujú DOM, si jsdom zapínajú
// komentárom `// @vitest-environment jsdom` na prvom riadku súboru.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
