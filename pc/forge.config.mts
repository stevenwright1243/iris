// How Electron Forge runs, packages and builds the installer for the PC app.
// Copied from Hermit Purple; Windows only (Squirrel), since Iris runs on one
// Windows PC.
import type { ForgeConfig } from '@electron-forge/shared-types';
import { MakerSquirrel } from '@electron-forge/maker-squirrel';
import { VitePlugin } from '@electron-forge/plugin-vite';
import { FusesPlugin } from '@electron-forge/plugin-fuses';
import { FuseV1Options, FuseVersion } from '@electron/fuses';

const config: ForgeConfig = {
  packagerConfig: {
    asar: true,
    // The .exe's icon (Forge adds `.ico`); made by tools/icon/make-icons.py.
    icon: 'assets/icon',
  },
  rebuildConfig: {},
  makers: [new MakerSquirrel({ setupIcon: 'assets/icon.ico' })],
  plugins: [
    new VitePlugin({
      // Each `build` entry is bundled on its own: the main process and the
      // preload script. `entry` is an alias for `build.lib.entry` in its
      // Vite config file.
      build: [
        {
          entry: 'src/main.ts',
          config: 'vite.main.config.mts',
          target: 'main',
        },
        {
          entry: 'src/preload.ts',
          config: 'vite.preload.config.mts',
          target: 'preload',
        },
        // The picture sender's hidden window has a preload of its own.
        {
          entry: 'src/picture-preload.ts',
          config: 'vite.preload.config.mts',
          target: 'preload',
        },
        // And the dictation bar's.
        {
          entry: 'src/dictation-preload.ts',
          config: 'vite.preload.config.mts',
          target: 'preload',
        },
        // The speech engine's child process.
        {
          entry: 'src/speech-child.ts',
          config: 'vite.main.config.mts',
          target: 'main',
        },
      ],
      renderer: [
        {
          name: 'main_window',
          config: 'vite.renderer.config.mts',
        },
      ],
    }),
    // Fuses switch Electron features on or off in the packaged app, before
    // code signing.
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};

export default config;
