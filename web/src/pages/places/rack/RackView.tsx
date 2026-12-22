// The drawing of a rack: devices to scale with their ports, front or back,
// and the cables between them. Everything is one SVG, because cables cross
// from device to device. Pointing at a port only redraws the cable layer
// and the line of text above the drawing.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import type { Device, ListedPort, Rack } from '../../../types.ts';
import { USE_TEXT, cablePaths, portName, portUse, rackCables, summary, untagged, vlanColour, type Anchor } from './cables.ts';
import {
  DRAWING_W, FACE_W, FACE_X, GUTTER, LABEL_H, NAME_W, RAIL, ROW_H, SHELF_NAME, TOP, U_H,
  drawingHeight, drawnDevices, drawnPorts, shelfItems, sideName, slotBox, uAt, uLabel,
  type Box, type DrawnDevice, type DrawnPort, type RackPlacement, type ShelfItem, type Side,
  noteFits,
} from './geometry.ts';
import { PLUG, PortArt, type PortColour } from './PortArt.tsx';

export interface Picked {
  device: number | null;
  port: number | null;
}

const LEFT = GUTTER;
const RIGHT = FACE_X + FACE_W + RAIL;
const MIN_FIT = 0.4; // smaller than this and the drawing scrolls instead
const NO_PORTS: DrawnPort[] = [];

/** Up to two lines that fit, the last one cut short if it must be. */
function lines(text: string, width: number, size: number, max: number): string[] {
  const room = Math.max(3, Math.floor(width / (size * 0.56)));
  const out: string[] = [];
  let rest = text;
  while (rest && out.length < max) {
    if (rest.length <= room) return [...out, rest];
    const at = out.length === max - 1 ? -1 : rest.lastIndexOf(' ', room);
    if (at <= 0) return [...out, `${rest.slice(0, room - 1)}…`];
    out.push(`${rest.slice(0, at)} `);
    rest = rest.slice(at + 1);
  }
  return out;
}

function Words({ text, sub, box, size, max = 2, anchor = 'start', className }: { text: string; sub?: string | null; box: Box; size: number; max?: number; anchor?: 'start' | 'middle'; className?: string }) {
  const fits = Math.max(1, Math.min(max, Math.floor(box.h / (size * 1.1))));
  const rows = lines(text, box.w, size, fits);
  const withSub = sub && rows.length === 1 && box.h > size * 2.1;
  const total = rows.length + (withSub ? 1 : 0);
  const x = anchor === 'middle' ? box.x + box.w / 2 : box.x;
  const y = (i: number) => box.y + box.h / 2 + (i - (total - 1) / 2) * size * 1.12;
  return (
    <>
      <text className={className} fontSize={size} textAnchor={anchor} dominantBaseline="central">
        {rows.map((r, i) => <tspan key={i} x={x} y={y(i)}>{r}</tspan>)}
      </text>
      {withSub && (
        <text className="rack-sub" x={x} y={y(1)} fontSize={size * 0.78} dominantBaseline="central" textAnchor={anchor}>
          {lines(sub, box.w, size * 0.78, 1)[0]}
        </text>
      )}
    </>
  );
}

const Port = memo(function Port({ d, label, selected, tab, colour, numbers }: { d: DrawnPort; label: string; selected: boolean; tab: boolean; colour: PortColour; numbers: boolean }) {
  const { port, box } = d;
  const use = portUse(port);
  const v = colour === 'vlan' ? untagged(port) : null;
  return (
    <g className="rack-port" role="button" tabIndex={tab ? 0 : -1} aria-label={label} aria-pressed={selected} data-pid={port.id} data-port={port.code} data-use={use}>
      <rect className="rack-port-area" x={box.x} y={d.labelAbove ? box.y - LABEL_H : box.y} width={box.w} height={ROW_H} />
      <PortArt port={port} use={use} colour={v ? vlanColour(v.vid) : null} x={box.x + 0.5} y={box.y} w={box.w - 1} h={box.h} flip={d.upsideDown} />
      {numbers && (
        <text className="rack-port-name" x={box.x + box.w / 2} y={d.labelAbove ? box.y - LABEL_H / 2 : box.y + box.h + LABEL_H / 2} fontSize={port.code.length > 4 ? 6.5 : 8.5} textAnchor="middle" dominantBaseline="central">
          {port.code.length > 6 ? `${port.code.slice(0, 5)}…` : port.code}
        </text>
      )}
    </g>
  );
});

