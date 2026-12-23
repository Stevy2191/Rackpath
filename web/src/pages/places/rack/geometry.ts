// Where everything goes in the drawing of a rack, in drawing units (the
// SVG is scaled to fit). Pure functions; tested in web/test.
import type { Device, ListedPort, Placement, Rack } from '../../../types.ts';

export const CELL = 26; // one of the 48 columns of a device's face
export const NAME_W = 190; // room for the device's name, left of its ports
export const RAIL = 30;
export const GUTTER = 72; // beside the rails, for cables
export const TOP = 24;
export const U_H = 66;
export const ROW_H = 31; // two rows of ports per U
export const PORT_H = 21;
export const LABEL_H = ROW_H - PORT_H;
export const FACE_W = NAME_W + 48 * CELL + 20;
export const FACE_X = GUTTER + RAIL;
export const DRAWING_W = FACE_W + 2 * FACE_X;
const GAP = 4; // between devices
const SHELF_PORTS = 8;
export const SHELF_NAME = 130; // a shelf's own strip, left of what stands on it

export type Side = 'front' | 'rear';
export type RackPlacement = Extract<Placement, { type: 'rack' }>;
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface DrawnDevice {
  device: Device;
  box: Box;
  /** The side of the device you see. */
  shows: Side;
  /** Mounted on this side of the rack (or full depth), not just seen from behind. */
  mountedHere: boolean;
  /** Where its network ports are, when they're not on the side you see. */
  note: string | null;
}
export interface DrawnPort {
  port: ListedPort;
  box: Box;
  labelAbove: boolean;
  upsideDown: boolean;
}

const other = (s: Side): Side => (s === 'front' ? 'rear' : 'front');
export const sideName = (s: Side) => (s === 'front' ? 'front' : 'back');
const slot = (d: Device) => d.placement as RackPlacement;
const isPower = (p: ListedPort) => p.medium === 'power';

/** The side of the rack a device's front is on. */
export function facing(p: RackPlacement): Side {
  const s: Side = p.face === 'rear' ? 'rear' : 'front';
  return p.reversed ? other(s) : s;
}

export const drawingHeight = (rack: Rack) => rack.u_height * U_H + 2 * TOP;

/** The number printed beside unit `u` (counted from the bottom). */
export const uLabel = (rack: Rack, u: number) => (rack.numbering === 'top_down' ? rack.u_height - u + 1 : u);

export const slotBox = (rack: Rack, u: number, h = 1): Box => ({ x: FACE_X, y: TOP + (rack.u_height - (u - 1) - h) * U_H, w: FACE_W, h: h * U_H });

/** The unit (from the bottom) at a height in the drawing. */
export function uAt(rack: Rack, y: number): number {
  return Math.max(1, Math.min(rack.u_height, rack.u_height - Math.floor((y - TOP) / U_H)));
}

const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The devices you see from one side: those mounted there, and the backs of
 * the others where nothing hides them. */
export function drawnDevices(rack: Rack, devices: Device[], ports: ListedPort[], view: Side): DrawnDevice[] {
  const sides = new Map<number, Set<Side>>();
  for (const p of ports) if (!isPower(p)) sides.set(p.device_id, (sides.get(p.device_id) ?? new Set()).add(p.face));
  const all = devices
    .filter((d) => d.placement.type === 'rack' && d.placement.u != null && !d.placement.mount.startsWith('zero'))
    .map((device): DrawnDevice => {
      const p = slot(device);
      const box = slotBox(rack, p.u!, device.u_height ?? 1);
      box.y += GAP / 2;
      box.h -= GAP;
      if (p.mount === 'half_left' || p.mount === 'half_right') {
        box.w /= 2;
        // Left and right are as seen from the front.
        if ((p.mount === 'half_right') === (view === 'front')) box.x += box.w;
      }
      const shows: Side = facing(p) === view ? 'front' : 'rear';
      const has = sides.get(device.id);
      const note = has && !has.has(shows) ? `ports on the ${sideName(other(view))}` : null;
      return { device, box, shows, mountedHere: p.face === 'both' || p.face === view, note };
    });
  const here = all.filter((d) => d.mountedHere);
  return all.filter((d) => d.mountedHere || !here.some((h) => overlap(h.box, d.box)));
}

/** Whether the note, in the middle of the room beside the name, stays clear
 * of the ports (power sockets, mostly) that are drawn there. */
