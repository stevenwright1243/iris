import { defineConfig } from 'vite';

// https://vitejs.dev/config
// Each HTML file is a page loaded into its own window: the settings window
// (`index.html`), the picture sender's hidden window, and the dictation bar.
export default defineConfig({
  // Served (and packaged) beside the pages: the voice sense's numbers, for
  // the dictation bar.
  publicDir: '../voice-sense/assets',
  build: {
    rolldownOptions: {
      input: {
        main: 'index.html',
        pictureSender: 'picture-sender.html',
        dictationBar: 'dictation-bar.html',
      },
    },
  },
});
