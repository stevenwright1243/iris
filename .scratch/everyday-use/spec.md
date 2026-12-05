# Iris for everyday use

The user uses Iris every day, but the PC app they use is a phone trial: `npm start`'s Electron on a scratch data folder under Temp (`tools/phone-trial.current` names it), started by `tools/phone-trial.ps1`. Their shortcut grid, projects and thread watch live there, where a reboot's or a cleanup's emptying of Temp can delete them, and nothing starts it at sign-in. `Documents\Apps\Iris`, the data folder the app is built for (`pc/src/app-data.ts`), doesn't exist yet (2026-12-05). Found in the AI stack's retro.

The aim: the user's everyday PC app runs on `Documents\Apps\Iris`, so trials go back to being trials.

Tickets: [issues/](issues/).
