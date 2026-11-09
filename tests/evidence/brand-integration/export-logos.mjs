// Render supplied SVG bytes to transparent PNG at 2x intrinsic size. No tracing or redrawing.
import { chromium } from '@playwright/test';
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
const source = 'docs/design-reference/logo-originals';
const output = 'docs/design-reference/logo-png';
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const results = [];
try {
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  for (const name of (await readdir(source)).filter(name => name.endsWith('.svg')).sort()) {
    const svg = await readFile(`${source}/${name}`);
    await page.setContent('<body style="margin:0;background:transparent"><img alt="Original supplied Monolith artwork" style="display:block" /></body>');
    await page.locator('img').evaluate(async (img, data) => {
      img.src = `data:image/svg+xml;base64,${data}`;
      await img.decode();
    }, svg.toString('base64'));
    const image = page.locator('img');
    const box = await image.boundingBox();
    await page.setViewportSize({ width: Math.ceil(box.width), height: Math.ceil(box.height) });
    const target = `${output}/${name.replace(/\.svg$/, '.png')}`;
    await image.screenshot({ path: target, omitBackground: true });
    results.push({ source: `${source}/${name}`, output: target, width: box.width * 2, height: box.height * 2, transparent: true });
  }
} finally { await browser.close(); }
await writeFile('tests/evidence/brand-integration/png-exports.json', JSON.stringify(results, null, 2) + '\n');
console.log(`Rendered ${results.length} transparent PNGs from original SVGs.`);