interface Look {
  colour: PortColour;
  size: number;
  numbers: boolean;
}
type Match = 'none' | 'match' | 'dim';

const DeviceDrawing = memo(function DeviceDrawing({ d, ports, items, labels, selectedDevice, selectedPort, look, match, canMove }: {
  d: DrawnDevice;
  ports: DrawnPort[];
  items: ShelfItem[];
  labels: Map<number, string>;
  /** Only passed to the device they belong to, so others aren't redrawn. */
  selectedDevice: number | null;
  selectedPort: number | null;
  look: Look;
  match: Match;
  canMove: boolean;
}) {
  const { device, box } = d;
  const k = box.w / FACE_W;
  const shelf = items.length > 0;
  const name = device.name ?? device.code;
  const portList = (list: DrawnPort[]) =>
    list.map((p, i) => (
      <Port key={p.port.id} d={p} label={labels.get(p.port.id) ?? p.port.code} selected={selectedPort === p.port.id} tab={i === 0} colour={look.colour} numbers={look.numbers && k === 1} />
    ));
  const nameW = shelf ? Math.min(SHELF_NAME, box.w / 4) - 18 : ports.length || d.note ? NAME_W * k - 22 : box.w - 30;
  const text = { x: box.x + 16, y: box.y, w: nameW, h: box.h };
  return (
    <g
      className={`rack-device kind-${device.device_type.key}${d.mountedHere ? '' : ' other-face'}${selectedDevice === device.id ? ' selected' : ''}${match === 'none' ? '' : ` ${match}`} status-${device.status}${canMove ? ' movable' : ''}`}
      data-device={device.code}
      data-did={device.id}
    >
      <title>{`${name}${device.name ? ` (${device.code})` : ''}`}</title>
      <g className="rack-device-name-area" role="button" tabIndex={0} aria-pressed={selectedDevice === device.id} aria-label={`${name}${d.note ? `, ${d.note}` : ''}`}>
        <rect className="rack-device-body" x={box.x} y={box.y} width={box.w} height={box.h} rx="3" />
        <path className="rack-device-edge" d={`M${box.x + 2} ${box.y + 1}H${box.x + box.w - 2}`} />
        <rect className="rack-status" x={box.x} y={box.y} width="6" height={box.h} rx="2" />
        <Words className="rack-device-title" text={name} sub={look.numbers ? (device.name ? device.code : (device.model ?? device.device_type.label)) : null} box={text} size={look.size} />
        {d.note && !shelf && noteFits(d, ports, look.size) && <Words className="rack-note" text={d.note} max={1} anchor="middle" size={look.size} box={{ x: box.x + NAME_W * k, y: box.y, w: box.w - NAME_W * k - 10, h: box.h }} />}
      </g>
      {portList(ports)}
      {shelf && (
        <g role="group" aria-label={`On shelf ${device.code}`}>
          {items.map((it) => {
            const n = it.device.name ?? it.device.code;
            const right = it.ports[0]?.box.x ?? it.box.x + it.box.w;
            return (
              <g key={it.device.id} className={`shelf-item${selectedDevice === it.device.id ? ' selected' : ''} status-${it.device.status}${canMove ? ' movable' : ''}`} data-device={it.device.code} data-did={it.device.id} data-shelf={device.id}>
                <title>{`${n} (on ${name})`}</title>
                <g role="button" tabIndex={0} aria-pressed={selectedDevice === it.device.id} aria-label={`${n}, on shelf ${name}`}>
                  <rect className="rack-device-body" x={it.box.x} y={it.box.y} width={it.box.w} height={it.box.h} rx="3" />
                  <rect className="rack-status" x={it.box.x} y={it.box.y} width="5" height={it.box.h} rx="2" />
                  <Words className="rack-device-title" text={n} box={{ x: it.box.x + 13, y: it.box.y, w: right - it.box.x - 18, h: it.box.h }} size={look.size} />
                </g>
                {portList(it.ports)}
                {it.more > 0 && <text className="rack-sub" x={it.box.x + it.box.w - 8} y={it.box.y + it.box.h / 2} fontSize={look.size * 0.8} textAnchor="end" dominantBaseline="central">+{it.more}</text>}
              </g>
            );
          })}
        </g>
      )}
    </g>
  );
});

