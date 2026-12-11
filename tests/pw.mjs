// Playwright laden (im Container liegt es unter /opt/node-tools bzw. global; lokal: npm i -D playwright)
import { createRequire } from 'node:module';
let req;
for (const base of ['/opt/node-tools/', process.cwd() + '/']) { try { req = createRequire(base + 'x.js'); req.resolve('playwright'); break; } catch { req = null; } }
if (!req) throw new Error('Playwright nicht gefunden');
export const { chromium, webkit, devices } = req('playwright');
