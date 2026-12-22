---
name: verify
description: Run Bridge Leads in a real browser and play it like a user. Use after any change to the UI, scoring, i18n or vercel.json, and before opening a PR.
---

# Verify Bridge Leads

1. `npm run build`. The smoke test reuses an existing `dist/`, so a stale build hides your change.
2. `npm run smoke`. It needs Chrome at `/usr/bin/google-chrome`. It serves the build, plays problems in Greek and English, checks the phone layout, and prints `ok` or `FAIL` per check.
3. Look at `.eval-out/smoke-el.png`, `.eval-out/smoke-en.png` and `.eval-out/smoke-phone.png`. The script can't judge how the page looks.

Report the `FAIL` lines word for word. If you changed something the smoke test doesn't cover, add a check for it to `scripts/smoke.mjs`.
