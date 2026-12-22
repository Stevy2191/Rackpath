// The port layout editor's changes, as pure functions on a draft. Tested in
// web/test. Numbering and generation order match api-rs/src/domain/templates.rs.
import type { PortGroup, TemplateIn } from '../../../types.ts';

export type Side = 'front' | 'rear';
export interface Grid {
  rows: number;
  cols: number;
}
/** Ports that belong together. `names` holds custom names by place in the block. */
export interface Block {
  group: PortGroup;
  names: (string | null)[];
}
export interface Draft {
  base: TemplateIn;
  blocks: Block[];
  past: Pick<Draft, 'base' | 'blocks'>[];
}
export type NewKind = 'network' | 'fibre' | 'power';
export interface MadePort {
  index: number;
  group: number;
  /** Its place in the block. */
  place: number;
  code: string;
  face: Side;
  row: number;
  col: number;
}

const STEPS = 30;
const MOST = 99; // ports in a block
/** Zero-U devices are a tall strip: ports run down instead of across. */
export const isStrip = (grid: Grid) => grid.cols <= 8;
export const blockCount = (b: Block) => b.group.rows * b.group.cols;
export const isPowerGroup = (g: PortGroup) => g.medium === 'power' || /^(C\d|USB-C|USP Connect|NEMA|Schuko|BS 1363|DC$|Battery)/.test(g.connector ?? '');

/** Front before back, then left to right, then top down. */
function order(blocks: Block[]): number[] {
  const at = (i: number) => blocks[i].group;
  return blocks
    .map((_, i) => i)
    .sort((a, b) => Number(at(a).face === 'rear') - Number(at(b).face === 'rear') || at(a).grid_col - at(b).grid_col || at(a).grid_row - at(b).grid_row || a - b);
}

/** Every port, named, in the order the server makes them. */
export function generate(blocks: Block[]): MadePort[] {
  const next = new Map<string, number>();
  const out: MadePort[] = [];
  for (const i of order(blocks)) {
    const { group: g, names } = blocks[i];
    let n = g.start_fixed ? (g.start ?? 1) : (next.get(g.prefix) ?? g.start ?? 1);
    const across = g.numbering === 'row_major';
    for (let place = 0; place < g.rows * g.cols; place++) {
      const row = across ? Math.floor(place / g.cols) : place % g.rows;
      const col = across ? place % g.cols : Math.floor(place / g.rows);
      out.push({ index: out.length, group: i, place, code: names[place] ?? `${g.prefix}${n}`, face: g.face, row: g.grid_row + row, col: g.grid_col + col });
      n++;
    }
    next.set(g.prefix, n);
  }
  return out;
}

/** A template's blocks, each with its own first number, so that moving one
 * never renumbers ports. */
function blocksOf(t: TemplateIn): Block[] {
  const plain = t.port_groups.map((group): Block => ({ group, names: [] }));
  const made = generate(plain);
  const blocks = plain.map(({ group }, i): Block => {
    const first = made.find((p) => p.group === i)!;
    return { group: { ...group, start: Number(first.code.slice(group.prefix.length)), start_fixed: true }, names: [] };
  });
  for (const o of t.port_overrides) {
    const p = made[o.port_index];
    if (!p) continue;
    const { names } = blocks[p.group];
    while (names.length < p.place) names.push(null);
    names[p.place] = o.code;
  }
  return blocks;
}

export const open = (t: TemplateIn): Draft => ({ base: t, blocks: blocksOf(t), past: [] });

export function toTemplate(d: Draft): TemplateIn {
  return {
    ...d.base,
    port_groups: d.blocks.map((b) => b.group),
    port_overrides: generate(d.blocks).flatMap((p) => (d.blocks[p.group].names[p.place] ? [{ port_index: p.index, code: p.code }] : [])),
  };
}

const step = (d: Draft, blocks: Block[]): Draft => ({ ...d, blocks, past: [...d.past, { base: d.base, blocks: d.blocks }].slice(-STEPS) });
const change = (d: Draft, i: number, f: (b: Block) => Block): Draft => {
  const b = f(d.blocks[i]);
  // Nothing changed: nothing to undo.
  return JSON.stringify(b) === JSON.stringify(d.blocks[i]) ? d : step(d, d.blocks.map((x, j) => (j === i ? b : x)));
};
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, Math.round(n)));
const inside = (g: PortGroup, grid: Grid): PortGroup => ({ ...g, grid_row: clamp(g.grid_row, 0, grid.rows - g.rows), grid_col: clamp(g.grid_col, 0, grid.cols - g.cols) });
const touch = (a: PortGroup, b: PortGroup, gap = 0) =>
  a.face === b.face && a.grid_row < b.grid_row + b.rows && b.grid_row < a.grid_row + a.rows && a.grid_col < b.grid_col + b.cols + gap && b.grid_col < a.grid_col + a.cols + gap;

