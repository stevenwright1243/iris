import { defineConfig } from 'vite';

// https://vitejs.dev/config
export default defineConfig({
  build: {
    // `rollupOptions` (not the newer `rolldownOptions`) so this list merges
    // with the one Forge's Vite plugin sets under the same key.
    rollupOptions: {
      // Load koffi (Win32 calls) and transcribe-cpp (the speech engine) from
      // node_modules at runtime instead of bundling them, since they're
      // native modules.
      external: ['koffi', 'transcribe-cpp'],
    },
  },
});
