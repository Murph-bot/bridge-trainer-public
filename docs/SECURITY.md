# Security and threat model

Report a problem to info@pithelo.com. Please don't open a public issue for it.

## What we protect

- The promise to players: hands, leads and results stay on their device.
- The private data pack some developers use, which must never reach this public repository.
- The live site, because merging to `main` publishes it.

## Who might attack

- Someone who sends a crafted link to a club, hoping to run code in players' browsers.
- Someone who puts the site in a frame to trick players.
- A compromised package that ends up in the build.

The likeliest leak is our own mistake: committing private data, or counting more than we said.

## What is in place

| Threat | Protection |
| --- | --- |
| Crafted links | `src/ui/daily.ts` reads only a number, a known theme and a share mark from the address |
| Injected code and framing | The strict policy in `vercel.json` allows scripts only from this site and no frames |
| Private data in the repository | `scripts/check.sh` fails if any of it is committed, and `vite.config.ts` strips sources from the build |
| Counting too much | `src/ui/analytics.ts` sends page names only and removes the deal number, which identifies the hand |

## Risks we accept

- Vercel counts visits: page name, approximate location, device and browser type, and the site a visitor came from.
- Progress is stored unencrypted in the browser. Anyone using the same device can see it.
- Inline styles are allowed.

## Where to be careful

Ask for a second review when a change touches `vercel.json`, `vite.config.ts`, `src/ui/analytics.ts`, `src/ui/daily.ts`,
the dependencies or the GitHub workflows. If a change makes the site send anything new, change the About text in the same
pull request and ask the owner first.

## Where not to worry

There is no server, no login and no database. Scoring, layout, texts and rule data can change with one ordinary review.
