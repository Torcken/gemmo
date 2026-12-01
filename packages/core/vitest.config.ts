/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Gemmo: do not collect compiled tests from dist under Vitest 4.
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    reporters: ['default', 'junit'],
    testTimeout: 60000,
    hookTimeout: 60000,
    pool: 'forks',
    silent: true,
    setupFiles: ['./test-setup.ts'],
    globalSetup: ['../../scripts/tests/unit-home-setup.ts'],
    outputFile: {
      junit: 'junit.xml',
    },
    coverage: {
      enabled: true,
      provider: 'v8',
      reportsDirectory: './coverage',
      include: ['src/**/*'],
      reporter: [
        ['text', { file: 'full-text-summary.txt' }],
        'html',
        'json',
        'lcov',
        'cobertura',
        ['json-summary', { outputFile: 'coverage-summary.json' }],
      ],
    },
    // Gemmo: Vitest 4 configures workers directly.
    maxWorkers: 4,
  },
});
