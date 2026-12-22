import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { TemplateSummary } from '../src/types.ts';
import { byBrand, exactModel, searchModels } from '../src/pages/devices/modelSearch.ts';

let id = 0;
const model = (name: string, more: Partial<TemplateSummary> = {}) => ({ id: ++id, name, builtin: true, device_type: 'switch', manufacturer: null, model: null, ...more }) as TemplateSummary;
const unifi = (name: string, sku: string) => model(`UniFi ${name} (${sku})`, { manufacturer: 'Ubiquiti', model: sku });
const all = [
  model('Switch 24 ports'),
  unifi('Dream Machine Pro', 'UDM-Pro'),
  unifi('Switch Pro 24 PoE', 'USW-Pro-24-PoE'),
  unifi('Switch Pro 48', 'USW-Pro-48'),
  unifi('Switch Pro Max 24 PoE', 'USW-Pro-Max-24-PoE'),
  unifi('Switch Pro Max 24', 'USW-Pro-Max-24'),
  model('Attic switch', { builtin: false }),
];
const found = (text: string) => searchModels(all, text).map((t) => t.model ?? t.name);

test('models: found by the words people use, the closest first', () => {
  assert.deepEqual(found('pro max 24'), ['USW-Pro-Max-24', 'USW-Pro-Max-24-PoE']);
  assert.deepEqual(found('usw-pro-24'), ['USW-Pro-24-PoE', 'USW-Pro-Max-24', 'USW-Pro-Max-24-PoE']);
  assert.deepEqual(found('UDMPRO'), ['UDM-Pro']);
  assert.deepEqual(found('ubiquiti 48'), ['USW-Pro-48']);
  assert.deepEqual(found('dream'), ['UDM-Pro']);
  assert.deepEqual(found('catalyst'), []);
  assert.equal(found('  ').length, all.length);
});

test('models: grouped under their brand, your own first and general ones last', () => {
  assert.deepEqual(byBrand(all).map((g) => [g.brand, g.items.length]), [['Yours', 1], ['Ubiquiti', 5], ['General', 1]]);
  assert.deepEqual(byBrand([]), []);
});

test('models: a full name or model number means that one, anything less none', () => {
  assert.equal(exactModel(all, 'usw pro 48')?.model, 'USW-Pro-48');
  assert.equal(exactModel(all, 'attic switch')?.name, 'Attic switch');
  for (const text of ['', 'pro 48', 'USW-Pro']) assert.equal(exactModel(all, text), null, text);
});
