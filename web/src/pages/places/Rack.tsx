// A rack: a drawing of its front or back with ports and cables, zero-U
// devices at the sides, and devices added by clicking a free U or moved by
// dragging. `Elevation` is the simpler drawing used for racks side by side.
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowDownToLine, FlipHorizontal2, MoveRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../../api';
import { useProject } from '../../layout/Shell';
import { link } from '../../links';
import { RACK_TYPE_LABEL, type Device, type ListedPort, type Placement, type Rack, type RackType, type Room } from '../../types';
import { Badge, Button, Card, ErrorBox, FormModal, Modal, PageHeader, SelectField, Spinner, Tabs, TextArea, TextField, message, useLoad, useToast } from '../../ui';
import { DeviceForm, MoveDevice } from '../devices/DeviceForm';
import { PortsPanel } from '../cabling/PortsPanel';
import { RackPowerPanel } from '../power/Power';
import { Crumbs, DeleteModal, KeyValues, NameWithCode, num, useForm, useGoBack } from './common';
import { MoveRack } from './Move';
import { BomButton, ReportButton } from '../Exports';
import { PlaceInRack, PlaceOnShelf, saveShelfOrder, useUnplaced, type RoomChoice } from './Quick';
import { PortKey, PortSymbols, type PortColour } from './rack/PortArt';
import { DevicePorts, PortSide } from './rack/RackSide';
import { RackView, type Picked } from './rack/RackView';
import { sideName } from './rack/geometry';

export function RackForm({
  rooms,
  choices,
  projectId,
  existing,
  onClose,
  onSaved,
}: {
  rooms: Room[];
  /** "Where" choices across the project (instead of one floor's rooms). */
  choices?: RoomChoice[];
  projectId: number;
  existing?: Rack;
  onClose: () => void;
  onSaved: (r: Rack) => void;
}) {
  const where = choices ?? rooms.map((r) => ({ id: r.id, label: `${r.code}${r.name ? ` (${r.name})` : ''}`, locationId: null }));
  const f = useForm({
    room_id: String(existing?.room_id ?? (choices ? choices[0]?.id : (rooms.find((r) => !r.is_default) ?? rooms[0])?.id) ?? ''),
    code: existing?.code ?? '',
    name: existing?.name ?? '',
    u_height: String(existing?.u_height ?? 42),
    width: existing?.width ?? '19in',
    depth_mm: existing?.depth_mm != null ? String(existing.depth_mm) : '',
    numbering: existing?.numbering ?? 'bottom_up',
    rack_type: existing?.rack_type ?? 'enclosed',
    manufacturer: existing?.manufacturer ?? '',
    model: existing?.model ?? '',
    row_label: existing?.row_label ?? '',
    row_position: existing?.row_position != null ? String(existing.row_position) : '',
    notes: existing?.notes ?? '',
  });
  const roomId = f.values.room_id;
  const setValues = f.setValues;
  useEffect(() => {
    if (existing || !roomId) return;
    api
      .get<{ code: string }>(`/api/projects/${projectId}/next-code?kind=rack&room_id=${roomId}`)
      .then((r) => setValues((v) => (v.code ? v : { ...v, code: r.code })))
      .catch(() => {});
  }, [existing, projectId, roomId, setValues]);
  return (
    <FormModal
      title={existing ? `Edit rack ${existing.code}` : 'Add rack'}
      wide
      onClose={onClose}
      onSubmit={async () => {
        const body = {
          ...f.values,
          room_id: Number(f.values.room_id),
          u_height: Number(f.values.u_height),
          depth_mm: num(f.values.depth_mm),
          row_label: f.values.row_label.trim() || null,
          row_position: f.values.row_position ? Number(f.values.row_position) : null,
        };
        const saved = existing
          ? await api.patch<Rack>(`/api/racks/${existing.id}`, body)
          : await api.post<Rack>(`/api/rooms/${body.room_id}/racks`, body);
        onSaved(saved);
      }}
    >
      {where.length > 1 && (
        <SelectField label={choices ? 'Where' : 'Room'} {...f.bind('room_id')} options={where.map((r) => ({ value: String(r.id), label: r.label }))} />
      )}
      {choices && where.length === 1 && <p className="small muted">In {where[0].label}</p>}
      <div className="grid-2">
        <TextField label="Name" placeholder="e.g. Server rack, Network cabinet" {...f.bind('name')} />
        <TextField label="Code" required maxLength={16} hint="Suggested; change it if you like" {...f.bind('code')} />
        <TextField label="Height (U)" type="number" min={1} max={60} required {...f.bind('u_height')} />
        <TextField label="Depth (mm)" type="number" min={1} {...f.bind('depth_mm')} />
        <SelectField label="Width" {...f.bind('width')} options={[{ value: '19in', label: '19 inch' }, { value: '23in', label: '23 inch' }, { value: '10in', label: '10 inch' }]} />
        <SelectField
          label="Type"
          {...f.bind('rack_type')}
          options={(Object.keys(RACK_TYPE_LABEL) as RackType[]).map((k) => ({ value: k, label: RACK_TYPE_LABEL[k] }))}
        />
        <TextField label="Manufacturer" maxLength={100} placeholder="e.g. APC, StarTech, Tripp Lite" {...f.bind('manufacturer')} />
        <TextField label="Model" maxLength={100} {...f.bind('model')} />
        <TextField label="Row" maxLength={16} placeholder="e.g. A" hint="Racks in the same row stand side by side" {...f.bind('row_label')} />
        <TextField label="Position in the row" type="number" min={1} max={999} hint="1 is leftmost, seen from the front" {...f.bind('row_position')} />
        <SelectField label="U numbering" {...f.bind('numbering')} options={[{ value: 'bottom_up', label: 'U1 at the bottom' }, { value: 'top_down', label: 'U1 at the top' }]} />
      </div>
      <TextArea label="Notes" {...f.bind('notes')} />
    </FormModal>
  );
}