export function noteFits(d: DrawnDevice, ports: DrawnPort[], size: number): boolean {
  const start = NAME_W * (d.box.w / FACE_W);
  const middle = d.box.x + (start + d.box.w) / 2;
  const half = ((d.note?.length ?? 0) * size * 0.6) / 2;
  return !ports.some((p) => p.box.x < middle + half && p.box.x + p.box.w > middle - half);
}

/** Runs of neighbouring columns that hold ports, per U: a run with a single
 * row of ports is drawn in the middle of the U. */
function singleRuns(ports: ListedPort[]): (u: number, col: number) => boolean {
  const rows = new Map<string, number>(); // "u/col" -> which of the two rows (bits)
  for (const p of ports) {
    const k = `${p.grid_row! >> 1}/${p.grid_col}`;
    rows.set(k, (rows.get(k) ?? 0) | (1 << (p.grid_row! & 1)));
  }
  return (u, col) => {
    let bits = 0;
    for (const step of [-1, 1]) for (let c = step < 0 ? col : col + 1; rows.has(`${u}/${c}`); c += step) bits |= rows.get(`${u}/${c}`)!;
    return bits !== 3;
  };
}

/** The ports on the side of a device you see. */
export function drawnPorts(d: DrawnDevice, ports: ListedPort[]): DrawnPort[] {
  const mine = ports.filter((p) => p.device_id === d.device.id && p.face === d.shows && p.grid_row != null && p.grid_col != null);
  const single = singleRuns(mine);
  const k = d.box.w / FACE_W; // half-width devices are drawn at half size across
  const units = d.device.u_height ?? 1;
  return mine.map((port) => {
    const u = port.grid_row! >> 1;
    const lower = (port.grid_row! & 1) === 1;
    // The middle of this U; the last one of a 0.5U or 1.5U device is a half.
    const room = Math.min(1, Math.max(0.5, units - u));
    const middle = d.box.y - GAP / 2 + (u + room / 2) * U_H;
    const alone = room < 1 || single(u, port.grid_col!);
    const top = alone ? middle - ROW_H / 2 - (room < 1 ? 1 : 0) : lower ? middle : middle - ROW_H;
    const labelAbove = alone || !lower;
    const w = CELL * k;
    return {
      port,
      labelAbove,
      upsideDown: !alone && !lower && !isPower(port),
      box: { x: d.box.x + (NAME_W + port.grid_col! * CELL) * k, y: top + (labelAbove ? LABEL_H : 0), w, h: PORT_H },
    };
  });
}

export interface ShelfItem {
  device: Device;
  box: Box;
  ports: DrawnPort[];
  /** Ports that aren't drawn for lack of room. */
  more: number;
}

/** What sits on a shelf, left to right as seen from the front. */
export function shelfItems(shelf: DrawnDevice, devices: Device[], ports: ListedPort[]): ShelfItem[] {
  const pos = (d: Device) => (d.placement as { position?: number | null }).position ?? 99;
  const items = devices
    .filter((d) => d.placement.type === 'tray' && d.placement.tray_id === shelf.device.id)
    .sort((a, b) => pos(a) - pos(b) || a.code.localeCompare(b.code));
  if (shelf.shows === 'rear') items.reverse();
  const strip = Math.min(SHELF_NAME, shelf.box.w / 4);
  const w = (shelf.box.w - strip) / Math.max(1, items.length);
  return items.map((device, i) => {
    const box = { x: shelf.box.x + strip + i * w + 4, y: shelf.box.y + 4, w: w - 8, h: shelf.box.h - 8 };
    const mine = ports.filter((p) => p.device_id === device.id && p.face === shelf.shows);
    const room = Math.max(0, Math.min(SHELF_PORTS, Math.floor((box.w * 0.6) / CELL)));
    const shown = mine.slice(0, room);
    const more = mine.length - shown.length;
    const from = box.x + box.w - 10 - shown.length * CELL - (more ? 34 : 0);
    return {
      device,
      box,
      more,
      ports: shown.map((port, n) => ({
        port,
        labelAbove: true,
        upsideDown: false,
        box: { x: from + n * CELL, y: box.y + box.h / 2 - ROW_H / 2 + LABEL_H, w: CELL, h: PORT_H },
      })),
    };
  });
}

/** A device's ports that the drawing leaves out: no room, or on a shelf itself. */
export function notDrawn(device: Device, ports: ListedPort[]): ListedPort[] {
  if (device.device_type.key === 'tray') return ports;
  return ports.filter((p) => p.grid_row == null || p.grid_col == null);
}
