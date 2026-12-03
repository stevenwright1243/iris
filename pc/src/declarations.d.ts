/// <reference types="@electron-forge/plugin-vite/forge-vite-env" />

// A picture imported with `?inline`: Vite hands over its data URL.
declare module '*.png?inline' {
  const dataUrl: string;
  export default dataUrl;
}
