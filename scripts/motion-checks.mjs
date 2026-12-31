// What motion must do for the person watching it. Run by scripts/smoke.mjs.

/** Runs `act`, then samples on every frame what `read` sees, for `ms` milliseconds. */
export async function film(page, read, ms, act) {
  await page.evaluate(
    ([src, ms]) => {
      const read = (0, eval)(`(${src})`);
      window.__film = new Promise((resolve) => {
        const frames = [];
        const t0 = performance.now();
        const tick = () => {
          const v = read();
          if (v !== null) frames.push({ t: performance.now() - t0, v });
          if (performance.now() - t0 < ms) requestAnimationFrame(tick);
          else resolve(frames);
        };
        requestAnimationFrame(tick);
      });
    },
    [read.toString(), ms],
  );
  await act();
  return page.evaluate(() => window.__film);
}

/** How full the rating bar looks, 0 to 1, measured where the marker sits. */
export const ratingFill = () => {
  const bar = document.querySelector('[data-flow="bar:rating"]');
  if (!bar) return null;
  const track = bar.getBoundingClientRect();
  const mark = bar.querySelector(".bar-mark").getBoundingClientRect();
  return (mark.left - track.left) / (track.width - mark.width);
};

export const near = (a, b, by = 0.01) => Math.abs(a - b) <= by;
export const neverBack = (frames) => frames.every((f, i) => i === 0 || f.v >= frames[i - 1].v - 0.005);
export const travelMs = (frames) => frames.find((f) => near(f.v, frames.at(-1).v)).t - frames[0].t;

export async function checkMotion(browser, url, ok) {
  // Seed 36: the spade ace is an unusual lead (6/10 at most) and a club is a normal one.
  const hash = `${url}#s=36`;
  const open = async (options) => {
    const page = await browser.newPage(options);
    await page.goto(hash);
    await page.locator('[data-testid="lead-AS"]').waitFor();
    return page;
  };
  const settled = (page) => page.waitForFunction(() => document.querySelector('[data-testid="rating"]') && document.querySelector('[data-testid="progress"]').style.display === "none", null, { timeout: 60000 });
  const rating = async (page) => parseFloat(await page.locator('[data-testid="rating"]').textContent()) / 10;

  const page = await open({ viewport: { width: 1280, height: 1400 } });
  // Let the deals be solved in the background first, so the test sees one rating and not the partial ones.
  await page.waitForTimeout(6000);
  const first = await film(page, ratingFill, 2500, () => page.locator('[data-testid="lead-AS"]').click());
  await settled(page);
  const final = await rating(page);
  ok(first.length > 10 && first[0].v < 0.05, `the rating bar starts empty (${first[0]?.v.toFixed(2)})`);
  ok(near(first.at(-1)?.v, final, 0.06), `the bar stops on the rating (${first.at(-1)?.v.toFixed(2)} for ${final})`);
  ok(neverBack(first), "the bar never runs backwards on its way up");
  const ms = travelMs(first);
  ok(ms >= 300 && ms <= 1300, `the bar takes a reasonable time (${Math.round(ms)}ms)`);
  ok(((await page.locator(".verdict-banner .bar-mark").textContent()) ?? "") === "A♠", "the lead itself rides the bar");

  const again = await film(page, ratingFill, 700, () => page.locator('[data-testid="lang-en"]').click());
  ok(again.length > 5 && again.every((f) => near(f.v, first.at(-1).v)), "changing language does not replay the bar");

  const other = await film(page, ratingFill, 1500, () => page.locator('[data-testid="lead-4C"]').click());
  const start = other.find((f) => !near(f.v, first.at(-1).v, 0.001));
  ok(start && near(start.v, first.at(-1).v, 0.15) && other.at(-1).v > first.at(-1).v + 0.05, "a second lead moves the bar on from where it stood");
  await page.close();

  const still = await open({ viewport: { width: 1280, height: 1400 }, reducedMotion: "reduce" });
  await still.waitForTimeout(3000);
  const frames = await film(still, ratingFill, 800, () => still.locator('[data-testid="lead-AS"]').click());
  ok(frames.length > 5 && near(frames[0].v, frames.at(-1).v, 0.08), "reduced motion: the bar is simply there");
  ok((await still.evaluate(() => document.getAnimations().length)) === 0, "reduced motion: nothing on the page moves");
  await still.close();

  const laptop = await open({ viewport: { width: 1280, height: 720 } });
  await laptop.locator('[data-testid="lead-AS"]').click();
  await settled(laptop);
  await laptop.waitForTimeout(1500);
  const box = await laptop.locator('[data-testid="next-btn"]').boundingBox();
  ok(box && box.y > 0 && box.y + box.height <= 720, "laptop: the verdict comes into view by itself");
  await laptop.close();

  // On a phone the verdict is below the hand. The bar must wait until the player can see it.
  const phone = await open({ viewport: { width: 390, height: 700 }, reducedMotion: "no-preference" });
  await phone.waitForTimeout(3000);
  const seen = await film(
    phone,
    () => {
      const bar = document.querySelector('[data-flow="bar:rating"]');
      if (!bar) return null;
      const track = bar.getBoundingClientRect();
      const mark = bar.querySelector(".bar-mark").getBoundingClientRect();
      return { fill: (mark.left - track.left) / (track.width - mark.width), visible: track.bottom <= innerHeight };
    },
    3000,
    () => phone.locator('[data-testid="lead-AS"]').click(),
  );
  ok(seen.filter((f) => !f.v.visible).every((f) => f.v.fill < 0.02) && seen.some((f) => f.v.visible && f.v.fill < 0.2) && seen.at(-1).v.fill > 0.2, "phone: the bar waits until it is on screen");
  await phone.close();
}
