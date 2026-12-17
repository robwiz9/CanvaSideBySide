// Dev-only smoke test: loads dist/chrome into an isolated headless Chrome profile and serves
// tests/fixtures/mock-editor.html at a matching Canva design URL through CDP request interception.
// Verifies manifest loading, automatic content CSS/JS injection, UI interaction and storage persistence.
//
// Usage: node scripts/extension-smoke.mjs
// Optional env: CHROME_PATH, SMOKE_PORT (default 9333)

import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const extensionDir = path.join(root, 'dist', 'chrome');
const fixture = await fs.readFile(path.join(root, 'tests', 'fixtures', 'mock-editor.html'), 'utf8');
const port = Number(process.env.SMOKE_PORT || 9333);
const url = 'https://www.canva.com/design/MOCK/edit';

const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const chromePath = chromeCandidates.find((candidate) => existsSync(candidate));
if (!chromePath) {
  console.error('Chrome not found. Set CHROME_PATH to run the extension smoke test.');
  process.exit(2);
}
if (!existsSync(path.join(extensionDir, 'manifest.json'))) {
  console.error('dist/chrome not built. Run `npm run build` first.');
  process.exit(2);
}

const profileDir = await fs.mkdtemp(path.join(os.tmpdir(), 'canva-sbs-smoke-'));
const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    `--disable-extensions-except=${extensionDir}`,
    `--load-extension=${extensionDir}`,
    // Branded Chrome 137+ ignores --load-extension unless this feature is disabled.
    '--disable-features=DisableLoadExtensionCommandLineSwitch',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--window-size=1440,900',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForDebugger() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) return;
    } catch {
      // still starting
    }
    await wait(150);
  }
  throw new Error('Timed out waiting for Chrome remote debugging');
}

