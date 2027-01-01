import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trainIdentity, zoneDigit, serviceKind, CLASSIC_ROUTE_ZONE } from './trainNumber.js';

const LHB = { type: 'lhb', passenger: true };
const ICF = { type: 'icf', passenger: true };

test('zone names map to the second digit', () => {
  assert.equal(zoneDigit('Northern Railway'), 4);
  assert.equal(zoneDigit('Central Railway'), 1);
  assert.equal(zoneDigit('East Coast Railway'), 8);
  assert.equal(zoneDigit('South East Central Railway'), 8);
  assert.equal(zoneDigit('Konkan Railway Corporation'), 0);
  assert.equal(zoneDigit('Mars Railway'), null);
  assert.equal(zoneDigit(undefined), null);
  for (const zone of Object.values(CLASSIC_ROUTE_ZONE)) assert.notEqual(zoneDigit(zone), null, zone);
});

test('service kind by consist', () => {
  assert.equal(serviceKind('red', LHB), 'superfast');
  assert.equal(serviceKind('icfBlue', ICF), 'express');
  assert.equal(serviceKind('shatabdi', LHB), 'shatabdi');
  assert.equal(serviceKind('duronto', LHB), 'premium');
  assert.equal(serviceKind('vandeBharat', { type: 'vb', passenger: true }), 'vandeBharat');
  assert.equal(serviceKind('freight', { type: 'boxn', passenger: false }), 'goods');
});

test('numbers follow the five-digit format', () => {
  const base = { routeId: 'ndls-gzb', zone: 'Northern', from: 'New Delhi', to: 'Ghaziabad' };
  const express = trainIdentity({ ...base, consistId: 'icfBlue', consist: ICF });
  assert.match(express.number, /^14\d{3}$/);
  assert.equal(express.name, 'New Delhi – Ghaziabad Express');
  assert.match(trainIdentity({ ...base, consistId: 'red', consist: LHB }).number, /^124\d{2}$/);
  assert.match(trainIdentity({ ...base, consistId: 'tejas', consist: LHB }).number, /^224\d{2}$/);
  assert.equal(trainIdentity({ ...base, consistId: 'tejas', consist: LHB }).name, 'New Delhi – Ghaziabad Tejas Express');
  assert.match(trainIdentity({ ...base, consistId: 'shatabdi', consist: LHB }).number, /^120\d{2}$/);
  assert.match(trainIdentity({ ...base, consistId: 'vandeBharat', consist: { type: 'vb', passenger: true } }).number, /^264\d{2}$/);
  const goods = trainIdentity({ ...base, consistId: 'freight', consist: { passenger: false } });
  assert.equal(goods.number, null);
  assert.equal(goods.name, 'New Delhi – Ghaziabad Goods train');
});

test('Konkan: 10XXX express, superfast regional digit 1; numbers are stable per route', () => {
  const k = { routeId: 'konkan', zone: 'Konkan', from: 'Thivim', to: 'Karmali' };
  assert.match(trainIdentity({ ...k, consistId: 'icfBlue', consist: ICF }).number, /^10\d{3}$/);
  assert.match(trainIdentity({ ...k, consistId: 'red', consist: LHB }).number, /^121\d{2}$/);
  const a = trainIdentity({ ...k, consistId: 'red', consist: LHB });
  const b = trainIdentity({ ...k, consistId: 'red', consist: LHB });
  assert.equal(a.number, b.number);
});
