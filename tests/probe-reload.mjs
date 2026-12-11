import { launch, BASE } from './e2e-lib.mjs';
const { browser, page } = await launch();
await page.goto(BASE);
await page.waitForFunction(() => document.querySelectorAll('.game .acc').length >= 11, null, { timeout: 240000 });
const bad = [];
for (let i = 0; i < 25; i++) {
  await page.reload();
  await page.waitForSelector('.game');
  const snap = await page.evaluate(() => ({ g: document.querySelectorAll('.game').length, a: document.querySelectorAll('.game .acc').length, t: document.querySelectorAll('.page-title').length }));
  await page.waitForTimeout(400);
  const later = await page.evaluate(() => document.querySelectorAll('.game').length);
  if (snap.g !== 11 || snap.a !== 11 || snap.t !== 1) bad.push({ i, snap, later });
}
console.log('Auffälligkeiten:', JSON.stringify(bad));
await browser.close();
