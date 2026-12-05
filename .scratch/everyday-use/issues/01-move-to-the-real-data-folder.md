# 01: The everyday PC app on the real data folder

**What to build:** move the user's live Iris data from the trial's scratch folder to `Documents\Apps\Iris`, and run their everyday PC app on it. Parent spec: [spec.md](../spec.md).

**Status:** needs-triage

**Blocked by:** none

- [ ] Choose how the everyday app runs: the installed build (Squirrel, `npm run make`) as a login item with `--hidden`, as getting-started.md's tool choices plan, or `npm start` on the real folder until then. The installed build has its own `electron.exe`, so Windows Firewall may ask again: the user must be at the PC to answer.
- [ ] Copy (not move) `settings.json` from the trial's folder into `Documents\Apps\Iris`, with the user's go-ahead and while the trial's app is stopped, so neither writes meanwhile; the app writes its ABOUT text itself. Leave `logs\` behind: it holds the projects' output, SillyTavern's chat among it.
- [ ] Stop the trial (`phone-trial.ps1 stop`, without `-EndProjects`, so the user's projects keep running), start the everyday app, and check from the phone that the grid, projects and thread watch are all there.
- [ ] Update CLAUDE.md's Data line (it says the everyday app runs on a trial's folder) and docs/agents/phone-trial.md step 6 (a trial running is often what the user uses every day).
