// Headless browser check against `vite preview` (built dist) on a free port: npm run smoke
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { chromium } from "playwright";
import { checkMotion } from "./motion-checks.mjs";

const OUT = ".eval-out";
mkdirSync(OUT, { recursive: true });
if (!existsSync("dist/index.html")) spawnSync("npx", ["vite", "build"], { stdio: "inherit" });

const port = await new Promise((resolve) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});
const preview = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore" });
const url = `http://127.0.0.1:${port}/`;
for (let i = 0; i < 100; i++) {
  if (await fetch(url).then((r) => r.ok, () => false)) break;
  await new Promise((r) => setTimeout(r, 200));
}

let failed = false;
const ok = (cond, msg) => {
  if (!cond) {
    failed = true;
    console.error("FAIL", msg);
  } else console.log("ok  ", msg);
};
const errors = [];
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const tid = (id) => page.locator(`[data-testid="${id}"]`);
  const settled = () => page.waitForFunction(() => document.querySelector('[data-testid="progress"]')?.style.display === "none", null, { timeout: 180000 });
  const sampleN = async () => Number((await tid("sample-n").first().textContent())?.trim());
  const forbidden = /τιμή|τιμές|Αντιμπίντ/i;

  const res = await page.goto(url);
  ok((res?.headers()["content-security-policy"] ?? "").includes("frame-ancestors 'none'"), "security headers served (CSP)");
  await tid("contract-line").waitFor();
  ok(/#s=\d+$/.test(page.url()), `opens straight into a random problem: ${page.url()}`);
  const startContract = (await tid("contract-line").textContent()) ?? "";
  ok(startContract.includes("Νότος") && startContract.includes("Δύση"), `daily problem transposes to West on lead: "${startContract.trim()}"`);
  ok((await page.locator("html").getAttribute("lang")) === "el", "Greek by default");
  const h2 = (await page.locator("h2").first().textContent()) ?? "";
  ok(/[Α-Ωα-ωά-ώ]{4,}/.test(h2), `Greek label renders: "${h2.trim()}"`);
  ok(!forbidden.test(await page.locator("body").innerText()), "no forbidden words (page)");

  // Sample hand (our own): West leads against 1NT-3NT by South; South deals so the auction reads 1NT P 3NT P P P.
  // The editor folds away beside the quiz; open it to type our own problem.
  await tid("editor-toggle").click();
  await tid("hand-input").fill("S:K9 H:Q8642 D:AJ73 C:85");
  await tid("auction-input").fill("1N P 3N P P P");
  await tid("dealer-select").selectOption("N");
  await tid("vul-select").selectOption("NS");
  const trN = (await tid("contract-line").textContent()) ?? "";
  ok(trN.includes("Νότος") && trN.includes("Δύση") && (await tid("transposed-note").count()) === 1, `dealer N transposed to West on lead: "${trN.trim()}"`);
  await tid("dealer-select").selectOption("E");
  const trENote = (await tid("transposed-note").textContent()) ?? "";
  ok(trENote.includes("ΑΔ"), `dealer E rotates vul NS -> EW: "${trENote.trim()}"`);
  await tid("dealer-select").selectOption("S");
  await tid("vul-select").selectOption("none");
  ok((await tid("transposed-note").count()) === 0, "dealer S needs no transposition note");
  ok((await tid("contract-line").textContent())?.includes("3"), "problem accepted: contract line shows 3");
  await tid("lead-KS").click();
  await tid("rating").waitFor({ timeout: 120000 });
  await settled();
  const rating = (await tid("rating").first().textContent())?.trim() ?? "";
  ok(/^(?:10|[0-9](?:\.[1-9])?)\/10$/.test(rating), `rating visible as /10 grade: ${rating}`);
  ok(/\d+%/.test((await tid("verdict").textContent()) ?? ""), "verdict keeps defeat percentage");
  const n = await sampleN();
  ok(n >= 200, `deals analysed: ${n}`);
  ok(!forbidden.test(await page.locator("body").innerText()), "no forbidden words (results)");
  ok((await tid("verdict-band").count()) === 1, "verdict banner shown");
  ok((await tid("contract-goal").count()) === 1 && ((await tid("contract-goal").textContent()) ?? "").includes("λεβέ"), "one-line contract goal shown");
  ok((await tid("lead-table").locator("thead th").count()) === 4, "leads table has 4 clean columns (no clipped sR column)");
  ok((await tid("fold-table").getAttribute("open")) === null, "desktop: leads table folds away by default");
  ok((await tid("fold-why").getAttribute("open")) === null, "desktop: rules fold away by default");
  ok((await tid("fold-trust").getAttribute("open")) === null, "desktop: trust details fold away by default");
  ok(((await tid("signal-note").textContent()) ?? "").match(/το μικρό (φύλλο )?λέει «θέλω»/) !== null, "partner's card is explained as upside-down attitude");
  ok((await tid("standard-warning").count()) === 0, "standard warning merged cleanly into principle box (no duplicate)");
  ok((await tid("trust").count()) === 1, "how-this-verdict-was-reached box shown");
  ok((await tid("next-btn").count()) === 1, "next problem button under the result");
  ok((await tid("progress-summary").count()) === 1 && ((await tid("progress-summary").textContent()) ?? "").includes("/10"), "progress panel records the problem as /10 grade");
  await page.screenshot({ path: `${OUT}/smoke-el.png`, fullPage: true });

  await tid("lang-en").click();
  ok((await page.locator("html").getAttribute("lang")) === "en", "English toggle");
  const h2en = (await page.locator("h2").first().textContent()) ?? "";
  ok(h2en.includes("Problem"), `English label renders: "${h2en.trim()}"`);
  await tid("random-btn").click();
  ok((await tid("random-info").count()) === 1, "random problem generated");
  const enContract = (await tid("contract-line").textContent()) ?? "";
  ok(enContract.includes("by South") && enContract.includes("You are West"), `English random problem has West leading: "${enContract.trim()}"`);
  const lead = page.locator('[data-testid^="lead-"]:not([data-testid^="lead-row"]):not([data-testid="lead-hint"]):not([data-testid="lead-table"])').first();
  await lead.click();
  await tid("rating").waitFor({ timeout: 120000 });
  await settled();
  const n2 = await sampleN();
  ok(n2 >= 200, `random problem analysed with ${n2} deals`);
  await page.screenshot({ path: `${OUT}/smoke-en.png`, fullPage: true });

  await tid("next-btn").click();
  ok((await tid("results").count()) === 0, "next problem clears the result");
  // Fixed deals: seed 1 has a four-round auction and a six-card suit, so it needs the most room. Greek text is the longest.
  if (!(await tid("seed-input").isVisible())) await tid("editor-toggle").click();
  await tid("seed-input").fill("1");
  await tid("seed-use-btn").click();
  await page.setViewportSize({ width: 390, height: 844 });
  const handTop = await tid("lead-hint").evaluate((el) => el.getBoundingClientRect().top + scrollY);
  await tid("lang-el").click();
  const handTopEl = await tid("lead-hint").evaluate((el) => el.getBoundingClientRect().top + scrollY);
  await tid("lang-en").click();
  ok(handTop < 900 && handTopEl < 900, `phone: the hand is near the top (English ${Math.round(handTop)}px, Greek ${Math.round(handTopEl)}px)`);
  await page.screenshot({ path: `${OUT}/smoke-phone.png`, fullPage: true });
  ok((await tid("club-instagram").getAttribute("href")) === "https://www.instagram.com/oamh_bridge/", "club footer links to Instagram");
  ok((await tid("club-logo-link").getAttribute("href")) === "https://www.instagram.com/oamh_bridge/", "club logo links to Instagram");
  ok((await tid("pithelo-link").getAttribute("href")) === "https://pithelo.com/#tools", "footer links back to pithelo.com");
  ok(await page.locator(".club-logo img").evaluate((img) => img.complete && img.naturalWidth > 0), "club logo loads");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok(overflow <= 0, `phone: no sideways scrolling (${overflow}px)`);
  const lead2 = page.locator('[data-testid^="lead-"]:not([data-testid^="lead-row"]):not([data-testid="lead-hint"]):not([data-testid="lead-table"])').first();
  await lead2.click();
  await settled();
  ok((await tid("fold-table").getAttribute("open")) === null, "phone: details fold away under the verdict");
  const next = await tid("next-btn").boundingBox();
  ok(next !== null && next.y + next.height <= 844 + 1, "phone: Next is in thumb reach");

  // West holds A62 764 983 AJ74 after 1NT-3NT: the spade ace scores well with all cards open, but it is not a normal lead.
  if (!(await tid("seed-input").isVisible())) await tid("editor-toggle").click();
  await tid("seed-input").fill("36");
  await tid("seed-use-btn").click();
  await tid("lead-AS").click();
  await tid("rating").waitFor({ timeout: 120000 });
  await settled();
  ok(((await tid("verdict-band").textContent()) ?? "") === "Unusual lead", "an unusual lead is named as one");
  ok(parseFloat((await tid("rating").first().textContent()) ?? "10") <= 6, "an unusual lead is rated 6/10 at most");
  ok(((await tid("open-cards-favourite").textContent()) ?? "").includes("With all four hands open"), "the result says when an unusual lead does better with all cards open");
  await tid("fold-table").locator("summary").first().click();
  ok(await tid("lead-table").evaluate((el) => el.getBoundingClientRect().right <= innerWidth), "phone: the leads table fits with its unusual-lead tags");
  await page.screenshot({ path: `${OUT}/smoke-unusual.png`, fullPage: true });

  // West doubled 1NT and everybody passed.
  await tid("seed-input").fill("96");
  await tid("seed-use-btn").click();
  ok(((await tid("contract-line").textContent()) ?? "").includes("1NT doubled"), "a doubled contract is written in words");
  await tid("lead-KC").click();
  await tid("rating").waitFor({ timeout: 120000 });

  await page.close();
  await checkMotion(browser, url, ok);

  ok(errors.length === 0, `no console errors${errors.length ? ": " + errors.join(" | ") : ""}`);
} catch (e) {
  failed = true;
  console.error("FAIL", e);
} finally {
  await browser.close();
  preview.kill();
}
process.exit(failed ? 1 : 0);
