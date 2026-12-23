// The port layout editor: a drawing of a device's front and back with its
// blocks of ports, moved by dragging, with the arrow keys or with buttons.
// It changes the picture and the port list, never the device itself.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Link, useBlocker, useParams, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Plus, Save, Trash2, Undo2 } from 'lucide-react';
import { ApiError, api } from '../../../api';
import { useProject } from '../../../layout/Shell';
import { link } from '../../../links';
import type { Device, ListedPort, PortGroup, Template, TemplateImpact, TemplateIn, TemplateSummary } from '../../../types.ts';
import { Button, Card, ErrorBox, Field, Modal, PageHeader, SelectField, Spinner, message, useLoad, useToast } from '../../../ui';
import { useMedia } from '../../cabling/media';
import { byBrand } from '../../devices/modelSearch.ts';
import { useGoBack } from '../common';
import { portUse } from './cables.ts';
import { CELL, LABEL_H, PORT_H, ROW_H } from './geometry.ts';
import { add, blockCount, generate, isPowerGroup, isStrip, move, open, patch, problem, remove, resize, startFrom, toTemplate, undo, type Block, type Draft, type Grid, type NewKind, type Side } from './layoutModel.ts';
import { PortArt, PortSymbols } from './PortArt';

interface Layout {
  template: TemplateIn;
  grid: Grid;
  source: 'template' | 'builtin' | 'none';
  version: string;
  mates: { id: number; name: string }[];
  left_out: string[];
  /** Names of ports outside the layout, on all of these devices. */
  reserved: string[];
  can_edit: boolean;
}
interface Report {
  needs_confirmation: boolean;
  /** Sent back to go ahead with exactly what was listed. */
  confirm?: string | null;
  devices: TemplateImpact[];
}
type Scope = 'model' | 'device';

const PAD = 10;
const HEAD = 26;
const FIBRE = /^(LC|SC|ST|E2000|MPO|Q?SFP)/;
const PASSIVE = ['patch_panel', 'fibre_panel', 'wall_outlet'];
const SIDES: Side[] = ['front', 'rear'];
const sideText = (s: Side) => (s === 'front' ? 'Front' : 'Back');
const kindText = (g: PortGroup) => (isPowerGroup(g) ? 'Power' : FIBRE.test(g.connector ?? '') ? 'Fibre' : 'Network');

export function LayoutPage() {
  const { id } = useParams();
  const device = useLoad(() => api.get<Device>(`/api/devices/${id}`), [id]);
  const layout = useLoad(() => api.get<Layout>(`/api/devices/${id}/layout`), [id]);
  const ports = useLoad(() => api.get<{ ports: ListedPort[] }>(`/api/devices/${id}/ports`).then((r) => r.ports), [id]);
  const error = device.error ?? layout.error ?? ports.error;
  if (error) return <ErrorBox error={error} onRetry={() => { device.reload(); layout.reload(); ports.reload(); }} />;
  if (!device.data || !layout.data || !ports.data) return <Spinner />;
  return <Editor key={`${id}.${layout.data.version}`} device={device.data} layout={layout.data} ports={ports.data} />;
}

