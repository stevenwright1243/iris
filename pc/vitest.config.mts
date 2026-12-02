import { defineConfig } from 'vitest/config';

// https://vitest.dev/config
export default defineConfig({
  test: {
    // Points IRIS_DATA_DIR at a fresh temporary folder for every test, so no
    // test can reach the user's real `Documents\Apps\Iris`.
    setupFiles: ['src/test-data-folder.ts'],
  },
});