const Frame = memo(function Frame({ rack, size, canAdd }: { rack: Rack; size: number; canAdd: boolean }) {
  const h = rack.u_height * U_H;
  return (
    <>
      <rect className="rack-inside" x={LEFT} y={TOP - 10} width={RIGHT - LEFT} height={h + 20} rx="4" />
      {[LEFT, RIGHT - RAIL].map((x) => <rect key={x} className="rack-rail" x={x} y={TOP - 10} width={RAIL} height={h + 20} rx="3" />)}
      {Array.from({ length: rack.u_height }, (_, i) => {
        const u = i + 1;
        const b = slotBox(rack, u);
        const n = uLabel(rack, u);
        return (
          <g key={u}>
            <rect className="rack-slot" x={b.x} y={b.y} width={b.w} height={b.h} data-u={u} role={canAdd ? 'button' : undefined} aria-label={canAdd ? `Add a device at U${n}` : undefined} />
            {[LEFT, RIGHT - RAIL].map((x) => (
              <text key={x} className="rack-u" x={x + RAIL / 2} y={b.y + U_H / 2} fontSize={Math.min(22, size)} textAnchor="middle" dominantBaseline="central">{n}</text>
            ))}
          </g>
        );
      })}
    </>
  );
});

type Drag = { device: Device; u: number } | { item: number; shelf: number; over: number | null };

