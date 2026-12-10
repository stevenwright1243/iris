import { defineConfig } from 'vite';

// https://vitejs.dev/config
// Each HTML file is a page loaded into its own window: the settings window
// (`index.html`), the picture sender's hidden window, and the dictation bar.
export default defineConfig({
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
