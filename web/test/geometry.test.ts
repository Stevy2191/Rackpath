import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FACE_W, U_H, drawnDevices, drawnPorts, facing, notDrawn, noteFits, shelfItems, uAt, uLabel } from '../src/pages/places/rack/geometry.ts';
import { dev, port, rack } from './helpers.ts';

const place = (face: string, reversed = false) => ({ type: 'rack', rack_id: 1, u: 1, face, mount: 'full_width', reversed }) as Parameters<typeof facing>[0];

test('which side a device faces', () => {
  assert.equal(facing(place('front')), 'front');
  assert.equal(facing(place('both')), 'front');
  assert.equal(facing(place('rear')), 'rear');
  assert.equal(facing(place('front', true)), 'rear');
  assert.equal(facing(place('both', true)), 'rear');
  assert.equal(facing(place('rear', true)), 'front');
});

test('a front-mounted device shows its back from behind', () => {
  const [d] = drawnDevices(rack(10), [dev(1, 'A', 3)], [port(1, 1, '1', 0, 0)], 'rear');
  assert.equal(d.shows, 'rear');
  assert.equal(d.mountedHere, false);
  assert.equal(d.note, 'ports on the front');
});

test('a turned-around device shows its ports at the back', () => {
  const ds = [dev(1, 'A', 3, { reversed: true })];
  const ps = [port(1, 1, '1', 0, 0)];
  assert.equal(drawnDevices(rack(10), ds, ps, 'front')[0].note, 'ports on the back');
  const back = drawnDevices(rack(10), ds, ps, 'rear')[0];
  assert.equal(back.shows, 'front');
  assert.equal(drawnPorts(back, ps).length, 1);
});

test('two devices back to back: each side shows the one mounted there', () => {
  const ds = [dev(1, 'Front one', 3), dev(2, 'Back one', 3, { face: 'rear' })];
  const names = (v: 'front' | 'rear') => drawnDevices(rack(10), ds, [], v).map((d) => d.device.name);
  assert.deepEqual(names('front'), ['Front one']);
  assert.deepEqual(names('rear'), ['Back one']);
});

test('the note makes way for sockets in the middle', () => {
  const socket = (col: number) => port(2, 1, 'OUT1', 0, col, { face: 'rear', medium: 'power', connector: 'C13' });
  const fits = (col: number) => {
    const ps = [port(1, 1, '1', 1, 44), socket(col)];
    const [d] = drawnDevices(rack(10), [dev(1, 'A', 3)], ps, 'rear');
    return noteFits(d, drawnPorts(d, ps), 11);
  };
  assert.deepEqual([5, 24, 42].map(fits), [true, false, true]);
});

test('no note when a device has no network ports at all', () => {
  const power = port(1, 1, 'PSU1', 0, 44, { medium: 'power', face: 'rear' });
  assert.equal(drawnDevices(rack(10), [dev(1, 'A', 3)], [power], 'front')[0].note, null);
});

test('half-width devices take half the face, swapped over from behind', () => {
  const d = dev(1, 'A', 3, { mount: 'half_left', face: 'both' });
  const ps = [port(1, 1, '48', 0, 47), port(2, 1, '49', 0, 47, { face: 'rear' })];
  const f = drawnDevices(rack(10), [d], ps, 'front')[0];
  assert.equal(f.box.w, FACE_W / 2);
  const p = drawnPorts(f, ps)[0].box;
  assert.ok(p.x + p.w <= f.box.x + f.box.w);
  const r = drawnDevices(rack(10), [d], ps, 'rear')[0];
  assert.equal(r.box.x, f.box.x + FACE_W / 2);
});

test('U positions: drawn from the bottom, labelled either way', () => {
  const at = (u: number) => drawnDevices(rack(10), [dev(1, 'A', u)], [], 'front')[0].box;
  assert.equal(at(1).y - at(2).y, U_H);
  for (const u of [1, 4, 10]) assert.equal(uAt(rack(10), at(u).y + 5), u);
  assert.equal(uAt(rack(10), -100), 10);
  assert.equal(uAt(rack(10), 99999), 1);
  assert.equal(uLabel(rack(10), 1), 1);
  assert.equal(uLabel(rack(10, 'top_down'), 1), 10);
});

