# How Bridge Leads looks and speaks

It should feel like sitting down at a card table: green felt, clear cards, nothing else asking for attention.

## Look

Colours and sizes are variables at the top of `src/style.css`. Use them, never new hex codes.

- Felt green marks the table and the one main action.
- Suits use four colours and always show their symbol, so colour is never the only signal.
- System fonts, so the page opens fast.
- Light and dark follow the device. Check both.

## Layout

- On a phone the hand is near the top, details fold away, and Next stays in thumb reach. `scripts/smoke.mjs` checks this.
- The page never scrolls sideways.
- Cards are at least 44px tall.
- West is always on lead, so players learn one view.

## Motion

Motion shows what changed and then stops. `src/ui/motion.ts` does the moving, `src/motion.css` the look, and `scripts/motion-checks.mjs` checks these rules.

- Your lead rides the rating bar and stops at its rating, in about a second. It starts once the bar is on screen.
- A bar moves on from the value it showed. It never replays because the page was redrawn.
- Cards are dealt in on a new problem. The highlight in a group of options slides to the new choice.
- Numbers and words are there at once. Nothing makes the player wait.
- No loops, no fading sections, no decoration that moves. With reduced motion set on the device, nothing moves.

## Words

- Text is in `src/i18n/app-strings.json`, with Greek and English on the same line. Change both.
- Bridge words come from `data/i18n-glossary.json`. «Αντάμ» and «Μανς» are deliberate.
  `src/i18n/bridge-terms.test.ts` rejects the words players don't use.
- Explain a lead the way a partner would after the hand: short, specific, no lecture.
