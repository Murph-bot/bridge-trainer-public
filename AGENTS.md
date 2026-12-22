# Bridge Leads

Opening-lead trainer at https://bridge-leads.pithelo.com. Static site, Greek by default with an English toggle.

- `bash scripts/check.sh` before a PR, with Node 24. CI runs the same script plus the browser smoke test.
- Use the `verify` skill after a UI change. It plays the app in Chrome.
- Merging to `main` deploys to production through Vercel, so ask the owner before merging.
- This repo is public. Never commit anything from `data/private/`, and never add book text, hands or titles.
- No network calls, analytics or model calls at runtime. The About text promises users that everything runs on their computer.
- Bridge rules live in `data/*.json`. Change the data, not the TypeScript, so a rule can be swapped without a code change.
- «Αντάμ» (opening lead) and «Μανς» (vulnerability) are deliberate terms from `data/i18n-glossary.json`, not typos.
- A new rule in `data/lead-rules.json` needs its Greek text in `src/i18n/rule-text-el.json`, or Greek users see English.