function Editor({ device, layout, ports }: { device: Device; layout: Layout; ports: ListedPort[] }) {
  const { project } = useProject();
  const toast = useToast();
  const goBack = useGoBack();
  const { grid, mates, can_edit: canEdit } = layout;
  const [draft, setDraft] = useState<Draft>(() => open(layout.template));
  const [picked, setPicked] = useState<number | null>(null);
  // A layout offered on the device's page: filled in, not saved. The offer is
  // for this device; others with the same layout may be another model.
  const offered = useSearchParams()[0].get('from');
  const [scope, setScope] = useState<Scope>(offered ? 'device' : 'model');
  const [report, setReport] = useState<Report | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [asking, setAsking] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const leaving = useRef(false);
  const checking = useRef<Promise<unknown>>(Promise.resolve());
  const start = useMemo(() => JSON.stringify(toTemplate(open(layout.template))), [layout]);
  const template = useMemo(() => toTemplate(draft), [draft]);
  const now = JSON.stringify(template);
  const dirty = now !== start;
  const wrong = problem(draft);
  const url = `/api/devices/${device.id}/layout`;
  const body = (confirm?: string | null) => ({ template, scope, version: layout.version, confirm });
  const name = device.name ?? device.code;
  const names = new Map(mates.map((m) => [m.id, m.name]));

  const use = (t: Template) => {
    const n = startFrom(draft, t, grid);
    if (!n) return toast.error(t.u_height ? `“${t.name}” is ${t.u_height}U high. Set this device’s height to that first.` : `“${t.name}” doesn’t fit this device’s height.`);
    setDraft(n);
    setPicked(null);
  };
  useEffect(() => {
    if (!offered || !canEdit) return;
    let live = true;
    api.get<Template>(`/api/templates/${offered}`).then((t) => live && use(t), (e) => live && toast.error(e));
    return () => {
      live = false;
    };
  }, [offered]); // eslint-disable-line react-hooks/exhaustive-deps

  // What saving would remove, a moment after each change.
  useEffect(() => {
    setReport(null);
    setRefused(null);
    if (!dirty || wrong || !canEdit) return;
    let live = true;
    const t = setTimeout(async () => {
      // One check at a time; those overtaken by a newer change are skipped.
      await checking.current;
      if (!live) return;
      checking.current = api.put<Report>(`${url}?dry_run=true`, body()).then(
        (r) => live && setReport(r),
        // Only an answer about the layout counts: saving checks again anyway.
        (e) => live && e instanceof ApiError && e.status < 500 && setRefused(message(e)),
      );
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [now, scope, wrong]); // eslint-disable-line react-hooks/exhaustive-deps

  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !leaving.current && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (!dirty) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', stay);
    return () => window.removeEventListener('beforeunload', stay);
  }, [dirty]);

  const save = async (confirmed?: string | null) => {
    setBusy(true);
    try {
      if (!confirmed) {
        const r = await api.put<Report>(`${url}?dry_run=true`, body());
        if (r.needs_confirmation) return setAsking(r);
      }
      await api.put(url, body(confirmed));
      leaving.current = true;
      toast.ok('Layout saved');
      goBack(link.device(project.id, device.id));
    } catch (e) {
      // Something else would go too by now: show the new list.
      const now = e instanceof ApiError && e.status === 409 ? (e.body as Report) : null;
      if (now?.needs_confirmation) return setAsking(now);
      setAsking(null);
      if (e instanceof ApiError && e.status < 500) setRefused(message(e));
      else toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const added = (kind: NewKind) => {
    const n = add(draft, kind, grid, layout.reserved);
    if (!n) return toast.error('There’s no room for more ports on either side.');
    setDraft(n);
    setPicked(n.blocks.length - 1);
  };
  const inLayout = new Set(generate(draft.blocks).map((p) => p.code));
  const outside = layout.left_out.filter((c) => !inLayout.has(c));
  const joining = layout.left_out.filter((c) => inLayout.has(c));
  const block = picked != null ? draft.blocks[picked] : undefined;
  const removed = report?.devices.filter((d) => d.ports_removed.length || d.cables_removed.length) ?? [];

  return (
    <div>
      <PortSymbols />
      <nav className="crumbs"><Link to={link.device(project.id, device.id)}>{name}</Link></nav>
      <PageHeader
        title="Port layout"
        subtitle="This only changes the picture and the port list. It never changes the device itself."
        actions={
          canEdit && (
            <>
              <Button icon={<Undo2 size={15} />} disabled={draft.past.length === 0} onClick={() => { setDraft(undo(draft)); setPicked(null); }}>Undo</Button>
              <Button variant="primary" icon={<Save size={15} />} busy={busy} disabled={!dirty || !!wrong || !!refused} onClick={() => save()}>Save</Button>
            </>
          )
        }
      />
      {!canEdit && <p className="small muted">You can look at this layout but not change it.</p>}
      <ErrorBox error={wrong ?? refused} />
      <div className="layout-page">
        <div className="stack">
          {canEdit && (
            <div className="row layout-tools">
              <span className="small muted">Add</span>
              <Button icon={<Plus size={15} />} onClick={() => added('network')}>Network</Button>
              <Button icon={<Plus size={15} />} onClick={() => added('fibre')}>Fibre</Button>
              <Button icon={<Plus size={15} />} onClick={() => added('power')}>Power</Button>
              <CommonLayouts
                projectId={project.id}
                type={layout.template.device_type}
                onPick={use}
              />
            </div>
          )}
          <Faces draft={draft} grid={grid} whole={!!layout.template.u_height} passive={PASSIVE.includes(layout.template.device_type)} ports={ports} picked={picked} canEdit={canEdit} onPick={setPicked} onChange={setDraft} />
          {canEdit && <p className="small muted"><span className="layout-mouse">Drag a block to move it, also to the other side, or use the arrow keys.</span><span className="layout-touch">Tap a block, then use its buttons to move it.</span> Its ports keep their names and cables.</p>}
          {outside.length > 0 && <p className="small muted">Not in this layout: {outside.join(', ')}. They stay on the device.</p>}
          {joining.length > 0 && <p className="small muted">Already on the device and now part of the layout: {joining.join(', ')}. They keep their settings and cables.</p>}
        </div>
        <aside className="layout-panels" aria-label="Block of ports">
          {block && picked != null && canEdit ? (
            <BlockPanel
              key={picked}
              block={block}
              codes={generate(draft.blocks).filter((p) => p.group === picked).map((p) => p.code)}
              grid={grid}
              onResize={(count, lines) => setDraft(resize(draft, picked, count, lines, grid))}
              onMove={(face, row, col) => setDraft(move(draft, picked, face, row, col, grid))}
              onPatch={(ch) => setDraft(patch(draft, picked, ch))}
              onRemove={() => {
                setDraft(remove(draft, picked));
                setPicked(null);
              }}
              onClose={() => setPicked(null)}
            />
          ) : (
            canEdit && <Card title="Block of ports"><p className="small muted">{draft.blocks.length ? 'Click a block to change it.' : 'No ports yet. Add some, or start from a common layout.'}</p></Card>
          )}
          {canEdit && mates.length > 1 && (
            <Card title="Change">
              <div className="stack" role="radiogroup" aria-label="Which devices to change">
                <label className="layout-choice">
                  <input type="radio" name="scope" checked={scope === 'model'} onChange={() => setScope('model')} />
                  <span>All {mates.length} devices like this<span className="small muted">{mates.slice(0, 6).map((m) => m.name).join(', ')}{mates.length > 6 ? ` and ${mates.length - 6} more` : ''}</span></span>
                </label>
                <label className="layout-choice">
                  <input type="radio" name="scope" checked={scope === 'device'} onChange={() => setScope('device')} />
                  <span>Just this one<span className="small muted">{name}</span></span>
                </label>
              </div>
            </Card>
          )}
          {removed.length > 0 && (
            <section className="confirm stack" aria-label="What would be removed">
              <strong className="small">Saving would remove</strong>
              <Removed devices={removed} names={names} />
            </section>
          )}
        </aside>
      </div>
      {asking && (
        <Modal
          title="Remove these?"
          onClose={() => setAsking(null)}
          footer={
            <>
              <Button onClick={() => setAsking(null)}>Cancel</Button>
              <Button variant="danger" busy={busy} onClick={() => save(asking.confirm)}>Remove them and save</Button>
            </>
          }
        >
          <div className="stack"><Removed devices={asking.devices.filter((d) => d.ports_removed.length || d.cables_removed.length)} names={names} /></div>
        </Modal>
      )}
      {blocker.state === 'blocked' && (
        <Modal
          title="Leave without saving?"
          onClose={() => blocker.reset()}
          footer={
            <>
              <Button onClick={() => blocker.reset()}>Keep editing</Button>
              <Button variant="danger" onClick={() => blocker.proceed()}>Leave without saving</Button>
            </>
          }
        >
          <p>Your changes to this port layout haven’t been saved.</p>
        </Modal>
      )}
    </div>
  );
}

function Removed({ devices, names }: { devices: TemplateImpact[]; names: Map<number, string> }) {
  return (
    <>
      {devices.map((d) => (
        <div key={d.device_id} className="small layout-removed">
          <strong>{names.get(d.device_id) ?? d.path}</strong>
          {d.ports_removed.length > 0 && <div>Ports: <span>{d.ports_removed.join(', ')}</span></div>}
          {d.cables_removed.length > 0 && <div>Cables: <ul>{d.cables_removed.map((c) => <li key={c}>{c}</li>)}</ul></div>}
        </div>
      ))}
    </>
  );
}

function CommonLayouts({ projectId, type, onPick }: { projectId: number; type: string; onPick: (t: Template) => void }) {
  const toast = useToast();
  const list = useLoad(() => api.get<{ templates: TemplateSummary[] }>(`/api/projects/${projectId}/templates`).then((r) => r.templates.filter((t) => t.device_type === type)), [projectId, type]);
  if (!list.data?.length) return null;
  return (
    <select className="input" aria-label="Start from a common layout" value="" onChange={(e) => api.get<Template>(`/api/templates/${e.target.value}`).then(onPick, toast.error)}>
      <option value="">Start from a common layout…</option>
      {byBrand(list.data).map((g) => <optgroup key={g.brand} label={g.brand}>{g.items.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>)}
    </select>
  );
}

function Faces({ draft, grid, whole, passive, ports, picked, canEdit, onPick, onChange }: {
  draft: Draft;
  grid: Grid;
  /** Draw the full height; otherwise only as far as there are ports. */
  whole: boolean;
  passive: boolean;
  ports: ListedPort[];
  picked: number | null;
  canEdit: boolean;
  onPick: (i: number | null) => void;
  onChange: (d: Draft) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const press = useRef<{ i: number; x: number; y: number; dx: number; dy: number; moved: boolean } | null>(null);
  const [dragged, setDragged] = useState<Draft | null>(null);
  const shown = dragged ?? draft;
  const strip = isStrip(grid);
  const rows = whole ? grid.rows : Math.min(grid.rows, Math.max(strip ? 24 : 2, ...draft.blocks.map((b) => b.group.grid_row + b.group.rows + 2)));
  const w = grid.cols * CELL + 2 * PAD;
  const h = rows * ROW_H + 2 * PAD;
  // Front above back; for a tall strip, side by side.
  const at = (s: Side) => (s === 'front' ? { x: 0, y: HEAD } : strip ? { x: w + 60, y: HEAD } : { x: 0, y: 2 * HEAD + h + 14 });
  const width = strip ? 2 * w + 60 : w;
  const height = at('rear').y + h + 2;
  const used = useMemo(() => new Set(ports.filter((p) => portUse(p) === 'used').map((p) => p.code)), [ports]);
  const made = useMemo(() => generate(shown.blocks), [shown]);

  const inDrawing = (e: PointerEvent) => new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
  const box = (g: PortGroup) => ({ x: at(g.face).x + PAD + g.grid_col * CELL, y: at(g.face).y + PAD + g.grid_row * ROW_H, width: g.cols * CELL, height: g.rows * ROW_H });
  const down = (e: PointerEvent, i: number) => {
    // On a touch screen a drag scrolls; the buttons move a block there.
    if (!canEdit || e.button !== 0 || e.pointerType === 'touch') return;
    const p = inDrawing(e);
    const b = box(draft.blocks[i].group);
    press.current = { i, x: e.clientX, y: e.clientY, dx: p.x - b.x, dy: p.y - b.y, moved: false };
  };
  const moving = (e: PointerEvent) => {
    const p = press.current;
    if (!p) return;
    if (!(e.buttons & 1)) return stop();
    if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 5) return;
    if (!p.moved) {
      p.moved = true;
      svg.current!.setPointerCapture(e.pointerId);
      onPick(p.i);
    }
    const c = inDrawing(e);
    const rear = at('rear');
    const face: Side = strip ? (c.x < rear.x - 30 ? 'front' : 'rear') : c.y < rear.y - HEAD / 2 - 7 ? 'front' : 'rear';
    const row = Math.round((c.y - p.dy - at(face).y - PAD) / ROW_H);
    const col = Math.round((c.x - p.dx - at(face).x - PAD) / CELL);
    setDragged(move(draft, p.i, face, Math.min(row, rows - draft.blocks[p.i].group.rows), col, grid));
  };
  const stop = () => {
    press.current = null;
    setDragged(null);
  };
  const up = () => {
    const d = dragged;
    stop();
    if (d && d !== draft) onChange(d);
  };
  const key = (e: KeyboardEvent, i: number) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      return onPick(i);
    }
    if (e.key === 'Escape') return press.current ? stop() : onPick(null);
    const way = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    if (!way || !canEdit) return;
    e.preventDefault();
    const g = draft.blocks[i].group;
    onPick(i);
    onChange(move(draft, i, g.face, g.grid_row + way[0], g.grid_col + way[1], grid));
  };

  return (
    <div className="layout-scroll">
      <svg
        ref={svg}
        className={`layout-drawing${strip ? ' strip' : ''}${dragged ? ' dragging' : ''}`}
        viewBox={`0 0 ${width} ${height}`}
        style={strip ? { width } : undefined}
        role="group"
        aria-label="Front and back of the device"
        onPointerMove={moving}
        onPointerUp={up}
        onPointerCancel={stop}
      >
        {SIDES.map((s) => (
          <g key={s} className="layout-face" data-face={s}>
            <text className="layout-side" x={at(s).x} y={at(s).y - 9}>{sideText(s)}</text>
            <rect className="layout-body" x={at(s).x + 1} y={at(s).y} width={w - 2} height={h} rx={5} onClick={() => onPick(null)} />
            {!shown.blocks.some((b) => b.group.face === s) && <text className="layout-empty" x={at(s).x + w / 2} y={at(s).y + h / 2} textAnchor="middle" dominantBaseline="central">No ports here</text>}
          </g>
        ))}
        {shown.blocks.map((b, i) => {
          const mine = made.filter((p) => p.group === i);
          const r = box(b.group);
          const power = isPowerGroup(b.group);
          const look = { medium: power ? 'power' : 'copper', connector: b.group.connector ?? null, transceiver: null, role: b.group.role ?? (passive ? 'passive' : 'active') } as const;
          if (FIBRE.test(look.connector ?? '')) (look as { medium: string }).medium = 'fiber';
          return (
            <g
              key={i}
              className={`layout-block${picked === i ? ' selected' : ''}`}
              data-face={b.group.face}
              role="button"
              tabIndex={0}
              aria-pressed={picked === i}
              aria-label={`${title(b, mine.map((p) => p.code))}, ${kindText(b.group)}, ${sideText(b.group.face).toLowerCase()}`}
              onClick={() => onPick(i)}
              onKeyDown={(e) => key(e, i)}
              onPointerDown={(e) => down(e, i)}
            >
              <rect className="layout-frame" x={r.x - 2} y={r.y - 1} width={r.width + 4} height={r.height + 2} rx={4} />
              {mine.map((p) => {
                const x = at(p.face).x + PAD + p.col * CELL;
                const y = at(p.face).y + PAD + p.row * ROW_H;
                const below = p.row % 2 === 1; // as on the rack: names above and below a pair of rows
                return (
                  <g key={p.place} data-code={p.code}>
                    <PortArt port={look} use={used.has(p.code) ? 'used' : 'free'} colour={null} x={x + 1} y={y + (below ? 0 : LABEL_H)} w={CELL - 2} h={PORT_H} flip={!below && b.group.rows > 1 && !power} />
                    <text className="layout-name" x={x + CELL / 2} y={below ? y + PORT_H + LABEL_H / 2 : y + LABEL_H / 2} fontSize={p.code.length > 4 ? 6.5 : 9} textAnchor="middle" dominantBaseline="central">{p.code}</text>
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

const title = (b: Block, codes: string[]) => (blockCount(b) === 1 ? `Port ${codes[0]}` : `Ports ${codes[0]} to ${codes[codes.length - 1]}`);

/** A field whose value counts when you press Enter, leave it, or use its arrows. */
function Entry({ label, hint, value, number, min, max, maxLength, onSet }: { label: string; hint?: string; value: string; number?: boolean; min?: number; max?: number; maxLength?: number; onSet: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const set = (v: string) => {
    if (v === value) return;
    onSet(v);
    // Shows what the block really has: a new value arrives just after this.
    setText(value);
  };
  return (
    <Field label={label} hint={hint}>
      {(id) => (
        <input
          id={id}
          className="input"
          type={number ? 'number' : 'text'}
          min={min}
          max={max}
          maxLength={maxLength}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            // The field's own up and down arrows count at once.
            if (number && !(e.nativeEvent as InputEvent).inputType) set(e.target.value);
          }}
          onBlur={() => set(text)}
          onKeyDown={(e) => e.key === 'Enter' && set(text)}
        />
      )}
    </Field>
  );
}

function BlockPanel({ block, codes, grid, onResize, onMove, onPatch, onRemove, onClose }: {
  block: Block;
  codes: string[];
  grid: Grid;
  onResize: (count: number, lines: number) => void;
  onMove: (face: Side, row: number, col: number) => void;
  onPatch: (ch: Partial<PortGroup>) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const media = useMedia();
  const g = block.group;
  const strip = isStrip(grid);
  const lines = strip ? g.cols : g.rows;
  const line = strip ? 'column' : 'row';
  const most = strip ? grid.cols : grid.rows;
  const whole = (v: string, min: number, f: (n: number) => void) => {
    const n = Number(v);
    if (v.trim() !== '' && Number.isInteger(n) && n >= min) f(n);
  };
  const nudge = (what: string, icon: JSX.Element, row: number, col: number) => (
    <Button aria-label={`Move ${what}`} icon={icon} disabled={g.grid_row + row < 0 || g.grid_col + col < 0 || g.grid_row + row + g.rows > grid.rows || g.grid_col + col + g.cols > grid.cols} onClick={() => onMove(g.face, g.grid_row + row, g.grid_col + col)} />
  );
  return (
    <Card title={title(block, codes)} actions={<Button variant="ghost" onClick={onClose}>Close</Button>}>
      <div className="stack">
        <p className="small muted">{kindText(g)}{g.connector ? ` · ${g.connector}` : ''}</p>
        <Entry label="How many ports" number min={1} max={99} value={String(blockCount(block))} hint={lines === 2 ? 'Two rows need an even number, so an odd one is rounded up.'.replace('rows', `${line}s`) : undefined} onSet={(v) => whole(v, 1, (n) => onResize(n, lines))} />
        {most > 1 && (
          <div className="segmented" role="group" aria-label={`Number of ${line}s`}>
            {[1, 2].map((n) => <button key={n} type="button" aria-pressed={lines === n} onClick={() => onResize(blockCount(block), n)}>{n === 1 ? `One ${line}` : `Two ${line}s`}</button>)}
          </div>
        )}
        <div className="row">
          <div className="segmented" role="group" aria-label="Side of the device">
            {SIDES.map((s) => <button key={s} type="button" aria-pressed={g.face === s} onClick={() => onMove(s, g.grid_row, g.grid_col)}>{sideText(s)}</button>)}
          </div>
        </div>
        <div className="row" role="group" aria-label="Move the block">
          {nudge('left', <ArrowLeft size={15} />, 0, -1)}
          {nudge('right', <ArrowRight size={15} />, 0, 1)}
          {nudge('up', <ArrowUp size={15} />, -1, 0)}
          {nudge('down', <ArrowDown size={15} />, 1, 0)}
        </div>
        <details>
          <summary>More options</summary>
          <div className="stack">
            <Entry label="First number" number min={0} value={String(g.start ?? 1)} onSet={(v) => whole(v, 0, (start) => onPatch({ start }))} />
            <Entry label="Letters before the number" hint="Up to 4, such as GE or PSU. Leave empty for just numbers." maxLength={4} value={g.prefix} onSet={(v) => onPatch({ prefix: v.trim().toUpperCase() })} />
            {g.rows > 1 && g.cols > 1 && (
              <SelectField
                label="Numbering"
                value={g.numbering ?? 'column_major'}
                onChange={(e) => onPatch({ numbering: e.target.value as PortGroup['numbering'] })}
                options={[{ value: 'column_major', label: 'Down, then across (1 above 2)' }, { value: 'row_major', label: 'Across, then down' }]}
              />
            )}
            <SelectField
              label="Connector"
              value={g.connector ?? ''}
              onChange={(e) => {
                const connector = e.target.value || null;
                const power = !!media?.connectors.find((c) => c.name === connector)?.media.includes('power');
                // Power ports are never pass-through, even on a panel.
                onPatch({ connector, ...(power ? { role: 'active' } : isPowerGroup(g) ? { role: null } : {}) });
              }}
              options={[{ value: '', label: 'Usual for this device' }, ...(media?.connectors ?? []).map((c) => ({ value: c.name, label: c.name }))]}
            />
            {!isPowerGroup(g) && (
              <SelectField
                label="Speed"
                hint="For new ports. Ports that are there already keep theirs."
                value={String(g.speed ?? '')}
                onChange={(e) => onPatch({ speed: e.target.value ? Number(e.target.value) : null })}
                options={[{ value: '', label: 'Not set' }, ...[...new Set([100, 1000, 2500, 5000, 10000, 25000, 40000, 100000, ...(g.speed ? [g.speed] : [])])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: n < 1000 ? `${n} Mb/s` : `${n / 1000} Gb/s` }))]}
              />
            )}
          </div>
        </details>
        <div><Button variant="danger" icon={<Trash2 size={15} />} onClick={onRemove}>Remove this block</Button></div>
      </div>
    </Card>
  );
}