try {
  await waitForDebugger();
  const targetRes = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
  const target = await targetRes.json();

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const msgId = ++id;
      pending.set(msgId, { resolve, reject });
      ws.send(JSON.stringify({ id: msgId, method, params }));
    });

  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
      return;
    }
    if (message.method === 'Runtime.consoleAPICalled') {
      const text = message.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' ');
      if (text.includes('[canva-sbs')) console.log('console:', text);
    }
    if (message.method === 'Runtime.exceptionThrown') {
      console.log('page exception:', message.params.exceptionDetails?.text, message.params.exceptionDetails?.exception?.description);
    }
    if (message.method === 'Fetch.requestPaused') {
      const body = Buffer.from(fixture, 'utf8').toString('base64');
      send('Fetch.fulfillRequest', {
        requestId: message.params.requestId,
        responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
        body,
      }).catch(() => {});
    }
  });

  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    }
    return result.result.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Fetch.enable', {
    patterns: [{ urlPattern: 'https://www.canva.com/design/MOCK/edit*', requestStage: 'Request' }],
  });
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  await wait(2600);

  const snapshot = () =>
    evaluate(`(() => {
      const root = document.documentElement;
      const host = document.getElementById('canva-side-by-side-ui');
      const pages = document.getElementById('pages');
      const scroll = document.getElementById('scroll');
      const wrap = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; };
      const btn = (sel) => {
        const b = host?.shadowRoot?.querySelector(sel);
        if (!b) return null;
        return { hidden: b.hidden, disabled: !!b.disabled, pressed: b.getAttribute('aria-pressed'), text: b.innerText.replace(/\\s+/g, ' ').trim(), title: b.title, rect: wrap(b) };
      };
      const bar = host?.shadowRoot?.querySelector('.bar');
      const layoutWidths = {};
      if (bar) {
        const previous = bar.dataset.layout;
        for (const layout of ['full', 'compact']) {
          bar.dataset.layout = layout;
          layoutWidths[layout] = Math.round(bar.getBoundingClientRect().width);
        }
        bar.dataset.layout = previous;
      }
      return {
        layoutWidths,
        host: !!host,
        hostDisplay: host ? getComputedStyle(host).display : null,
        hostLayout: host?.dataset.layout ?? null,
        hostRect: host && getComputedStyle(host).display !== 'none' ? wrap(host) : null,
        shadowText: host?.shadowRoot?.querySelector('.bar')?.innerText.replace(/\\s+/g, ' ').trim() ?? null,
        rootMode: root.getAttribute('data-canva-sbs-mode'),
        seamless: root.getAttribute('data-canva-sbs-seamless'),
        align: root.getAttribute('data-canva-sbs-align'),
        density: root.getAttribute('data-canva-sbs-density'),
        offsetAttr: root.getAttribute('data-canva-sbs-offset'),
        cols: root.style.getPropertyValue('--canva-sbs-cols'),
        gap: root.style.getPropertyValue('--canva-sbs-col-gap'),
        pad: root.style.getPropertyValue('--canva-sbs-pad-x'),
        firstCol: root.style.getPropertyValue('--canva-sbs-first-col'),
        firstPageGridColumn: pages.firstElementChild ? getComputedStyle(pages.firstElementChild).gridColumnStart : null,
        pageDisplay: getComputedStyle(pages).display,
        pages: [...pages.children].map((p) => ({ rect: wrap(p), headerDisplay: getComputedStyle(p.querySelector('.header')).display, frameShadow: getComputedStyle(p.querySelector('.pageFrame')).boxShadow })),
        buttons: {
          auto: btn('[data-mode="auto"]'),
          seamless: btn('[data-action="seamless"]'),
          lock: btn('[data-action="lock"]'),
          offset: btn('[data-action="offset"]'),
        },
        zoom: document.getElementById('zoomLabel').textContent,
        zoomValue: Number(document.getElementById('zoom').value),
        scroll: { top: scroll.scrollTop, left: scroll.scrollLeft, width: scroll.scrollWidth, clientWidth: scroll.clientWidth },
        canvasWidth: scroll.clientWidth,
      };
    })()`);

  const clickShadow = async (selector, settle = 700) => {
    await evaluate(
      `document.getElementById('canva-side-by-side-ui').shadowRoot.querySelector(${JSON.stringify(selector)}).click()`,
    );
    await wait(settle);
  };
  const setMockZoom = async (zoom, settle = 1400) => {
    await evaluate(`(() => {
      const range = document.getElementById('zoom');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(range, String(Math.log(${zoom})));
      range.dispatchEvent(new Event('input', { bubbles: true }));
      range.dispatchEvent(new Event('change', { bubbles: true }));
      range.blur();
      return true;
    })()`);
    await wait(settle);
  };
  const log = (label, value) => console.log(label, JSON.stringify(value));

  const initial = await snapshot();
  log('initial', initial);
  if (!initial.host) throw new Error('Content script did not inject into the mock editor');
  if (initial.rootMode !== null) throw new Error('Grid mode should start off');

  await clickShadow('[data-mode="auto"]', 900);
  const autoUnlocked = await snapshot();
  log('auto unlocked', autoUnlocked);

  await clickShadow('[data-action="lock"]');
  const locked = await snapshot();
  log('auto locked', locked);

  await clickShadow('[data-action="offset"]');
  const offset1 = await snapshot();
  log('offset 1', offset1);

  await clickShadow('[data-action="seamless"]', 900);
  const lockedSeamlessOffset = await snapshot();
  log('locked + seamless + offset 1', lockedSeamlessOffset);

  // Manual zoom-in while locked: keep 2 columns and scroll horizontally.
  await setMockZoom(0.9, 1600);
  const zoomedLocked = await snapshot();
  log('zoomed 90% while locked', zoomedLocked);

  // Opening the mock sidebar narrows the canvas; locked columns must not change.
  await evaluate(`document.getElementById('togglePanel').click()`);
  await wait(1500);
  const sidebarLocked = await snapshot();
  log('sidebar open while locked', sidebarLocked);

  // Reload: mode, seamless, lock, locked column count and offset must all come back.
  await send('Page.reload', { ignoreCache: false });
  await wait(3000);
  const afterReload = await snapshot();
  log('after reload', afterReload);

  // Unlocking resets the offset, disables the offset button, and makes Auto responsive again.
  await clickShadow('[data-action="lock"]', 900);
  const unlockedAfterReload = await snapshot();
  log('unlocked after reload', unlockedAfterReload);

  await setMockZoom(0.9, 1600);
  const unlockedZoomed = await snapshot();
  log('unlocked at 90%', unlockedZoomed);

  const failures = [];
  const expect = (condition, message) => {
    if (!condition) failures.push(message);
  };

  expect(initial.hostDisplay !== 'none' && initial.shadowText?.startsWith('Side by side'), 'initial overlay did not show the off state');
  expect(initial.buttons?.lock.hidden === true, 'lock button should be hidden in single mode');
  expect(initial.buttons?.offset.hidden === true, 'offset button should be hidden in single mode');

  expect(autoUnlocked.rootMode === 'auto', 'Auto mode did not activate');
  expect(autoUnlocked.cols === '2', 'mock Auto at 61% should start with 2 columns');
  expect(autoUnlocked.pages[0].frameShadow !== 'none', 'normal grid mode should keep the page shadow');
  expect(autoUnlocked.buttons?.lock.hidden === false && autoUnlocked.buttons?.lock.pressed === 'false', 'lock should be visible and off in unlocked Auto');
  expect(autoUnlocked.buttons?.offset.hidden === false && autoUnlocked.buttons?.offset.disabled === true, 'offset should be visible but disabled in unlocked Auto');
  expect(autoUnlocked.buttons?.seamless.hidden === false, 'seamless should be visible in Auto');

  expect(locked.buttons?.lock.pressed === 'true', 'lock button did not toggle on');
  expect(locked.cols === '2', 'locking should freeze the current 2 columns');
  expect(locked.buttons?.offset.disabled === false, 'offset should be enabled when Auto is locked');
  expect(locked.offsetAttr === '0' && locked.firstPageGridColumn === '1', 'offset should start at 0 when locking');

  expect(offset1.offsetAttr === '1' && offset1.firstCol === '2' && offset1.firstPageGridColumn === '2', 'offset 1 did not start page 1 at grid column 2');
  expect(offset1.buttons?.offset.text.includes('1') === true, 'offset button should show the current offset value');
  expect(
    offset1.pages[0].rect[0] > offset1.pages[1].rect[0] && offset1.pages[0].rect[1] < offset1.pages[1].rect[1],
    'offset 1 should place page 1 above-right of page 2 (row 1 right cell, then spreads)',
  );
  // Row 2 should start with pages 2 and 3 in the left/right columns.
  expect(
    offset1.pages[1].rect[1] === offset1.pages[2].rect[1] && offset1.pages[1].rect[0] < offset1.pages[2].rect[0],
    'pages 2 and 3 should share the second row',
  );

  expect(lockedSeamlessOffset.seamless === 'true', 'Seamless did not activate');
  expect(lockedSeamlessOffset.gap === '0px' && lockedSeamlessOffset.pad === '0px', 'Seamless spacing variables incorrect');
  expect(lockedSeamlessOffset.cols === '2' && lockedSeamlessOffset.offsetAttr === '1', 'Seamless should preserve the locked column count and offset');
  expect(lockedSeamlessOffset.pages.every((p) => p.headerDisplay === 'none'), 'Seamless did not hide page headers');
  expect(lockedSeamlessOffset.pages.every((p) => p.frameShadow === 'none'), 'Seamless did not remove the page frame shadow');

  expect(zoomedLocked.cols === '2', 'zoom-in changed columns while Auto was locked');
  expect(zoomedLocked.align === 'start' && zoomedLocked.scroll.width > zoomedLocked.scroll.clientWidth + 10, 'locked zoom-in should produce horizontal scrolling');
  expect(zoomedLocked.offsetAttr === '1', 'locking should preserve the offset across zoom');

  expect(sidebarLocked.cols === '2', 'opening the sidebar changed columns while Auto was locked');
  expect(sidebarLocked.canvasWidth < zoomedLocked.canvasWidth, 'mock sidebar did not narrow the canvas');
  expect(sidebarLocked.scroll.width > sidebarLocked.scroll.clientWidth + 10, 'locked sidebar open should scroll horizontally instead of reflowing');

  expect(afterReload.rootMode === 'auto' && afterReload.seamless === 'true', 'settings were not restored from extension storage after reload');
  expect(afterReload.cols === '2' && afterReload.offsetAttr === '1' && afterReload.firstPageGridColumn === '2', 'column lock / offset were not restored after reload');
  expect(afterReload.buttons?.lock.pressed === 'true' && afterReload.buttons?.offset.disabled === false, 'lock and offset controls were not restored after reload');
  expect(afterReload.pageDisplay === 'grid', 'Grid CSS not active after reload');
  expect(afterReload.pages.every((p) => p.frameShadow === 'none'), 'Seamless shadow removal was not restored after reload');

  expect(unlockedAfterReload.buttons?.lock.pressed === 'false', 'lock did not toggle off');
  expect(unlockedAfterReload.offsetAttr === '0' && unlockedAfterReload.firstPageGridColumn === '1', 'unlocking should reset the offset to 0');
  expect(unlockedAfterReload.buttons?.offset.disabled === true, 'offset should be disabled again after unlocking');
  expect(unlockedZoomed.cols === '1', 'unlocked Auto at 90% should reflow to 1 column');

  ws.close();
  if (failures.length) {
    console.error('SMOKE FAILURES:', failures);
    process.exitCode = 1;
  } else {
    console.log('EXTENSION SMOKE OK');
  }
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      chrome.kill('SIGKILL');
    }
  } catch {
    // ignore
  }
  await wait(400);
  await fs.rm(profileDir, { recursive: true, force: true }).catch(() => {});
}
