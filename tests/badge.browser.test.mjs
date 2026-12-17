import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = require(require.resolve('playwright', {
  paths: ['/home/travis/.npm-packages/lib/node_modules']
}));

test('webview badge turns red when a check fails and recovers on the next success', async () => {
  const browser = await chromium.launch({
    executablePath: '/run/current-system/sw/bin/chromium', headless: true, args: ['--no-sandbox']
  });
  try {
    const page = await browser.newPage();
    await page.setContent('<textarea id="ta" style="width:340px;height:90px"></textarea>');
    await page.evaluate(() => {
      window.__WORDING_CONFIG__ = { debounceMs: 60, minChars: 4, shadowMode: 'open', showSettingsButton: true };
      window.__fail = true;
      window.WordingNative = {
        complete: () => {
          if (window.__fail) throw new Error('Failed to fetch');
          return JSON.stringify({ issues: [] });
        }
      };
    });
    await page.addScriptTag({ path: path.join(root, 'dist/wording.webview.js') });
    const badge = page.locator('#wording-badge-host .badge');
    assert.equal(await badge.textContent(), 'W');

    await page.click('#ta');
    await page.keyboard.type('check teh now');
    await page.waitForFunction(() =>
      document.querySelector('#wording-badge-host').shadowRoot.querySelector('.badge').classList.contains('err'),
      null, { timeout: 5000 });
    assert.equal(await badge.textContent(), '!');
    assert.match(await badge.getAttribute('title'), /Failed to fetch/);

    await page.evaluate(() => { window.__fail = false; });
    await page.keyboard.type(' again');
    await page.waitForFunction(() =>
      !document.querySelector('#wording-badge-host').shadowRoot.querySelector('.badge').classList.contains('err'),
      null, { timeout: 5000 });
    assert.equal(await badge.textContent(), 'W');
  } finally {
    await browser.close();
  }
});
