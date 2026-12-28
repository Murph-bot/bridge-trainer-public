# Bridge Leads

Opening-lead trainer at https://bridge-leads.pithelo.com. Static site, Greek by default with an English toggle.

- `bash scripts/check.sh` before a PR, with Node 24. CI runs the same script plus the browser smoke test.
- Use the `verify` skill after a UI change. It plays the app in Chrome.
- Merging to `main` deploys to production through Vercel, so ask the owner before merging.
- This repo is public. Never commit anything from `data/private/`, and never add book text, hands or titles.
- No model calls and no network calls at runtime except the visit counts in `src/ui/analytics.ts`. The About text promises that hands, leads and results stay on the device, so never send them or the deal number.
- Bridge rules live in `data/*.json`. Change the data, not the TypeScript, so a rule can be swapped without a code change.
- «Αντάμ» (opening lead) and «Μανς» (vulnerability) are deliberate terms from `data/i18n-glossary.json`, not typos.
- A new rule in `data/lead-rules.json` needs its Greek text in `src/i18n/rule-text-el.json`, or Greek users see English.
- Before a change, read `docs/PRODUCT.md`, `docs/DESIGN.md` or `docs/SECURITY.md`, whichever it touches, and update it if it stops being true.

## Parallel work

- On one machine, give each agent its own copy: `claude --worktree <name>`. Two agents in one folder overwrite each other.
- One open PR at a time for the files most changes touch: `src/i18n/app-strings.json`, `src/style.css`, `scripts/smoke.mjs`.
- Merge PRs one by one. Before each merge, bring in `main` and rerun `bash scripts/check.sh`, because two PRs can pass alone and fail together.
- Scripts that start a server must pick a free port and stop only the server they started.
