# Hermit Purple lives inside Iris, and replaces the old app

Hermit Purple began as an app of its own (`C:\AI\hermit-purple`, Electron): its phone view, drawn on the PC on Apollo's phone-shaped virtual display and watched through Artemis, showed the LG with quadrant buttons, a zoom pad, a keys bar and a settings panel. Iris took it over as a page of its phone app (ADR 0001, ADR 0002), first called the Picture page and named Hermit Purple on 2026-12-04. On 2026-12-05 the user settled it: the page has replaced the old app, which is retired.

The page is a part of Iris, not a plugin. Iris's shortcuts and the AI stack's engines are plugged in by settings (an entry in a list); Hermit Purple is code on both halves, sharing everything Iris is: the PC link and its one connection over Tailscale, the allowed phone, Iris core and its Windows port, and the PC app's picture sender. There is no plugin interface to put it behind, and none is wanted: it would be a seam with one adapter.

## Considered options

- **Keep the old app running beside Iris**: rejected. Two apps controlling one PC, each with its own connection, settings and quadrant apps; features asked for in one landed in the other (a request for this page was first started in the old project, 2026-12-05).
- **Make Hermit Purple a plugin of Iris** (its own module with a narrow interface Iris loads): rejected for now. It uses most of what Iris is, so the interface would be nearly all of Iris; worth reopening only if a second page like it comes along.

## Consequences

- New Hermit Purple features are built in Iris: the phone app's `ui/picture/` and `data/Picture*`, the PC app's `pc/src/picture*.ts`, `quadrant-apps.ts`, `window-mover.ts` and their neighbours, and `picture-helper/`.
- `C:\AI\hermit-purple` stays for reference (its PC-side code was ported from it), marked retired, archived on GitHub and in T3 Code. Nothing starts it at sign-in (checked 2026-12-05).
- In GLOSSARY.md, "Hermit Purple (the page)" is Iris's page; the old app is "the old Hermit Purple app".
