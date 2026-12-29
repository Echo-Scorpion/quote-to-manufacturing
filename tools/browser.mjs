// Exercise the standalone viewer at desktop and phone widths, one page at a time.
import { strict as assert } from 'node:assert';
import { chromium } from 'playwright';
import { checkReview } from './check-review.mjs';

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  timeout: 90000
});
try {
  const errors = [];
  for (const width of [1360, 390]) {
    const page = await browser.newPage({ viewport: { width, height: width > 600 ? 900 : 844 } });
    page.setDefaultTimeout(30000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('request', req => { if (!req.url().startsWith('file:')) errors.push('External request ' + req.url()); });
    const button = name => page.getByRole('button', { name, exact: true });
    const shot = async label => {
      await page.screenshot({ fullPage: true });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label + ' wider than viewport');
    };
    await checkReview({ page, width, shot, button, errors });
    await page.close();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
