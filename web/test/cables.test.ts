import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cablePaths, portUse, rackCables, summary } from '../src/pages/places/rack/cables.ts';
import { far, port } from './helpers.ts';

const names = new Map([[1, 'Core switch'], [2, 'Patch panel A']]);
const sw = port(1, 1, '1', 0, 0, { front: far(10, 2, 2, 'Patch panel A', '1') });
const jack = port(2, 2, '1', 0, 0, {
  role: 'passive', requires_permanent: true, front: far(10, 1, 1, 'Core switch', '1'), rear: far(11, 99, 9, 'Room 101 outlet', 'A', 'permanent', 'rear'),
});
const all = new Map([[1, sw], [2, jack]]);

test('a cable inside the rack appears once, and wall cables never do', () => {
  assert.deepEqual(rackCables([sw, jack]), [{ id: 10, kind: 'patch', a: 1, b: 2, farName: 'Patch panel A', color: null }]);
});

test('cables that leave this view get a tag', () => {
  const away = port(3, 1, '2', 1, 0, { front: far(12, 98, 8, 'Lobby switch', '5') });
  const everything = new Map([...all, [3, away]]);
  const here = new Map([[1, { x: 100, y: 50, up: true, top: 40, bottom: 80 }], [3, { x: 100, y: 70, up: false, top: 40, bottom: 80 }]]);
  const paths = cablePaths(rackCables([...everything.values()]), here, everything, { left: 0, right: 500, otherSide: 'back', onOther: (id) => id === 2, nameOf: () => null });
  assert.deepEqual(paths.map((p) => p.tag?.text), ['back', 'Lobby switch']);
  assert.ok(paths.every((p) => !/NaN|undefined/.test(p.d)));
});

test('a cable between two ports in view has no tag, and one with no end in view is not drawn', () => {
  const a = { x: 100, y: 50, up: true, top: 40, bottom: 80 };
  const view = { left: 0, right: 500, otherSide: 'back', onOther: () => true, nameOf: () => null };
  assert.equal(cablePaths(rackCables([sw, jack]), new Map([[1, a], [2, { ...a, y: 150, top: 140, bottom: 180 }]]), all, view)[0].tag, null);
  assert.deepEqual(cablePaths(rackCables([sw, jack]), new Map(), all, view), []);
});

test('what a port is doing', () => {
  assert.equal(portUse(sw), 'used');
  assert.equal(portUse(port(4, 1, '4', 0, 0)), 'free');
  assert.equal(portUse(port(4, 1, '4', 0, 0, { attached_device_id: 7 })), 'used');
  const panel = { role: 'passive' as const, requires_permanent: true };
  assert.equal(portUse(port(4, 2, '4', 0, 0, panel)), 'nowire');
  assert.equal(portUse(port(4, 2, '4', 0, 0, { ...panel, rear: jack.rear })), 'free');
});

test('the way a cable goes, in words', () => {
  assert.equal(summary(sw, all, names), 'Core switch port 1 → Patch panel A port 1 → Room 101 outlet port A');
  assert.equal(summary(jack, all, names), 'Core switch port 1 → Patch panel A port 1 → Room 101 outlet port A');
  assert.equal(summary(port(4, 1, '4', 0, 0), all, names), 'Core switch port 4, free');
  assert.equal(summary(port(4, 2, '4', 0, 0, { role: 'passive', requires_permanent: true }), all, names), 'Patch panel A port 4, no wire behind it');
  assert.equal(summary(port(4, 1, '4', 0, 0, { attached_device_id: 7, attached_device_name: 'Front desk PC' }), all, names), 'Core switch port 4 → Front desk PC');
});

test('a loop of cables ends', () => {
  const p = { role: 'passive' as const, requires_permanent: false };
  const a = port(1, 1, '1', 0, 0, { ...p, front: far(1, 2, 2, 'B', '1'), rear: far(2, 2, 2, 'B', '1', 'patch', 'rear') });
  const b = port(2, 2, '1', 0, 0, { ...p, front: far(1, 1, 1, 'A', '1'), rear: far(2, 1, 1, 'A', '1', 'patch', 'rear') });
  assert.ok(summary(a, new Map([[1, a], [2, b]]), names).length < 200);
});

test('an end that is not drawn on either side is tagged with its device, not a side', () => {
  const here = new Map([[1, { x: 100, y: 50, up: true, top: 40, bottom: 80 }]]);
  const view = { left: 0, right: 500, otherSide: 'back', onOther: () => false, nameOf: (id: number) => (id === 1 ? 'Core switch' : null) };
  assert.equal(cablePaths(rackCables([sw, jack]), here, all, view)[0].tag?.text, 'Patch panel A');
  const other = new Map([[2, here.get(1)!]]);
  assert.equal(cablePaths(rackCables([sw, jack]), other, all, view)[0].tag?.text, 'Core switch');
});
