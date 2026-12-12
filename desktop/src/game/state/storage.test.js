import { test } from 'node:test';
import assert from 'node:assert/strict';
import { storage, fillStorage, setStorageWriter, flushStorage, createMemoryStorage, DEBOUNCE_MS } from './storage.js';

test('setItem / getItem / removeItem round-trip synchronously', () => {
  storage.setItem('brs-test-a', '{"x":1}');
  assert.equal(storage.getItem('brs-test-a'), '{"x":1}');
  storage.removeItem('brs-test-a');
  assert.equal(storage.getItem('brs-test-a'), null);
  assert.equal(storage.getItem('brs-test-never-set'), null);
});

test('fillStorage loads values without writing them back', () => {
  const written = [];
  setStorageWriter((k, v) => written.push([k, v]));
  fillStorage({ 'brs-test-fill': '[1,2]', 'brs-test-obj': { a: 1 }, 'brs-test-null': null });
  assert.equal(storage.getItem('brs-test-fill'), '[1,2]');
  assert.equal(storage.getItem('brs-test-obj'), '{"a":1}');
  assert.equal(storage.getItem('brs-test-null'), null);
  assert.deepEqual(written, []);
  setStorageWriter(null);
});

test('writes are debounced per key and carry the latest value', async () => {
  const written = [];
  setStorageWriter((k, v) => written.push([k, v]));
  storage.setItem('brs-test-debounce', '1');
  storage.setItem('brs-test-debounce', '2');
  storage.setItem('brs-test-other', 'x');
  assert.deepEqual(written, [], 'nothing is written synchronously');
  await new Promise((r) => setTimeout(r, DEBOUNCE_MS + 150));
  assert.deepEqual(written.filter(([k]) => k === 'brs-test-debounce'), [['brs-test-debounce', '2']]);
  assert.deepEqual(written.filter(([k]) => k === 'brs-test-other'), [['brs-test-other', 'x']]);
  setStorageWriter(null);
});

test('flushStorage writes queued values at once, and removals write null', () => {
  const written = [];
  setStorageWriter((k, v) => written.push([k, v]));
  storage.setItem('brs-test-flush', 'now');
  storage.removeItem('brs-test-gone');
  flushStorage();
  assert.deepEqual(written, [
    ['brs-test-flush', 'now'],
    ['brs-test-gone', null],
  ]);
  flushStorage(); // nothing left to write
  assert.equal(written.length, 2);
  setStorageWriter(null);
});

test('a throwing writer does not break the caller', () => {
  setStorageWriter(() => {
    throw new Error('disk full');
  });
  const warn = console.warn;
  console.warn = () => {};
  try {
    storage.setItem('brs-test-throw', 'v');
    assert.doesNotThrow(() => flushStorage());
  } finally {
    console.warn = warn;
    setStorageWriter(null);
  }
});

test('createMemoryStorage is an independent localStorage-shaped adapter', () => {
  const a = createMemoryStorage({ k: 1 });
  const b = createMemoryStorage();
  assert.equal(a.getItem('k'), '1');
  assert.equal(b.getItem('k'), null);
  a.setItem('k', 'two');
  assert.equal(a.getItem('k'), 'two');
  a.removeItem('k');
  assert.equal(a.getItem('k'), null);
});