export function RackView({ rack, devices, ports, view, colour, cables, selected, find, onPick, onAdd, onMove, onShelfReorder }: {
  rack: Rack;
  devices: Device[];
  ports: ListedPort[];
  view: Side;
  colour: PortColour;
  cables: 'pointed' | 'all';
  selected: Picked;
  find: string;
  onPick: (s: Picked, byKeyboard: boolean) => void;
  onAdd?: (u: number) => void;
  onMove?: (d: Device, u: number) => void;
  onShelfReorder?: (shelf: Device, ordered: Device[]) => void;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(800);
  const [zoom, setZoom] = useState<number | null>(null); // null: fit
  const [pointed, setPointed] = useState<number | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const press = useRef<{ x: number; y: number; from: number; id: number; shelf: number | null } | null>(null);
  const dragged = useRef(false);
  const down = useRef<{ x: number; y: number; target: EventTarget } | null>(null);

  useLayoutEffect(() => {
    const el = scroll.current!;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const o = new ResizeObserver(measure);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const scale = zoom ?? Math.max(MIN_FIT, Math.min(1.2, width / DRAWING_W));
  // Names stay readable when the drawing is small.
  const size = Math.round(Math.max(15, Math.min(27, 12.5 / scale)));
  const numbers = scale >= 0.55;
  const look = useMemo<Look>(() => ({ colour, size, numbers }), [colour, size, numbers]);

  const names = useMemo(() => new Map(devices.map((d) => [d.id, d.name ?? d.code])), [devices]);
  const all = useMemo(() => new Map(ports.map((p) => [p.id, p])), [ports]);
  const cableList = useMemo(() => rackCables(ports), [ports]);
  const labels = useMemo(
    () =>
      new Map(
        ports.map((p) => {
          const v = untagged(p);
          return [p.id, `Port ${portName(p)}, ${USE_TEXT[portUse(p)]}: ${summary(p, all, names)}${v ? `, VLAN ${v.vid}${v.name ? ` ${v.name}` : ''}` : ''}`];
        }),
      ),
    [ports, all, names],
  );
  const drawn = useMemo(
    () =>
      drawnDevices(rack, devices, ports, view).map((d) => ({
        d,
        ports: d.device.device_type.key === 'tray' ? NO_PORTS : drawnPorts(d, ports),
        items: d.device.device_type.key === 'tray' ? shelfItems(d, devices, ports) : [],
      })),
    [rack, devices, ports, view],
  );
  // Ports you'd see from the other side.
  const onOther = useMemo(() => {
    const ids = new Set<number>();
    for (const d of drawnDevices(rack, devices, ports, view === 'front' ? 'rear' : 'front'))
      for (const p of d.device.device_type.key === 'tray' ? shelfItems(d, devices, ports).flatMap((i) => i.ports) : drawnPorts(d, ports)) ids.add(p.port.id);
    return ids;
  }, [rack, devices, ports, view]);
  const places = useMemo(() => {
    const m = new Map<number, DrawnPort>();
    for (const x of drawn) for (const p of [...x.ports, ...x.items.flatMap((i) => i.ports)]) m.set(p.port.id, p);
    return m;
  }, [drawn]);
  const paths = useMemo(() => {
    const anchors = new Map<number, Anchor>();
    for (const x of drawn)
      for (const p of [...x.ports, ...x.items.flatMap((i) => i.ports)])
        anchors.set(p.port.id, { x: p.box.x + p.box.w / 2, y: p.box.y + p.box.h / 2, up: p.upsideDown, top: x.d.box.y - 2, bottom: x.d.box.y + x.d.box.h + 2 });
    const colours = new Map(cableList.map((c) => [c.id, c.color]));
    return cablePaths(cableList, anchors, all, { left: LEFT, right: RIGHT, otherSide: sideName(view === 'front' ? 'rear' : 'front'), onOther: (id) => onOther.has(id), nameOf: (id) => names.get(all.get(id)?.device_id ?? -1) ?? null }).map((p) => ({ ...p, color: colours.get(p.id) ?? PLUG }));
  }, [drawn, cableList, all, view, onOther, names]);

  // ---- find
  const q = find.trim().toLowerCase();
  const hits = useMemo(() => {
    if (!q) return null;
    const has = (...x: (string | null | undefined)[]) => x.some((t) => t?.toLowerCase().includes(q));
    const found = new Set(devices.filter((d) => has(d.name, d.code, d.hostname, d.model, d.serial_number)).map((d) => d.id));
    const portHits = ports.filter((p) => has(p.interface_name, p.description, p.attached_device_name, p.front?.label, p.front?.far.device_name, ...p.vlans.map((v) => v.name)));
    return { devices: found, ports: portHits, all: new Set([...found, ...portHits.map((p) => p.device_id)]) };
  }, [q, devices, ports]);
  useEffect(() => {
    if (hits?.all.size) svg.current?.querySelector('.rack-device.match')?.scrollIntoView({ block: 'nearest' });
  }, [hits]);

  // ---- which cables are lit
  const lit = useMemo(() => {
    const want = new Set<number>();
    for (const p of ports)
      if (p.id === pointed || p.id === selected.port || (selected.port == null && p.device_id === selected.device)) for (const c of [p.front, p.rear]) if (c) want.add(c.connection_id);
    return want;
  }, [ports, pointed, selected]);

  // ---- pointer and keyboard, for the whole drawing at once
  const pidOf = (t: EventTarget) => {
    const v = (t as Element).closest('[data-pid]')?.getAttribute('data-pid');
    return v ? Number(v) : null;
  };
  const didOf = (t: EventTarget) => (t as Element).closest<SVGElement>('[data-did]');
  const pick = (t: EventTarget, byKeyboard: boolean) => {
    const pid = pidOf(t);
    const did = didOf(t);
    const slot = (t as Element).closest('.rack-slot');
    if (pid != null) onPick({ device: all.get(pid)?.device_id ?? null, port: pid }, byKeyboard);
    else if (did) onPick({ device: Number(did.dataset.did), port: null }, byKeyboard);
    else if (slot && onAdd) onAdd(Number(slot.getAttribute('data-u')));
    else onPick({ device: null, port: null }, byKeyboard);
  };
  const yIn = (clientY: number) => (clientY - svg.current!.getBoundingClientRect().top) / scale;
  const endDrag = useCallback(() => {
    press.current = null;
    setDrag(null);
  }, []);
  const onPointerDown = (e: PointerEvent) => {
    dragged.current = false;
    down.current = { x: e.clientX, y: e.clientY, target: e.target };
    const g = didOf(e.target);
    // Touch scrolls; Move… is in the device's panel.
    if (e.button !== 0 || e.pointerType === 'touch' || !g) return;
    const shelf = g.dataset.shelf ? Number(g.dataset.shelf) : null;
    if (shelf != null ? !onShelfReorder : !onMove) return;
    // `from` is in the drawing, so it holds if the page scrolls meanwhile.
    press.current = { x: e.clientX, y: e.clientY, from: yIn(e.clientY), id: Number(g.dataset.did), shelf };
  };
  const onPointerMove = (e: PointerEvent) => {
    const p = press.current;
    if (!p) return;
    // The button was let go somewhere we didn't see.
    if (!(e.buttons & 1)) return endDrag();
    if (!drag && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 6) return;
    if (!dragged.current) {
      dragged.current = true;
      svg.current!.setPointerCapture(e.pointerId);
      setPointed(null);
    }
    if (p.shelf != null) {
      const over = document.elementsFromPoint(e.clientX, e.clientY).map((x) => x.closest<SVGElement>('.shelf-item')).find((x) => x?.dataset.shelf === String(p.shelf));
      setDrag({ item: p.id, shelf: p.shelf, over: over ? Number(over.dataset.did) : null });
      return;
    }
    const device = devices.find((d) => d.id === p.id);
    const at = (device?.placement as RackPlacement | undefined)?.u;
    if (!device || at == null) return;
    const u = at + uAt(rack, yIn(e.clientY)) - uAt(rack, p.from);
    setDrag({ device, u: Math.max(1, Math.min(rack.u_height + 1 - (device.u_height ?? 1), u)) });
  };
  const onPointerUp = () => {
    const d = drag;
    endDrag();
    if (!d) return;
    if ('device' in d) {
      if (d.u !== (d.device.placement as RackPlacement).u) onMove?.(d.device, d.u);
      return;
    }
    const x = drawn.find((r) => r.d.device.id === d.shelf);
    if (!x || d.over == null || d.over === d.item) return;
    // The order is saved as seen from the front.
    const seen = x.items.map((i) => i.device);
    const moved = seen.find((i) => i.id === d.item)!;
    const rest = seen.filter((i) => i.id !== d.item);
    rest.splice(rest.findIndex((i) => i.id === d.over), 0, moved);
    onShelfReorder?.(x.d.device, x.d.shows === 'rear' ? rest.reverse() : rest);
  };
  const focusPort = (id: number) => svg.current?.querySelector<SVGElement>(`[data-pid="${id}"]`)?.focus();
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && drag) {
      e.stopPropagation();
      return endDrag();
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      return pick(e.target, true);
    }
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    const here = places.get(pidOf(e.target) ?? -1);
    if (!way || !here) return;
    e.preventDefault();
    // The nearest port of the same device in that direction.
    let best: { id: number; far: number } | null = null;
    for (const p of places.values()) {
      if (p.port.device_id !== here.port.device_id) continue;
      const [dx, dy] = [p.box.x - here.box.x, p.box.y - here.box.y];
      const along = dx * way[0] + dy * way[1];
      const across = Math.abs(dx * way[1]) + Math.abs(dy * way[0]);
      if (along > 1 && along + across * 3 < (best?.far ?? Infinity)) best = { id: p.port.id, far: along + across * 3 };
    }
    if (best) focusPort(best.id);
  };

  const canAdd = !!onAdd;
  const canMove = !!onMove;
  const H = drawingHeight(rack);
  const base = useMemo(
    () => (
      <>
        <Frame rack={rack} size={size} canAdd={canAdd} />
        {drawn.map((x) => {
          const mine = (id: number | null) => id != null && (id === x.d.device.id || x.items.some((i) => i.device.id === id));
          const match: Match = !hits ? 'none' : hits.all.has(x.d.device.id) || x.items.some((i) => hits.all.has(i.device.id)) ? 'match' : 'dim';
          return (
            <DeviceDrawing
              key={x.d.device.id}
              d={x.d}
              ports={x.ports}
              items={x.items}
              labels={labels}
              look={look}
              match={match}
              canMove={canMove}
              selectedDevice={mine(selected.device) ? selected.device : null}
              selectedPort={mine(selected.device) ? selected.port : null}
            />
          );
        })}
      </>
    ),
    [rack, size, canAdd, canMove, drawn, hits, labels, look, selected],
  );
  const shown = cables === 'all' ? paths : paths.filter((p) => lit.has(p.id));
  // One tag per place and text, however many cables end there.
  const tags = new Map<string, { x: number; y: number; text: string }>();
  for (const p of shown) if (p.tag && (cables !== 'all' || lit.has(p.id) || lit.size === 0)) tags.set(`${Math.round(p.tag.y)}/${p.tag.text}`, p.tag);
  const rowsAt = new Map<number, number>();
  const ring = (id: number | null, className: string) => {
    const p = id != null ? places.get(id) : undefined;
    return p && <rect className={className} x={p.box.x - 1} y={p.box.y - 1.5} width={p.box.w + 2} height={p.box.h + 3} rx="3" />;
  };
  const target = pointed != null ? all.get(pointed) : selected.port != null ? all.get(selected.port) : undefined;
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const told = target
    ? summary(target, all, names)
    : hits
      ? [hits.devices.size > 0 || hits.ports.length === 0 ? count(hits.devices.size, 'device') : null, hits.ports.length ? count(hits.ports.length, 'port') : null].filter(Boolean).join(' and ') + ' found'
      : 'Point at a port to see where its cable goes.';
  const step = (f: number) => setZoom(Math.max(0.3, Math.min(2.5, scale * f)));

  return (
    <div className="rack-view">
      <div className="rack-bar">
        <div className="rack-summary" role="status" title={told}><span>{told}</span></div>
        <div className="rack-zoom" role="group" aria-label="Zoom">
          <button type="button" aria-label="Zoom out" onClick={() => step(0.8)}><ZoomOut size={16} /></button>
          <button type="button" aria-pressed={zoom === null} onClick={() => setZoom(null)}>Fit</button>
          <button type="button" aria-label="Zoom in" onClick={() => step(1.25)}><ZoomIn size={16} /></button>
        </div>
      </div>
      <div className="rack-scroll" ref={scroll}>
        <svg
          ref={svg}
          className={`rack-drawing${drag ? ' dragging' : ''}`}
          role="group"
          aria-label={`Rack, ${sideName(view)}`}
          data-face={view}
          width={DRAWING_W * scale}
          height={H * scale}
          viewBox={`0 0 ${DRAWING_W} ${H}`}
          onPointerOver={(e) => !drag && e.pointerType !== 'touch' && setPointed(pidOf(e.target))}
          onPointerLeave={() => setPointed(null)}
          onFocus={(e) => setPointed(pidOf(e.target))}
          onBlur={() => setPointed(null)}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={endDrag}
          onKeyDown={onKeyDown}
          onClick={(e) => {
            if (dragged.current) return;
            // What was under the pointer when it went down is what was meant.
            const d = down.current;
            pick(d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 10 ? d.target : e.target, false);
          }}
        >
          {base}
          <g className="rack-cables" fill="none">
            {shown.map((p) => {
              const on = lit.has(p.id);
              return (
                <g key={p.id} data-cable={p.id} className={on ? 'lit' : lit.size ? 'faint' : undefined}>
                  <path className="rack-cable-edge" d={p.d} />
                  <path d={p.d} stroke={p.color} />
                </g>
              );
            })}
          </g>
          <g className="rack-tags">
            {[...tags.values()].map((t) => {
              const n = rowsAt.get(Math.round(t.y)) ?? 0;
              rowsAt.set(Math.round(t.y), n + 1);
              const fs = Math.min(20, size);
              const w = t.text.length * fs * 0.6 + 14;
              const y = t.y + n * fs * 1.5;
              return (
                <g key={`${t.y}/${t.text}`}>
                  <rect x={DRAWING_W - 4 - w} y={y - fs * 0.7} width={w} height={fs * 1.4} rx="4" />
                  <text x={DRAWING_W - 4 - w / 2} y={y} fontSize={fs} textAnchor="middle" dominantBaseline="central">{t.text}</text>
                </g>
              );
            })}
          </g>
          <g className="rack-rings" fill="none">
            {hits?.ports.map((p) => <g key={p.id}>{ring(p.id, 'found')}</g>)}
            {ring(selected.port, 'chosen')}
            {pointed !== selected.port && ring(pointed, 'pointed')}
            {drag && 'device' in drag && (() => {
              const b = slotBox(rack, drag.u, drag.device.u_height ?? 1);
              return <rect className="rack-ghost" x={b.x} y={b.y} width={b.w} height={b.h} rx="4" />;
            })()}
            {drag && 'item' in drag && drag.over != null && drag.over !== drag.item && (() => {
              const b = drawn.flatMap((x) => x.items).find((i) => i.device.id === drag.over)?.box;
              return b && <path className="rack-ghost" d={`M${b.x - 4} ${b.y}V${b.y + b.h}`} />;
            })()}
          </g>
        </svg>
      </div>
    </div>
  );
}
