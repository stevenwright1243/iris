// Runs before the page loads and is the only bridge between the page and the
// main process: whatever it exposes (with `contextBridge`) shows up in the
// page. Nothing yet; ticket 11 exposes Iris core's commands and events for
// the settings window.
// See: https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts
export {};
