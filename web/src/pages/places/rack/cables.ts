// What a rack's ports are doing and how its cables run in the drawing.
// Pure functions; tested in web/test.
import type { CableOnPort, ListedPort } from '../../../types.ts';

export type PortUse = 'used' | 'free' | 'nowire';
export const USE_TEXT: Record<PortUse, string> = { used: 'in use', free: 'free', nowire: 'no wire behind it' };

/** A panel port with nothing on its back can't be used yet. */
export function portUse(p: ListedPort): PortUse {
  if (p.front || p.attached_device_id) return 'used';
  if (p.role === 'passive') {
    if (p.requires_permanent) return p.rear ? 'free' : 'nowire';
    return p.rear ? 'used' : 'free';
  }
  return p.rear ? 'used' : 'free';
}

export const untagged = (p: ListedPort) => p.vlans.find((v) => v.mode === 'untagged') ?? null;

/** A steady colour per VLAN number. */
export const vlanColour = (vid: number) => `hsl(${(vid * 47) % 360} 65% 50%)`;

export const portName = (p: ListedPort) => p.interface_name ?? p.code;

export interface RackCable {
  id: number;
  kind: CableOnPort['kind'];
  a: number;
  b: number;
  farName: string;
  /** The recorded colour of the cable, if any. */
  color: string | null;
}

/** Each cable once. Cables in the walls are left out: they don't run in the rack. */
export function rackCables(ports: ListedPort[]): RackCable[] {
  const seen = new Map<number, RackCable>();
  for (const p of ports)
    for (const c of [p.front, p.rear])
      if (c && c.kind !== 'permanent' && !seen.has(c.connection_id))
        seen.set(c.connection_id, { id: c.connection_id, kind: c.kind, a: p.id, b: c.far.port_id, farName: farDevice(c), color: c.color });
  return [...seen.values()];
}

/** A drawn port as a cable sees it: its middle, the way out, and the edges of its device. */
export interface Anchor {
  x: number;
  y: number;
  up: boolean;
  top: number;
  bottom: number;
}
export interface CablePath {
  id: number;
  d: string;
  tag: { x: number; y: number; text: string } | null;
}

const LANES = 12;

/** Lines for the cables with an end in view. They leave a port through the
 * gap beside its device and run down one side of the rack; a cable to
 * somewhere else ends at the right edge with a tag. */
export function cablePaths(
  cables: RackCable[],
  here: Map<number, Anchor>,
  all: Map<number, ListedPort>,
  view: {
    left: number;
    right: number;
    otherSide: string;
    /** Whether a port is drawn when you look from the other side. */
    onOther: (port: number) => boolean;
    nameOf: (port: number) => string | null;
  },
): CablePath[] {
  const middle = (view.left + view.right) / 2;
  const out: CablePath[] = [];
  cables.forEach((c, i) => {
    let a = here.get(c.a);
    let b = here.get(c.b);
    const away = (port: number, name: string) => (view.onOther(port) ? view.otherSide : name);
    let text = all.has(c.b) ? away(c.b, c.farName) : c.farName;
    if (!a && b) {
      [a, b] = [b, undefined];
      text = away(c.a, view.nameOf(c.a) ?? '');
    }
    if (!a) return;
    const gap = (p: Anchor) => (p.up ? p.top : p.bottom);
    if (!b) {
      const y = gap(a);
      out.push({ id: c.id, d: `M${a.x} ${a.y}V${y}H${view.right}`, tag: { x: view.right, y, text } });
      return;
    }
    const [ya, yb] = [gap(a), gap(b)];
    if (Math.abs(ya - yb) < 6) {
      out.push({ id: c.id, d: `M${a.x} ${a.y}V${ya}H${b.x}V${b.y}`, tag: null });
      return;
    }
    const lane = 10 + (i % LANES) * 5;
    const side = (a.x + b.x) / 2 < middle ? view.left - lane : view.right + lane;
    out.push({ id: c.id, d: `M${a.x} ${a.y}V${ya}H${side}V${yb}H${b.x}V${b.y}`, tag: null });
  });
  return out;
}

const codeOf = (path: string) => path.split('/').pop() ?? '';
function farDevice(c: CableOnPort): string {
  return c.far.device_name ?? c.far.path.split('/').slice(-2)[0] ?? '';
}

/** Where a port leads, in words: "Core switch port 1 → Patch panel A port 1 → Room 101 outlet port A". */
export function summary(p: ListedPort, all: Map<number, ListedPort>, names: Map<number, string>): string {
  const label = (q: ListedPort) => `${names.get(q.device_id) ?? q.path.split('/').slice(-2)[0]} port ${portName(q)}`;
  const seen = new Set<number>();
  // Follows cables from one side of a port, through panel ports.
  const walk = (from: ListedPort, side: 'front' | 'rear'): string[] => {
    const steps: string[] = [];
    let at: ListedPort | undefined = from;
    let way: 'front' | 'rear' = side;
    while (at) {
      const c: CableOnPort | null = at[way];
      if (!c || seen.has(c.connection_id)) break;
      seen.add(c.connection_id);
      const next: ListedPort | undefined = all.get(c.far.port_id);
      steps.push(next ? label(next) : `${farDevice(c)} port ${codeOf(c.far.path)}`);
      if (next?.role !== 'passive') {
        if (next?.attached_device_name) steps.push(next.attached_device_name);
        break;
      }
      at = next;
      way = c.far.side === 'front' ? 'rear' : 'front';
    }
    return steps;
  };
  const before = walk(p, 'front');
  const after = walk(p, 'rear');
  if (p.attached_device_name) after.push(p.attached_device_name);
  // A switch port reads outwards; a panel port reads from the patch cord to the wall.
  const route = p.role === 'passive' ? [...before.reverse(), label(p), ...after] : [label(p), ...before, ...after];
  if (route.length > 1) return route.join(' → ');
  return `${label(p)}, ${USE_TEXT[portUse(p)]}`;
}
