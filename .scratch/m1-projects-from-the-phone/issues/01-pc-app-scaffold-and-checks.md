# 01: The PC app's scaffold and checks

**What to build:** an empty PC app that builds, opens and passes its checks, set up the way Hermit Purple's is (Electron Forge + Vite + TypeScript, koffi kept external), so every later ticket starts from green. It includes the data store the spec describes (built from the generic part of Hermit Purple's app-data module, following the `app-data-safety` skill), because every feature saves into it. Parent spec: [spec.md](../spec.md).

**Blocked by:** None (can start immediately).

**Status:** done

- [x] The PC app lives in its own folder in the repo, on the current Electron and Forge (check the versions at the time), and `npm start` opens it.
- [x] Checks exist and pass: lint (oxlint), the formatter (oxfmt), a type check, and vitest with at least one real test.
- [x] The data store keeps settings in `Documents\Apps\Iris`, with an ABOUT.md (what Iris is, the repo, what each file holds), safe writes (temp file and rename), a broken file set aside with a date, field-by-field reading over defaults, and unknown fields kept on save.
- [x] The data store's tests run in a fresh temp folder each through an `IRIS_DATA_DIR` override and never touch the real folder.
- [x] A GitHub Check workflow runs the PC app's checks on a Windows runner on every push.
- [x] The project's CLAUDE.md names the exact check commands.

## Comments

**2026-12-02, done.** `pc/` on Electron 45.6.0, Forge 8.0.1, Vite 8.4.1, TypeScript 7.0.2 (the native compiler; the type check passed on it unchanged), Vitest 5.1.2, oxlint 1.96.0, oxfmt 0.81.0. `npm start` was tried with `IRIS_DATA_DIR` on a temporary folder: the placeholder window opened and the folder got its ABOUT.md. The data store is split in two: `src/app-data.ts` (the generic part: folder, ABOUT.md, safe write, set-aside, keeping unknown fields) and `src/settings.ts` (the settings shape; for now only the host's config folder, with the spec's default, since the other settings come with the tickets that use them). `src/test-data-folder.ts` gives every test a fresh temporary `IRIS_DATA_DIR`. koffi isn't installed yet, only marked external in `vite.main.config.mts`, ready for the ticket that first makes a Win32 call. npm 12 blocks install scripts it hasn't been told about; `electron-winstaller`'s (needed by `npm run make`) is allowed in `package.json`'s `allowScripts`. Electron downloads its binary on the first `npm start`, not at install.