type Face = 'front' | 'rear';
type RackSlot = Extract<Placement, { type: 'rack' }>;
const NOTHING: Picked = { device: null, port: null };
const NONE: never[] = [];

/** Starts afresh for each rack: nothing selected, no old message. */
export function RackPage() {
  const { id } = useParams();
  return <OneRack key={id} />;
}

function OneRack() {
  const { project, canWrite } = useProject();
  const { id } = useParams();
  const toast = useToast();
  const goBack = useGoBack();
  const rack = useLoad(() => api.get<Rack>(`/api/racks/${id}`), [id]);
  const [face, setFace] = useState<Face>('front');
  const [params, setParams] = useSearchParams();
  const view = (['patching', 'power'] as const).find((v) => v === params.get('view')) ?? 'elevation';
  const [picked, setPicked] = useState<Picked>(NOTHING);
  const ports = useLoad(() => api.get<{ ports: ListedPort[] }>(`/api/racks/${id}/ports`).then((x) => x.ports), [id]);
  const [colour, setColour] = useState<PortColour>('use');
  const [cables, setCables] = useState<'pointed' | 'all'>('pointed');
  const [find, setFind] = useState('');
  const aside = useRef<HTMLElement>(null);
  const toSide = useRef(false);
  const [modal, setModal] = useState<
    { type: 'edit' | 'delete' | 'move' | 'move-rack' } | { type: 'add' | 'place' | 'choose'; u: number | null } | { type: 'shelf-add' | 'shelf-place'; shelf: Device } | null
  >(null);
  const [placed, setPlaced] = useState(0);
  const unplaced = useUnplaced(project.id, 'rack', placed);
  const waiting = unplaced.devices?.length ?? 0;
  const [error, setError] = useState<string | null>(null);
  const devices = rack.data?.devices ?? NONE;
  const portList = ports.data ?? NONE;
  const portById = useMemo(() => new Map(portList.map((p) => [p.id, p])), [portList]);
  const names = useMemo(() => new Map(devices.map((d) => [d.id, d.name ?? d.code])), [devices]);
  const select = (device: number | null) => setPicked({ device, port: null });
  const reload = () => {
    rack.reload();
    ports.reload();
  };
  const pick = useCallback((p: Picked, byKeyboard: boolean) => {
    setPicked(p);
    // With the keyboard, go to what just opened; Escape comes back.
    toSide.current = byKeyboard && p.device != null;
  }, []);
  useEffect(() => {
    if (toSide.current) aside.current?.focus();
    toSide.current = false;
  }, [picked]);
  const close = useCallback(() => {
    const from = picked.port != null ? `[data-pid="${picked.port}"]` : `[data-did="${picked.device}"] [role=button]`;
    setPicked(NOTHING);
    if (aside.current?.contains(document.activeElement)) document.querySelector<SVGElement>(`.rack-drawing ${from}`)?.focus();
  }, [picked]);
  useEffect(() => {
    if (picked.device == null || modal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [picked, modal, close]);
  if (rack.error) return <ErrorBox error={rack.error} onRetry={rack.reload} />;
  if (!rack.data) return <Spinner />;
  const r = rack.data;
  const sel = devices.find((d) => d.id === picked.device);
  const edit = !!r.can_edit;
  const port = portList.find((p) => p.id === picked.port);
  const portDevice = port && devices.find((d) => d.id === port.device_id);
  const turnAround = async (d: Device) => {
    const p = d.placement as RackSlot;
    try {
      await api.patch(`/api/devices/${d.id}`, { placement: { ...p, reversed: !p.reversed } });
      setError(null);
      rack.reload();
    } catch (e) {
      setError(message(e));
    }
  };

  const move = async (d: Device, u: number) => {
    const p = d.placement as RackSlot;
    try {
      await api.patch(`/api/devices/${d.id}`, { placement: { type: 'rack', rack_id: r.id, u, face: p.face, mount: p.mount } });
      setError(null);
      rack.reload();
    } catch (e) {
      setError(message(e));
    }
  };

  const zero = (side: 'zero_u_left' | 'zero_u_right') => devices.filter((d) => d.placement.type === 'rack' && d.placement.mount === side);

  return (
    <div>
      <Crumbs path={r.path} links={[undefined, undefined, link.room(project.id, r.room_id)]} trail={r.trail} last={r.name} />
      <PageHeader
        title={<NameWithCode name={r.name} code={r.code} />}
        subtitle={[`${r.u_height}U`, r.width.replace('in', ' inch'), RACK_TYPE_LABEL[r.rack_type] ?? r.rack_type, [r.manufacturer, r.model].filter(Boolean).join(' '), r.depth_mm ? `${r.depth_mm} mm deep` : null]
          .filter(Boolean)
          .join(' · ')}
        actions={
          <>
            <ReportButton type="rack" id={r.id} />
            <BomButton rackId={r.id} />
            {edit && (
              <>
                <Button variant="primary" icon={<Plus size={15} />} onClick={() => setModal({ type: 'add', u: null })}>Add device</Button>
                {waiting > 0 && (
                  <Button icon={<ArrowDownToLine size={15} />} onClick={() => setModal({ type: 'place', u: null })}>
                    Bring in a device ({waiting} not in a rack)
                  </Button>
                )}
                <Button icon={<Pencil size={15} />} onClick={() => setModal({ type: 'edit' })}>Edit</Button>
                <Button icon={<MoveRight size={15} />} onClick={() => setModal({ type: 'move-rack' })}>Move</Button>
                <Button variant="danger" icon={<Trash2 size={15} />} onClick={() => setModal({ type: 'delete' })}>Delete</Button>
              </>
            )}
          </>
        }
      />
      <ErrorBox error={error} />
      <Tabs
        tabs={[
          { id: 'elevation', label: 'Elevation' },
          { id: 'patching', label: 'Patching' },
          { id: 'power', label: 'Power' },
        ]}
        value={view}
        onChange={(v) => setParams(v === 'elevation' ? {} : { view: v }, { replace: true })}
      />
      {view === 'power' ? (
        <div className="tab-panel">
          <RackPowerPanel projectId={project.id} rackId={r.id} />
        </div>
      ) : view === 'patching' ? (
        <div className="tab-panel">
          <PortsPanel
            projectId={project.id}
            rackId={r.id}
            canEdit={edit}
            groupBy={(p) => {
              const d = devices.find((x) => x.id === p.device_id);
              return d ? `${d.code}${d.name ? ` · ${d.name}` : ''}${d.placement.type === 'rack' && d.placement.u != null ? ` · U${d.placement.u}` : ''}` : p.path.split('/').slice(-2, -1)[0];
            }}
          />
        </div>
      ) : (
      <div className="rack-layout">
        <div>
          <PortSymbols />
          <div className="rack-tools">
            <div className="segmented" role="group" aria-label="Side of the rack">
              {(['front', 'rear'] as Face[]).map((x) => (
                <button key={x} type="button" aria-pressed={face === x} onClick={() => setFace(x)}>{x === 'front' ? 'Front' : 'Back'}</button>
              ))}
            </div>
            {portList.length > 0 && (
              <>
                <span className="rack-tool">
                  <span className="small muted">Cables</span>
                  <div className="segmented" role="group" aria-label="Cables">
                    <button type="button" aria-pressed={cables === 'pointed'} onClick={() => setCables('pointed')}>When I point</button>
                    <button type="button" aria-pressed={cables === 'all'} onClick={() => setCables('all')}>All</button>
                  </div>
                </span>
                <span className="rack-tool">
                  <span className="small muted">Colour by</span>
                  <div className="segmented" role="group" aria-label="Colour ports by">
                    <button type="button" aria-pressed={colour === 'use'} onClick={() => setColour('use')}>Use</button>
                    <button type="button" aria-pressed={colour === 'vlan'} onClick={() => setColour('vlan')}>VLAN</button>
                  </div>
                </span>
              </>
            )}
            <input type="search" className="input" aria-label="Find in this rack" placeholder="Find in this rack" value={find} onChange={(e) => setFind(e.target.value)} />
          </div>
          {ports.error && <ErrorBox error={ports.error} onRetry={ports.reload} />}
          <div className="rack-frame-wrap">
            <ZeroU devices={zero(face === 'front' ? 'zero_u_left' : 'zero_u_right')} label="Left" onSelect={select} selected={picked.device} />
            <RackView
              rack={r}
              devices={devices}
              ports={portList}
              view={face}
              colour={colour}
              cables={cables}
              selected={picked}
              find={find}
              onPick={pick}
              onAdd={edit ? (u) => setModal({ type: waiting > 0 ? 'choose' : 'add', u }) : undefined}
              onMove={edit ? move : undefined}
              onShelfReorder={
                edit
                  ? (shelf, ordered) =>
                      saveShelfOrder(shelf.id, ordered)
                        .then(rack.reload)
                        .catch((e) => setError(message(e)))
                  : undefined
              }
            />
            <ZeroU devices={zero(face === 'front' ? 'zero_u_right' : 'zero_u_left')} label="Right" onSelect={select} selected={picked.device} />
          </div>
          {portList.length > 0 && <PortKey colour={colour} ports={portList} />}
        </div>
        <aside className={`stack rack-side${sel ? ' open' : ''}`} ref={aside} tabIndex={-1} aria-label="Details">
          {port && portDevice ? (
            <PortSide
              key={port.id}
              port={port}
              device={portDevice}
              projectId={project.id}
              siteId={r.trail?.site?.id ?? null}
              canEdit={edit}
              onChanged={ports.reload}
              onClose={close}
            />
          ) : sel ? (
            <Card title={<NameWithCode name={sel.name} code={sel.code} />} actions={<Button variant="ghost" onClick={close}>Close</Button>}>
              <div className="stack">
                <KeyValues
                  rows={[
                    ['Type', sel.device_type.label],
                    ['Model', [sel.manufacturer, sel.model].filter(Boolean).join(' ')],
                    [
                      'Position',
                      sel.placement.type === 'tray'
                        ? `On shelf ${devices.find((x) => x.id === (sel.placement as { tray_id: number }).tray_id)?.code ?? ''}, ${ordinal(sel.placement.position)} from the left`
                        : describe(sel.placement as RackSlot, sel.u_height, r),
                    ],
                    ['Status', <Badge tone={sel.status === 'active' ? 'ok' : sel.status === 'faulty' ? 'danger' : 'neutral'}>{sel.status}</Badge>],
                    ['Serial', sel.serial_number],
                    ['Hostname', sel.hostname],
                  ]}
                />
                <div className="row wrap">
                  <Link to={link.device(project.id, sel.id)}>Open device</Link>
                  {canWrite && sel.device_type.key !== 'tray' && <Link to={link.layout(project.id, sel.id)}>Edit port layout</Link>}
                  {edit && sel.placement.type === 'rack' && sel.placement.u != null && (
                    <Button variant="ghost" icon={<FlipHorizontal2 size={15} />} title="For a device mounted backwards. It keeps its place and its cables." onClick={() => turnAround(sel)}>Turn around</Button>
                  )}
                  {edit && <Button variant="ghost" onClick={() => setModal({ type: 'move' })}>Move…</Button>}
                </div>
                {sel.device_type.key === 'tray' && (
                  <ShelfPanel
                    shelf={sel}
                    items={devices.filter((x) => x.placement.type === 'tray' && x.placement.tray_id === sel.id)}
                    projectId={project.id}
                    canEdit={edit}
                    waiting={(unplaced.devices ?? []).length > 0}
                    onAdd={() => setModal({ type: 'shelf-add', shelf: sel })}
                    onPlace={() => setModal({ type: 'shelf-place', shelf: sel })}
                  />
                )}
                <DevicePorts device={sel} ports={portList.filter((p) => p.device_id === sel.id)} all={portById} names={names} onPick={(p) => pick({ device: sel.id, port: p.id }, false)} />
              </div>
            </Card>
          ) : (
            <Card title="Rack">
              <KeyValues
                rows={[
                  ['Type', RACK_TYPE_LABEL[r.rack_type] ?? r.rack_type],
                  ['Make', [r.manufacturer, r.model].filter(Boolean).join(' ')],
                  ['Devices', devices.length],
                  ['Used', `${usedU(devices)} of ${r.u_height}U (front)`],
                  ['Numbering', r.numbering === 'bottom_up' ? 'U1 at the bottom' : 'U1 at the top'],
                  ['Notes', r.notes && <span className="pre">{r.notes}</span>],
                ]}
              />
              {edit && <p className="small muted">Click a free U to add a device there{waiting > 0 ? ' or bring in one that isn\'t in a rack yet' : ''}; drag a device to move it.</p>}
            </Card>
          )}
        </aside>
      </div>
      )}
      {modal?.type === 'move-rack' && (
        <MoveRack
          projectId={project.id}
          rackId={r.id}
          roomId={r.room_id}
          onClose={() => setModal(null)}
          onMoved={(m) => {
            toast.ok(`Moved to ${m.to.split('/').slice(1, -1).join(' / ')}`);
            rack.reload();
          }}
        />
      )}
      {modal?.type === 'edit' && (
        <RackEdit rack={r} projectId={project.id} onClose={() => setModal(null)} onSaved={rack.reload} />
      )}
      {modal?.type === 'add' && (
        <DeviceForm
          projectId={project.id}
          placement={{ type: 'rack', rack_id: r.id, u: modal.u, face: face === 'rear' ? 'rear' : 'front', mount: 'full_width' }}
          onClose={() => setModal(null)}
          onSaved={(d) => {
            select(d.id);
            reload();
          }}
        />
      )}
      {modal?.type === 'choose' && (
        <Modal title={`U${uLabel(r, modal.u)}`} onClose={() => setModal(null)}>
          <div className="stack">
            <p className="small muted">What goes at U{uLabel(r, modal.u)}?</p>
            <Button variant="primary" icon={<Plus size={15} />} onClick={() => setModal({ type: 'add', u: modal.u })}>A new device</Button>
            <Button icon={<ArrowDownToLine size={15} />} onClick={() => setModal({ type: 'place', u: modal.u })}>
              A device that isn't in a rack yet ({waiting})
            </Button>
          </div>
        </Modal>
      )}
      {modal?.type === 'place' && (
        <PlaceInRack
          projectId={project.id}
          rackId={r.id}
          u={modal.u}
          face={face}
          topDown={r.numbering === 'top_down'}
          onClose={() => setModal(null)}
          onSaved={(d) => {
            select(d.id);
            setPlaced((n) => n + 1);
            reload();
          }}
        />
      )}
      {modal?.type === 'shelf-add' && (
        <DeviceForm
          projectId={project.id}
          placement={{ type: 'tray', tray_id: modal.shelf.id }}
          onClose={() => setModal(null)}
          onSaved={reload}
        />
      )}
      {modal?.type === 'shelf-place' && (
        <PlaceOnShelf
          projectId={project.id}
          shelfId={modal.shelf.id}
          onClose={() => setModal(null)}
          onSaved={() => {
            setPlaced((n) => n + 1);
            reload();
          }}
        />
      )}
      {modal?.type === 'move' && sel && <MoveDevice device={sel} projectId={project.id} onClose={() => setModal(null)} onSaved={reload} />}
      {modal?.type === 'delete' && (
        <DeleteModal
          kind="rack"
          code={r.code}
          url={`/api/racks/${r.id}`}
          devices={devices.length}
          onClose={() => setModal(null)}
          onDone={() => {
            toast.ok(`Deleted ${r.name || r.code}`);
            goBack(link.room(project.id, r.room_id));
          }}
        />
      )}
    </div>
  );
}

function RackEdit({ rack, projectId, onClose, onSaved }: { rack: Rack; projectId: number; onClose: () => void; onSaved: () => void }) {
  // The room list for moving a rack comes from its floor.
  const rooms = useLoad(
    () => api.get<Room>(`/api/rooms/${rack.room_id}`).then((room) => api.get<{ rooms: Room[] }>(`/api/floors/${room.floor_id}`)).then((f) => f.rooms),
    [rack.room_id],
  );
  if (!rooms.data) return null;
  return <RackForm rooms={rooms.data} projectId={projectId} existing={rack} onClose={onClose} onSaved={onSaved} />;
}

function ordinal(n: number | null | undefined): string {
  if (!n) return 'at the end';
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${s}`;
}

/** What's on a shelf, with buttons to add to it. */
export function ShelfPanel({
  shelf,
  items,
  projectId,
  canEdit,
  waiting,
  onAdd,
  onPlace,
}: {
  shelf: Device;
  items: Device[];
  projectId: number;
  canEdit: boolean;
  waiting: boolean;
  onAdd: () => void;
  onPlace: () => void;
}) {
  const sorted = [...items].sort((a, b) => ((a.placement as { position?: number | null }).position ?? 99) - ((b.placement as { position?: number | null }).position ?? 99));
  return (
    <div className="stack">
      <strong className="small">On {shelf.code} ({sorted.length})</strong>
      {sorted.length === 0 ? (
        <p className="small muted">Nothing yet. Mini PCs, small switches and other boxes that don't mount on rails sit on shelves.</p>
      ) : (
        <ol className="small">
          {sorted.map((d) => (
            <li key={d.id}>
              <Link to={link.device(projectId, d.id)}><NameWithCode name={d.name} code={d.code} /></Link>
            </li>
          ))}
        </ol>
      )}
      {canEdit && (
        <div className="row">
          <Button variant="ghost" icon={<Plus size={14} />} onClick={onAdd}>Add on shelf</Button>
          {waiting && <Button variant="ghost" icon={<ArrowDownToLine size={14} />} onClick={onPlace}>Bring one in</Button>}
        </div>
      )}
      {canEdit && sorted.length > 1 && <p className="small muted">Drag them in the drawing to change the order.</p>}
    </div>
  );
}

/** A position as people read it on the rack (U1 at the top for top-down racks). */
function uLabel(rack: Rack, u: number | null): string {
  if (u == null) return '';
  return String(rack.numbering === 'bottom_up' ? u : rack.u_height - Math.floor(u) + 1);
}

function describe(p: RackSlot, h: number | null, rack: Rack): string {
  if (p.mount === 'zero_u_left' || p.mount === 'zero_u_right') return `Zero-U, ${p.mount === 'zero_u_left' ? 'left' : 'right'} side`;
  if (p.u == null) return 'In the rack, no position';
  const label = (n: number) => (rack.numbering === 'bottom_up' ? n : rack.u_height - n + 1);
  const bottom = Math.floor(p.u);
  const top = Math.max(bottom, Math.ceil(p.u + (h ?? 1)) - 1);
  const [a, b] = [label(bottom), label(top)].sort((x, y) => x - y);
  const span = a === b ? `U${a}` : `U${a}–U${b}`;
  const mount = p.mount === 'half_left' ? ', left half' : p.mount === 'half_right' ? ', right half' : '';
  const face = p.face === 'both' ? 'full depth' : sideName(p.face);
  return `${span}${p.u % 1 ? ' (half-U offset)' : ''}, ${face}${mount}${p.reversed ? ', turned around' : ''}`;
}

function usedU(devices: Device[]): number {
  return devices
    .filter((d) => d.placement.type === 'rack' && d.placement.face !== 'rear' && !d.placement.mount.startsWith('zero'))
    .reduce((n, d) => n + (d.u_height ?? 0) * (d.placement.type === 'rack' && d.placement.mount.startsWith('half') ? 0.5 : 1), 0);
}

function ZeroU({ devices, label, selected, onSelect }: { devices: Device[]; label: string; selected: number | null; onSelect: (id: number) => void }) {
  if (devices.length === 0) return null;
  return (
    <div className="rack-zero" aria-label={`Zero-U ${label.toLowerCase()}`}>
      {devices.map((d) => (
        <button key={d.id} className={`rack-zero-item${selected === d.id ? ' selected' : ''}`} onClick={() => onSelect(d.id)} title={d.name ?? d.code}>
          {d.code}
        </button>
      ))}
    </div>
  );
}

/** The elevation: one grid row per half U, top row first. */
export function Elevation({
  rack,
  devices,
  face,
  selected,
  onSelect,
  onAdd,
  onMove,
  findDevice,
  onShelfReorder,
}: {
  rack: Rack;
  devices: Device[];
  face: Face;
  selected: number | null;
  onSelect: (id: number) => void;
  onAdd?: (u: number) => void;
  onMove?: (d: Device, u: number) => void;
  /** Finds a dragged device that may come from another rack. */
  findDevice?: (id: string) => Device | undefined;
  /** Saves a new left-to-right order of the devices on a shelf. */
  onShelfReorder?: (shelf: Device, ordered: Device[]) => void;
}) {
  const U = rack.u_height;
  const rows = U * 2;
  const [over, setOver] = useState<number | null>(null);
  const placed = devices.filter((d) => d.placement.type === 'rack' && d.placement.u != null && !d.placement.mount.startsWith('zero'));
  // What sits on each shelf, left to right.
  const onShelf = (shelf: Device) =>
    devices
      .filter((c) => c.placement.type === 'tray' && c.placement.tray_id === shelf.id)
      .sort((a, b) => ((a.placement as { position?: number | null }).position ?? 99) - ((b.placement as { position?: number | null }).position ?? 99) || a.code.localeCompare(b.code));
  const [dragItem, setDragItem] = useState<number | null>(null);
  const label = (n: number) => (rack.numbering === 'bottom_up' ? n : U - n + 1);
  const rowOf = (u: number, h: number) => rows - (u - 1) * 2 - h * 2 + 1;
  const drop = (u: number) => (e: DragEvent) => {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData('text/rackpath-device');
    const d = devices.find((x) => String(x.id) === id) ?? findDevice?.(id);
    if (d && onMove) onMove(d, u);
  };
  return (
    <div className="rack-elevation" style={{ gridTemplateRows: `repeat(${rows}, var(--rack-half))` }} data-face={face}>
      {Array.from({ length: U }, (_, i) => {
        const n = i + 1;
        const row = rowOf(n, 1);
        return (
          <div key={`u${n}`} style={{ display: 'contents' }}>
            <div className="rack-u-label" style={{ gridRow: `${row} / span 2` }}>{label(n)}</div>
            <div
              className={`rack-slot${over === n ? ' over' : ''}`}
              style={{ gridRow: `${row} / span 2` }}
              onClick={onAdd ? () => onAdd(n) : undefined}
              onDragOver={onMove ? (e) => { e.preventDefault(); setOver(n); } : undefined}
              onDragLeave={() => setOver((o) => (o === n ? null : o))}
              onDrop={onMove ? drop(n) : undefined}
              role={onAdd ? 'button' : undefined}
              aria-label={onAdd ? `Add a device at U${label(n)}` : undefined}
            />
            <div className="rack-u-label right" style={{ gridRow: `${row} / span 2` }}>{label(n)}</div>
          </div>
        );
      })}
      {placed.map((d) => {
        const p = d.placement as RackSlot;
        const h = d.u_height ?? 1;
        const mine = p.face === 'both' || p.face === face;
        const col = p.mount === 'half_left' ? '2 / span 1' : p.mount === 'half_right' ? '3 / span 1' : '2 / span 2';
        return (
          <div
            key={d.id}
            className={`rack-device${mine ? '' : ' other-face'}${selected === d.id ? ' selected' : ''} status-${d.status}`}
            style={{ gridRow: `${rowOf(p.u!, h)} / span ${Math.max(1, h * 2)}`, gridColumn: col }}
            draggable={mine && !!onMove}
            onDragStart={(e) => e.dataTransfer.setData('text/rackpath-device', String(d.id))}
            onClick={() => mine && onSelect(d.id)}
            title={`${d.code}${d.name ? ` – ${d.name}` : ''}`}
            data-device={d.code}
          >
            {mine && (() => {
              const kids = d.device_type.key === 'tray' ? onShelf(d) : [];
              if (kids.length === 0) {
                return (
                  <>
                    <strong className="rack-device-title">{d.name ?? d.code}</strong>
                    {h >= 1 && <span className="rack-device-name">{d.name ? d.code : (d.model ?? d.device_type.label)}</span>}
                  </>
                );
              }
              return (
                <div className="shelf-items" aria-label={`On shelf ${d.code}`}>
                  {kids.map((k) => (
                    <button
                      key={k.id}
                      type="button"
                      className={`shelf-item status-${k.status}${selected === k.id ? ' selected' : ''}`}
                      title={`${k.code}${k.name ? ` – ${k.name}` : ''} (on shelf ${d.code})`}
                      data-device={k.code}
                      draggable={!!onShelfReorder}
                      onDragStart={(e) => {
                        e.stopPropagation();
                        e.dataTransfer.setData('text/rackpath-shelf-item', String(k.id));
                        setDragItem(k.id);
                      }}
                      onDragEnd={() => setDragItem(null)}
                      onDragOver={(e) => {
                        if (onShelfReorder && dragItem != null && kids.some((x) => x.id === dragItem)) {
                          e.preventDefault();
                          e.stopPropagation();
                        }
                      }}
                      onDrop={(e) => {
                        const moved = kids.find((x) => String(x.id) === e.dataTransfer.getData('text/rackpath-shelf-item'));
                        if (!moved || !onShelfReorder || moved.id === k.id) return;
                        e.preventDefault();
                        e.stopPropagation();
                        const rest = kids.filter((x) => x.id !== moved.id);
                        rest.splice(rest.indexOf(k), 0, moved);
                        onShelfReorder(d, rest);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelect(k.id);
                      }}
                    >
                      <strong className="rack-device-title">{k.name ?? k.code}</strong>
                    </button>
                  ))}
                </div>
              );
            })()}
          </div>
        );
      })}
    </div>
  );
}
