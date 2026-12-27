import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['{apps,packages}/*/src/**/*.test.ts'],
          exclude: ['**/*.integration.test.ts'],
        },
      },
      {
        test: {
          name: 'integration',
          // Mail tests open many real connections and run close to the 5 s default.
          testTimeout: 20_000,
          include: [
            '{apps,packages}/*/src/**/*.integration.test.ts',
            'tests/**/*.integration.test.ts',
          ],
        },
      },
    ],
  },
});
