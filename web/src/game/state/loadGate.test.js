import { test } from 'node:test';
import assert from 'node:assert/strict';
import { looksAutomated, whenLoadAllowed } from './loadGate.js';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HEADLESS = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36';
const GOOGLEBOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
const CUBOT = 'Mozilla/5.0 (Linux; Android 11; CUBOT KINGKONG 5 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
const LIGHTHOUSE = 'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Mobile Safari/537.36 Chrome-Lighthouse';

test('looksAutomated: a normal browser is a person', () => {
  assert.equal(looksAutomated({ userAgent: CHROME, webdriver: false }), false);
  assert.equal(looksAutomated({ userAgent: CHROME }), false);
  assert.equal(looksAutomated({}), false);
  assert.equal(looksAutomated(), false);
});

test('looksAutomated: headless browsers, crawlers and audit tools', () => {
  assert.equal(looksAutomated({ userAgent: HEADLESS }), true);
  assert.equal(looksAutomated({ userAgent: GOOGLEBOT }), true);
  assert.equal(looksAutomated({ userAgent: LIGHTHOUSE }), true);
  assert.equal(looksAutomated({ userAgent: CHROME, webdriver: true }), true); // driven by WebDriver
});

test('looksAutomated: a CUBOT phone matches too (it will wait for its first touch)', () => {
  assert.equal(looksAutomated({ userAgent: CUBOT }), true);
});

test('whenLoadAllowed resolves at once without a DOM (node) and is one shared promise', async () => {
  const p = whenLoadAllowed();
  assert.equal(whenLoadAllowed(), p);
  await p;
});
