// Retakes the README screenshots (docs/screenshots/*.png) from a deployed copy of the app,
// using a neutral demo setup so no personal places ever appear:
//   home = Kennedy Station (a public TTC hub), work = Scarborough Centre, you = Scarborough Centre.
//
// Usage:  npm run screenshots -- https://transitpulse-umber.vercel.app
// Needs Playwright's Chromium once:  npx playwright install chromium
import { chromium, devices } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = (process.argv[2] || 'https://transitpulse-umber.vercel.app').replace(/\/$/, '');
const out = 'docs/screenshots';
mkdirSync(out, { recursive: true });

const DEMO = {
  home: { lat: 43.7323, lon: -79.2637, label: 'Home' }, // Kennedy Station
  work: { lat: 43.7745, lon: -79.258, label: 'Work · Scarborough Centre' },
  direction: 'toWork',
};
const ME = { latitude: 43.7745, longitude: -79.258 }; // Scarborough Centre

const browser = await chromium.launch();
const ctx = await browser.newContext({
  ...devices['Pixel 7'],
  viewport: { width: 412, height: 730 },
  geolocation: ME,
  permissions: ['geolocation'],
  colorScheme: 'dark',
});
await ctx.addInitScript((demo) => {
  const key = 'transitpulse.settings.v2';
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(key) || '{}'); } catch { /* ignore */ }
  if (!saved.__demo) localStorage.setItem(key, JSON.stringify({ ...saved, ...demo, __demo: true }));
}, DEMO);

const page = await ctx.newPage();
const shot = async (name) => { await page.waitForTimeout(2500); await page.screenshot({ path: `${out}/${name}.png` }); console.log(`saved ${out}/${name}.png`); };
const tab = (label) => page.locator('nav.tabs button', { hasText: label }).click();

await page.goto(`${base}/?tab=commute`, { waitUntil: 'networkidle' });
await page.locator('text=Leave in').first().waitFor({ timeout: 30000 }).catch(() => {});
await shot('commute');

await tab('Map');
await page.locator('.map-status').waitFor();
await page.waitForTimeout(4000); // let buses load and glide in
await shot('map');

await tab('Search');
await page.getByPlaceholder(/Stop name/).fill('14766');
await page.locator('.list .row').first().click();
await shot('stop');

await page.goto(`${base}/?tab=plan`, { waitUntil: 'networkidle' });
await page.locator('.field').nth(0).click();
await page.locator('.sheet .row', { hasText: 'Home' }).first().click();
await page.locator('.field').nth(1).click();
await page.locator('.sheet .row', { hasText: 'Work' }).first().click();
await page.locator('text=Leave in').first().waitFor({ timeout: 30000 }).catch(() => {});
await shot('plan');

await browser.close();
