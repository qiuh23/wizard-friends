import { readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from '@playwright/test';

const cardsDir = resolve(process.cwd(), 'src/assets/cards');
const svgs = readdirSync(cardsDir).filter(f => f.endsWith('.svg')).sort();
if (svgs.length !== 54) throw new Error(`Expected 54 card SVGs, found ${svgs.length}`);

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 320, height: 480 }, deviceScaleFactor: 2 });
const page = await context.newPage();

let totalSvg = 0, totalWebp = 0;
try {
  for (const file of svgs) {
    const svgPath = join(cardsDir, file);
    const svgText = readFileSync(svgPath, 'utf8');
    totalSvg += Buffer.byteLength(svgText, 'utf8');
    const tmpPng = join(tmpdir(), `wizard-card-${file.slice(0, -4)}.png`);
    const webpPath = join(cardsDir, `${file.slice(0, -4)}.webp`);
    await page.setContent(`<!doctype html><html><head><style>*{margin:0;padding:0;box-sizing:border-box}html,body{width:320px;height:480px;overflow:hidden;background:transparent}svg{display:block;width:320px;height:480px}</style></head><body>${svgText}</body></html>`, { waitUntil: 'load' });
    await page.screenshot({ path: tmpPng, type: 'png', omitBackground: true });
    execFileSync('cwebp', ['-q', '86', '-alpha_q', '95', '-m', '6', '-quiet', tmpPng, '-o', webpPath]);
    unlinkSync(tmpPng);
    totalWebp += readFileSync(webpPath).length;
  }
} finally {
  await browser.close();
}

console.log(`Rasterized ${svgs.length} cards to 640x960 WebP: ${(totalSvg / 1024 / 1024).toFixed(2)} MB SVG -> ${(totalWebp / 1024 / 1024).toFixed(2)} MB WebP`);
