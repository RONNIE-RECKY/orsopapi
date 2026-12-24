const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [, , outDir, ...names] = process.argv;
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 2 });
  for (const n of names) {
    await p.goto('file://' + path.join(__dirname, n + '.html'));
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(outDir, 'xmas_' + n + '.png') });
    console.log('rendered', n);
  }
  await b.close();
})();