test('a tall device covers its units', () => {
  const b = drawnDevices(rack(10), [dev(1, 'A', 1, {}, 2)], [], 'front')[0].box;
  assert.ok(b.h > U_H * 1.9 && b.h < U_H * 2);
});

test('two rows: the top one hangs upside down with its number above', () => {
  const ps = [port(1, 1, '1', 0, 0), port(2, 1, '2', 1, 0)];
  const d = drawnDevices(rack(10), [dev(1, 'A', 3)], ps, 'front')[0];
  const [a, b] = drawnPorts(d, ps);
  assert.deepEqual([a.labelAbove, a.upsideDown, b.labelAbove, b.upsideDown], [true, true, false, false]);
  assert.ok(a.box.y + a.box.h <= b.box.y);
  assert.ok(a.box.y >= d.box.y && b.box.y + b.box.h <= d.box.y + d.box.h);
});

test('a single row sits in the middle; a short second row keeps the block together', () => {
  const one = [port(1, 1, '1', 0, 0), port(2, 1, '2', 0, 1)];
  const d = drawnDevices(rack(10), [dev(1, 'A', 3)], one, 'front')[0];
  const p = drawnPorts(d, one)[0];
  assert.equal(p.upsideDown, false);
  assert.ok(p.box.y > d.box.y + 15);
  const three = [...one, port(3, 1, 'MGT', 1, 0)];
  const [x, y] = drawnPorts(d, three);
  assert.equal(x.box.y, y.box.y);
  assert.equal(x.upsideDown, true);
});

test('ports without a place are reported, not drawn', () => {
  const ps = [port(1, 1, '1', 0, 0), port(2, 1, '2', null, null)];
  const d = drawnDevices(rack(10), [dev(1, 'A', 3)], ps, 'front')[0];
  assert.equal(drawnPorts(d, ps).length, 1);
  assert.deepEqual(notDrawn(d.device, ps).map((p) => p.code), ['2']);
  // A shelf's own ports aren't drawn at all.
  const shelf = { ...d.device, device_type: { key: 'tray' } } as typeof d.device;
  assert.deepEqual(notDrawn(shelf, ps).map((p) => p.code), ['1', '2']);
});

test('things on a shelf stand side by side, in order, with up to 8 ports each', () => {
  const shelf = dev(1, 'Shelf', 3);
  const on = (id: number, position: number) => ({ ...dev(id, `pve${id}`, 0), placement: { type: 'tray', tray_id: 1, position } }) as unknown as typeof shelf;
  const all = [shelf, on(3, 2), on(2, 1)];
  const ps = Array.from({ length: 10 }, (_, i) => port(i + 1, 2, String(i + 1), null, null));
  const names = (view: 'front' | 'rear') => shelfItems(drawnDevices(rack(10), all, ps, view)[0], all, ps).map((i) => i.device.name);
  assert.deepEqual(names('front'), ['pve2', 'pve3']);
  assert.deepEqual(names('rear'), ['pve3', 'pve2']);
  const d = drawnDevices(rack(10), all, ps, 'front')[0];
  const [a, b] = shelfItems(d, all, ps);
  assert.equal(a.ports.length, 8);
  assert.equal(a.more, 2);
  // The shelf keeps a strip of its own to click on.
  assert.ok(a.box.x >= d.box.x + 100);
  assert.ok(a.box.x + a.box.w <= b.box.x);
  assert.ok(a.ports.every((p) => p.box.x >= a.box.x && p.box.x + p.box.w <= a.box.x + a.box.w));
});

test('a port in the last half U of a device stays on the device', () => {
  const ps = [port(1, 1, '1', 2, 0)];
  const d = drawnDevices(rack(10), [dev(1, 'A', 3, {}, 1.5)], ps, 'front')[0];
  const b = drawnPorts(d, ps)[0].box;
  assert.ok(b.y + b.h <= d.box.y + d.box.h);
});
