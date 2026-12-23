import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PortGroup, TemplateIn } from '../src/types.ts';
import { add, blockCount, generate, isPowerGroup, move, open, patch, problem, remove, resize, startFrom, toTemplate, undo } from '../src/pages/places/rack/layoutModel.ts';

const grid = { rows: 2, cols: 48 };
const g = (m: Partial<PortGroup>): PortGroup => ({ face: 'front', grid_row: 0, grid_col: 0, rows: 2, cols: 4, prefix: '', connector: 'RJ45', ...m });
const tpl = (port_groups: PortGroup[], more: Partial<TemplateIn> = {}): TemplateIn => ({ name: 'T', device_type: 'switch', u_height: 1, port_groups, port_overrides: [], elements: [], ...more });
const codes = (d: ReturnType<typeof open>, i: number) => generate(d.blocks).filter((p) => p.group === i).map((p) => p.code);

test('power sockets of every kind are drawn as power', () => {
  for (const connector of ['C14', 'C6', 'USB-C', 'USB-C outlet', 'USP Connect', 'USP Connect outlet', 'NEMA 5-15R', 'DC']) assert.ok(isPowerGroup(g({ connector })), connector);
  for (const connector of ['RJ45', 'SFP28', 'QSFP28', null]) assert.ok(!isPowerGroup(g({ connector })), String(connector));
});

