import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getTrainNumber, getLocoNumber, resolveTrainIdentity } from './trainNumbers.js';
import { ROUTE_DEFS } from '../routes/index.js';

test('each classic route gets a distinct 5-digit train number for standard service', () => {
  const seen = new Set();
  for (const r of ROUTE_DEFS) {
    const num = getTrainNumber(r, 'wap7', 'red');
    assert.match(num, /^\d{5}$/, `${r.id} should have a 5-digit number`);
    assert.ok(!seen.has(num), `duplicate train number ${num} on ${r.id}`);
    seen.add(num);
  }
});

test('changing locomotive/consist updates train number and service label', () => {
  const ndls = ROUTE_DEFS.find((r) => r.id === 'ndls-gzb');
  const vb = resolveTrainIdentity({ route: ndls, locomotive: 'vb', coachLivery: 'vandeBharat' });
  const freight = resolveTrainIdentity({ route: ndls, locomotive: 'wag9', coachLivery: 'freight' });
  assert.equal(vb.trainNumber, '22436');
  assert.equal(vb.serviceName, 'Vande Bharat Express');
  assert.equal(vb.routeCode, 'NDLS-GZB');
  assert.notEqual(freight.trainNumber, vb.trainNumber);
  assert.equal(freight.serviceName, 'BOXN Coal Freight');
});

test('network legs get stable 5-digit numbers and opposite parity on reverse trips', () => {
  const fwd = getTrainNumber({ id: 'net-ndls-agc', meta: { network: { corridor: 'gt', from: 'NDLS', to: 'AGC' } } }, 'wap7', 'red');
  const rev = getTrainNumber({ id: 'net-agc-ndls', meta: { network: { corridor: 'gt', from: 'AGC', to: 'NDLS' } } }, 'wap7', 'red');
  assert.match(fwd, /^\d{5}$/);
  assert.match(rev, /^\d{5}$/);
  assert.equal(fwd, getTrainNumber({ id: 'net-ndls-agc', meta: { network: { corridor: 'gt', from: 'NDLS', to: 'AGC' } } }, 'wap7', 'red'));
  assert.notEqual(Number(fwd) % 2, Number(rev) % 2);
});

test('connecting trip keeps a cohesive train number across legs even across corridors', () => {
  const trip = { from: 'NDLS', to: 'CSMT', legs: [{ corridor: 'mumbai' }, { corridor: 'nagpur' }] };
  const leg1 = getTrainNumber({ id: 'net-ndls-kota', meta: { network: { corridor: 'mumbai', from: 'NDLS', to: 'KOTA' } } }, 'wap7', 'red', trip);
  const leg2 = getTrainNumber({ id: 'net-et-csmt', meta: { network: { corridor: 'nagpur', from: 'ET', to: 'CSMT' } } }, 'wap7', 'red', trip);
  assert.equal(leg1, leg2);
});

test('locomotive road numbers stay inside authentic IR class bands', () => {
  assert.equal(getLocoNumber('ndls-gzb', 'wdm3d'), '11926');
  const wap7 = Number(getLocoNumber('gatimaan', 'wap7'));
  const wag9 = Number(getLocoNumber('bhor-ghat', 'wag9'));
  assert.ok(wap7 >= 30200 && wap7 < 30800);
  assert.ok(wag9 >= 31000 && wag9 < 32000);
});
