# 01: The PC app's scaffold and checks

**What to build:** an empty PC app that builds, opens and passes its checks, set up the way Hermit Purple's is (Electron Forge + Vite + TypeScript, koffi kept external), so every later ticket starts from green. It includes the data store the spec describes (built from the generic part of Hermit Purple's app-data module, following the `app-data-safety` skill), because every feature saves into it. Parent spec: [spec.md](../spec.md).

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] The PC app lives in its own folder in the repo, on the current Electron and Forge (check the versions at the time), and `npm start` opens it.
- [ ] Checks exist and pass: lint (oxlint), the formatter (oxfmt), a type check, and vitest with at least one real test.
- [ ] The data store keeps settings in `Documents\Apps\Iris`, with an ABOUT.md (what Iris is, the repo, what each file holds), safe writes (temp file and rename), a broken file set aside with a date, field-by-field reading over defaults, and unknown fields kept on save.
- [ ] The data store's tests run in a fresh temp folder each through an `IRIS_DATA_DIR` override and never touch the real folder.
- [ ] A GitHub Check workflow runs the PC app's checks on a Windows runner on every push.
- [ ] The project's CLAUDE.md names the exact check commands.