test('numbers follow the server: front first, then by column, then row', () => {
  // The same case as row_major_and_shared_prefixes in domain/templates.rs.
  const p = (m: Partial<PortGroup>) => g({ prefix: 'P', rows: 1, cols: 2, ...m });
  const d = open(tpl([p({ face: 'rear' }), p({ grid_col: 10 }), p({ rows: 2, cols: 3, numbering: 'row_major' })]));
  assert.deepEqual(generate(d.blocks).map((x) => x.code), ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10']);
  assert.deepEqual(codes(d, 1), ['P7', 'P8']);
  assert.deepEqual(codes(d, 0), ['P9', 'P10']);
});

test('swapping two blocks keeps their numbers', () => {
  let d = open(tpl([g({}), g({ grid_col: 10 })]));
  d = move(d, 0, 'front', 0, 20, grid);
  assert.deepEqual([codes(d, 0)[0], codes(d, 1)[0]], ['1', '9']);
  assert.deepEqual(toTemplate(d).port_groups.map((x) => [x.start, x.start_fixed]), [[1, true], [9, true]]);
});

test('a custom name stays on its port when its block moves', () => {
  let d = open(tpl([g({}), g({ grid_col: 10 })], { port_overrides: [{ port_index: 1, code: 'MGMT' }] }));
  assert.deepEqual(codes(d, 0).slice(0, 3), ['1', 'MGMT', '3']);
  d = move(d, 0, 'front', 0, 20, grid);
  // The other block's eight ports are made first now.
  assert.deepEqual(toTemplate(d).port_overrides, [{ port_index: 9, code: 'MGMT' }]);
  assert.equal(codes(d, 0)[1], 'MGMT');
});

test('everything else in a template is kept', () => {
  const t = tpl([g({ start: 1, start_fixed: true, speed: 1000, poe: 'at', outlet_group: 2, description: 'Users' })], {
    power: { typical_w: 30 }, notes: 'n', elements: [{ kind: 'text' }], port_overrides: [{ port_index: 0, code: 'A' }],
  });
  assert.deepEqual(toTemplate(open(t)), t);
});

test('resizing', () => {
  const d = open(tpl([g({ grid_col: 40, rows: 1, cols: 4 })]));
  assert.equal(blockCount(resize(d, 0, 7, 2, grid).blocks[0]), 8);
  const wide = resize(d, 0, 12, 1, grid).blocks[0].group;
  assert.deepEqual([wide.grid_col, wide.cols, wide.rows], [36, 12, 1]);
  assert.equal(blockCount(resize(d, 0, 500, 2, grid).blocks[0]), 96);
  assert.equal(blockCount(resize(d, 0, 0, 1, grid).blocks[0]), 1);
  // On a tall strip, ports run down.
  const strip = resize(open(tpl([g({ rows: 8, cols: 1 })])), 0, 10, 1, { rows: 120, cols: 4 }).blocks[0].group;
  assert.deepEqual([strip.rows, strip.cols], [10, 1]);
});

test('new blocks go where there is room, and continue the numbers', () => {
  let d = open(tpl([g({ cols: 24 })]));
  d = add(d, 'network', grid)!;
  assert.equal(codes(d, 1)[0], '49');
  assert.equal(problem(d), null);
  d = add(d, 'power', grid)!;
  assert.deepEqual([d.blocks[2].group.face, codes(d, 2)[0], d.blocks[2].group.connector, d.blocks[2].group.role], ['rear', 'PSU1', 'C14', 'active']);
  d = add(d, 'power', grid)!;
  assert.deepEqual([codes(d, 3)[0], problem(d)], ['PSU2', null]);
  d = add(d, 'fibre', grid)!;
  assert.deepEqual([d.blocks[4].group.face, codes(d, 4)], ['front', ['X1', 'X2']]);
  // Power goes with the power that's there.
  const front = add(open(tpl([g({ rows: 1, cols: 1, connector: 'C14', prefix: 'PSU' })])), 'power', grid)!;
  assert.equal(front.blocks[1].group.face, 'front');
});

test('a full front uses the back; two full sides give nothing', () => {
  const full = g({ cols: 48 });
  assert.equal(add(open(tpl([full])), 'network', grid)!.blocks[1].group.face, 'rear');
  assert.equal(add(open(tpl([full, { ...full, face: 'rear', prefix: 'B' }])), 'network', grid), null);
});

test('problems are said in plain words', () => {
  const d = open(tpl([g({}), g({ grid_col: 10 })]));
  assert.equal(problem(d), null);
  assert.equal(problem(move(d, 1, 'front', 0, 2, grid)), 'Two blocks overlap. Move one before you save.');
  assert.equal(problem(patch(d, 1, { start: 5 })), 'Two ports are both called 5. Change a first number under More options.');
});

test('a new first number or prefix renames the whole block', () => {
  const d = open(tpl([g({})], { port_overrides: [{ port_index: 0, code: '01' }] }));
  assert.deepEqual(codes(patch(d, 0, { start: 25 }), 0).slice(0, 2), ['25', '26']);
  assert.equal(codes(patch(d, 0, { speed: 1000 }), 0)[0], '01');
});

test('changing the connector drops what only fitted the old one', () => {
  const d = open(tpl([g({ connector: 'LC', medium: 'fiber', fiber_mode: 'duplex' })]));
  const n = patch(d, 0, { connector: 'RJ45' }).blocks[0].group;
  assert.deepEqual([n.medium, n.fiber_mode, n.transceiver], [null, null, null]);
});

test('undo goes back one step at a time', () => {
  const d = open(tpl([g({})]));
  const e = remove(move(d, 0, 'rear', 0, 3, grid), 0);
  assert.equal(e.blocks.length, 0);
  assert.equal(undo(e).blocks[0].group.face, 'rear');
  assert.deepEqual(undo(undo(e)).blocks, d.blocks);
  assert.equal(undo(d), d);
  assert.equal(move(d, 0, 'front', 0, -1, grid), d, 'nothing moved, nothing to undo');
});

test('starting from another layout is one step, and has to fit', () => {
  const d = open(tpl([g({})]));
  const from = tpl([g({ cols: 12 }), g({ face: 'rear', prefix: 'PSU', rows: 1, cols: 1 })], { name: 'Other' });
  const n = startFrom(d, from, grid)!;
  assert.deepEqual([n.blocks.length, n.base.name], [2, 'T']);
  assert.deepEqual(undo(n).blocks, d.blocks);
  assert.equal(startFrom(d, tpl([g({ grid_row: 2 })]), grid), null);
});

test('a new block skips the names of ports that are not in the layout', () => {
  const d = add(open(tpl([g({ cols: 12 })])), 'network', grid, ['25', 'X9'])!;
  assert.equal(codes(d, 1)[0], '26');
  assert.equal(codes(add(d, 'fibre', grid, ['25', 'X9'])!, 2)[0], 'X10');
});

test('a device without a height takes that of the layout, until undone', () => {
  const none = open(tpl([], { u_height: null }));
  const two = startFrom(none, tpl([g({})], { u_height: 2 }), { rows: 8, cols: 48 })!;
  assert.equal(toTemplate(two).u_height, 2);
  assert.deepEqual(toTemplate(undo(two)), toTemplate(none));
  const own = startFrom(open(tpl([])), tpl([g({})], { u_height: 2 }), grid)!;
  assert.equal(toTemplate(own).u_height, 1);
});
