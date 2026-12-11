// Erzeugt die PNG-Icons aus icons/icon.svg (einmalig, braucht Playwright)
import { chromium } from './pw.mjs';
import fs from 'node:fs';
const svg = fs.readFileSync(new URL('../icons/icon.svg', import.meta.url), 'utf8');
const b = await chromium.launch(); const p = await b.newPage();
for (const [name, size] of [['icon-180', 180], ['icon-192', 192], ['icon-512', 512], ['icon-maskable-512', 512]]) {
  await p.setViewportSize({ width: size, height: size });
  await p.setContent(`<body style="margin:0">${svg.replace('width="512" height="512"', `width="${size}" height="${size}"`)}</body>`);
  await p.screenshot({ path: new URL(`../icons/${name}.png`, import.meta.url).pathname, omitBackground: false });
}
await b.close();