/** Block size for a number of ports in one or more lines. */
function size(count: number, lines: number, grid: Grid): { rows: number; cols: number } {
  const [across, down] = isStrip(grid) ? [grid.rows, grid.cols] : [grid.cols, grid.rows];
  const n = clamp(lines, 1, down);
  const long = clamp(Math.ceil((count || 1) / n), 1, Math.min(across, Math.floor(MOST / n)));
  return isStrip(grid) ? { rows: long, cols: n } : { rows: n, cols: long };
}

const NEW: Record<NewKind, { count: number; lines: number; group: Partial<PortGroup> & { prefix: string } }> = {
  network: { count: 8, lines: 2, group: { prefix: '', connector: 'RJ45' } },
  fibre: { count: 2, lines: 1, group: { prefix: 'X', connector: 'SFP+' } },
  power: { count: 1, lines: 1, group: { prefix: 'PSU', connector: 'C14', role: 'active' } },
};

/** Adds a block where there's room; null when both sides are full. Its
 * numbers come after those in use, also by ports outside the layout. */
export function add(d: Draft, kind: NewKind, grid: Grid, reserved: string[] = []): Draft | null {
  const { count, lines, group } = NEW[kind];
  const { rows, cols } = size(count, lines, grid);
  const power = d.blocks.find((b) => isPowerGroup(b.group));
  const first: Side = kind === 'power' ? (power?.group.face ?? 'rear') : 'front';
  const used = [...generate(d.blocks).map((p) => p.code), ...reserved]
    .filter((code) => code.startsWith(group.prefix) && /^\d+$/.test(code.slice(group.prefix.length)))
    .map((code) => Number(code.slice(group.prefix.length)));
  const start = Math.max(0, ...used) + 1;
  // One empty column between blocks if that fits, else side by side.
  for (const face of [first, first === 'front' ? 'rear' : 'front'] as Side[]) {
    for (const gap of [1, 0]) {
      for (let row = 0; row + rows <= grid.rows; row++) {
        const columns = Array.from({ length: grid.cols - cols + 1 }, (_, c) => c);
        for (const col of kind === 'power' ? columns.reverse() : columns) {
          const g: PortGroup = { numbering: 'column_major', ...group, face, grid_row: row, grid_col: col, rows, cols, start, start_fixed: true };
          if (!d.blocks.some((b) => touch(g, b.group, gap))) return step(d, [...d.blocks, { group: g, names: [] }]);
        }
      }
    }
  }
  return null;
}

export const move = (d: Draft, i: number, face: Side, row: number, col: number, grid: Grid): Draft =>
  change(d, i, (b) => ({ ...b, group: inside({ ...b.group, face, grid_row: row, grid_col: col }, grid) }));

export const resize = (d: Draft, i: number, count: number, lines: number, grid: Grid): Draft =>
  change(d, i, (b) => {
    const s = size(count, lines, grid);
    return { group: inside({ ...b.group, ...s }, grid), names: b.names.slice(0, s.rows * s.cols) };
  });

export function patch(d: Draft, i: number, ch: Partial<PortGroup>): Draft {
  return change(d, i, (b) => {
    const renamed = ('start' in ch && ch.start !== b.group.start) || ('prefix' in ch && ch.prefix !== b.group.prefix);
    const other = 'connector' in ch && ch.connector !== b.group.connector ? { medium: null, transceiver: null, fiber_mode: null } : {};
    return { group: { ...b.group, ...other, ...ch }, names: renamed ? [] : b.names };
  });
}

export const remove = (d: Draft, i: number): Draft => step(d, d.blocks.filter((_, j) => j !== i));

export const undo = (d: Draft): Draft => (d.past.length ? { ...d.past[d.past.length - 1], past: d.past.slice(0, -1) } : d);

/** Replaces the blocks with another template's; null when they don't fit.
 * A device without a height takes the template's. */
export function startFrom(d: Draft, t: TemplateIn, grid: Grid): Draft | null {
  const fits = t.port_groups.every((g) => g.grid_row + g.rows <= grid.rows && g.grid_col + g.cols <= grid.cols);
  return fits ? { ...step(d, blocksOf(t)), base: { ...d.base, u_height: d.base.u_height ?? t.u_height } } : null;
}

/** Why this can't be saved, or null. */
export function problem(d: Draft): string | null {
  if (d.blocks.some((a, i) => d.blocks.some((b, j) => j < i && touch(a.group, b.group)))) return 'Two blocks overlap. Move one before you save.';
  const seen = new Set<string>();
  for (const { code } of generate(d.blocks)) {
    if (seen.has(code)) return `Two ports are both called ${code}. Change a first number under More options.`;
    seen.add(code);
  }
  return null;
}
