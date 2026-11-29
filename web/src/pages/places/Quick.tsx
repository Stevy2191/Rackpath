// Shortcuts that keep set-up simple: add a rack from anywhere (one "Where"
// picker instead of walking location → floor → room), and put devices
// waiting in Unplaced (often from an integration) into a rack or room.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { api, qs } from '../../api';
import { link } from '../../links';
import type { Device, Rack } from '../../types';
import { Button, FormModal, SelectField, Spinner, TextField, message, useLoad, useToast } from '../../ui';
import type { PlaceOption } from '../devices/DeviceForm';
import { prettyPath, useDeviceTypes } from './common';
import { LocationForm } from './Locations';
import { RackForm } from './Rack';

/** A room as a "Where" choice: "HOME / 0 / DEFAULT" shown as "HOME". */
export interface RoomChoice {
  id: number;
  label: string;
  locationId: number | null;
}

/** Turns places into room choices, leaving out the parts that add nothing:
 * the default room, and floor 0 when a location has only that floor. */
export function roomChoices(places: PlaceOption[]): RoomChoice[] {
  const strip = (p: string) => p.split('/').slice(1);
  const locations = places.filter((p) => p.kind === 'location');
  const floorsOf = (loc: string) => places.filter((p) => p.kind === 'floor' && strip(p.path)[0] === loc).length;
  return places
    .filter((p) => p.kind === 'room')
    .map((p) => {
      const [loc, floor, room] = strip(p.path);
      const parts = [loc];
      if (floorsOf(loc) > 1) parts.push(`floor ${floor}`);
      if (room !== 'DEFAULT') parts.push(room);
      return { id: p.id, label: parts.join(' / '), locationId: locations.find((l) => strip(l.path)[0] === loc)?.id ?? null };
    });
}

/** "Add rack" that works from any page. With no location yet, it offers to
 * add one first. Opens the new rack when it's saved. */
export function AddRackButton({
  projectId,
  locationId,
  variant = 'secondary',
  label = 'Add rack',
  onSaved,
}: {
  projectId: number;
  /** Only offer this location's rooms. */
  locationId?: number;
  variant?: 'secondary' | 'primary' | 'ghost';
  label?: string;
  /** Instead of opening the new rack. */
  onSaved?: (r: Rack) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} icon={<Plus size={15} />} onClick={() => setOpen(true)}>{label}</Button>
      {open && <AddRackFlow projectId={projectId} locationId={locationId} onClose={() => setOpen(false)} onSaved={onSaved} />}
    </>
  );
}

function AddRackFlow({ projectId, locationId, onClose, onSaved }: { projectId: number; locationId?: number; onClose: () => void; onSaved?: (r: Rack) => void }) {
  const nav = useNavigate();
  const toast = useToast();
  const [version, setVersion] = useState(0);
  const [newLocation, setNewLocation] = useState<number | null>(null);
  const places = useLoad(() => api.get<PlaceOption[]>(`/api/projects/${projectId}/places`), [projectId, version]);
  if (!places.data) return places.error ? null : <Spinner />;
  const only = newLocation ?? locationId;
  const rooms = roomChoices(places.data).filter((r) => only == null || r.locationId === only);
  if (rooms.length === 0) {
    return (
      <LocationForm
        projectId={projectId}
        intro="A rack stands in a building. Add the building first; floors and rooms can come later if you ever need them."
        onClose={onClose}
        onSaved={(l) => {
          setNewLocation(l.id);
          setVersion((v) => v + 1);
          return false;
        }}
      />
    );
  }
  return (
    <RackForm
      projectId={projectId}
      rooms={[]}
      choices={rooms}
      onClose={onClose}
      onSaved={(r) => {
        toast.ok(`Added rack ${r.code}`);
        if (onSaved) onSaved(r);
        else nav(link.rack(projectId, r.id));
      }}
    />
  );
}

// ---------------------------------------------------------------- placing

/** Devices that aren't in a building yet (just at a site) and can go in a rack, or in a room. */
export function useUnplaced(projectId: number, where: 'rack' | 'room' | 'shelf', version = 0) {
  const types = useDeviceTypes(projectId);
  const list = useLoad(
    () => api.get<{ devices: Device[] }>(`/api/projects/${projectId}/devices${qs({ unplaced: true, limit: 200 })}`).then((r) => r.devices),
    [projectId, version],
  );
  const fits = (d: Device) => {
    const p = types.data?.find((t) => t.id === d.device_type.id)?.placement;
    if (where === 'shelf') return d.device_type.key !== 'tray';
    return where === 'rack' ? p === 'rack' || p === 'either' || p === 'tray' : p === 'floor' || p === 'either';
  };
  return { devices: list.data && types.data ? list.data.filter(fits) : null, error: list.error ?? types.error, reload: list.reload };
}

const label = (d: Device) => `${d.name ?? d.code}${d.model ? ` (${d.model})` : ''}${d.site ? ` · ${d.site.name}` : ''}`;

/** Puts an Unplaced device into a rack at a U position. */
export function PlaceInRack({
  projectId,
  rackId,
  u,
  face,
  topDown,
  onClose,
  onSaved,
}: {
  projectId: number;
  rackId: number;
  u: number | null;
  /** The rack numbers U1 at the top; positions are still counted from the bottom. */
  topDown?: boolean;
  face: 'front' | 'rear';
  onClose: () => void;
  onSaved: (d: Device) => void;
}) {
  const toast = useToast();
  const unplaced = useUnplaced(projectId, 'rack');
  const [deviceId, setDeviceId] = useState('');
  const [pos, setPos] = useState(u != null ? String(u) : '');
  const [side, setSide] = useState<'front' | 'rear' | 'both'>(face);
  useEffect(() => {
    if (!deviceId && unplaced.devices?.length) setDeviceId(String(unplaced.devices[0].id));
  }, [deviceId, unplaced.devices]);
  return (
    <FormModal
      title="Place a device in this rack"
      submitLabel="Place it"
      onClose={onClose}
      onSubmit={async () => {
        if (!deviceId) throw new Error('Choose a device');
        const d = await api.patch<Device>(`/api/devices/${deviceId}`, {
          placement: { type: 'rack', rack_id: rackId, u: pos ? Number(pos) : null, face: side, mount: 'full_width' },
        });
        toast.ok(`Placed ${d.code}`);
        onSaved(d);
      }}
    >
      {unplaced.error && <p className="small">{message(unplaced.error)}</p>}
      {!unplaced.devices ? (
        <Spinner />
      ) : unplaced.devices.length === 0 ? (
        <p className="small muted">Every device is already in a rack or a building. Use <strong>Add device</strong> to create one here.</p>
      ) : (
        <>
          <SelectField
            label="Device"
            hint="Devices at a site that aren't in a rack yet, e.g. ones an integration brought in"
            value={deviceId}
            onChange={(e) => setDeviceId(e.target.value)}
            options={unplaced.devices.map((d) => ({ value: String(d.id), label: label(d) }))}
          />
          <div className="grid-2">
            <TextField label="Position (U)" type="number" min={1} step={0.5} value={pos} onChange={(e) => setPos(e.target.value)} hint={`Its lowest U${topDown ? ", counted from the bottom" : ""}. Empty: in the rack, no position yet`} />
            <SelectField
              label="Face"
              value={side}
              onChange={(e) => setSide(e.target.value as typeof side)}
              options={[
                { value: 'front', label: 'Front' },
                { value: 'rear', label: 'Rear' },
                { value: 'both', label: 'Full depth (front and rear)' },
              ]}
            />
          </div>
        </>
      )}
    </FormModal>
  );
}

/** Puts an Unplaced device in a room (floor-standing: APs, printers…). */
export function PlaceInRoom({ projectId, roomId, onClose, onSaved }: { projectId: number; roomId: number; onClose: () => void; onSaved: (d: Device) => void }) {
  const toast = useToast();
  const unplaced = useUnplaced(projectId, 'room');
  const [deviceId, setDeviceId] = useState('');
  useEffect(() => {
    if (!deviceId && unplaced.devices?.length) setDeviceId(String(unplaced.devices[0].id));
  }, [deviceId, unplaced.devices]);
  return (
    <FormModal
      title="Place a device here"
      submitLabel="Place it"
      onClose={onClose}
      onSubmit={async () => {
        if (!deviceId) throw new Error('Choose a device');
        const d = await api.patch<Device>(`/api/devices/${deviceId}`, { placement: { type: 'room', room_id: roomId, x: null, y: null, rotation: null } });
        toast.ok(`Placed ${d.code}`);
        onSaved(d);
      }}
    >
      {!unplaced.devices ? (
        <Spinner />
      ) : unplaced.devices.length === 0 ? (
        <p className="small muted">Every floor-standing device (access points, printers, desktops…) is already in a building.</p>
      ) : (
        <SelectField
          label="Device"
          hint="Devices at a site that aren't in a building yet and stand on the floor or mount on a wall or ceiling"
          value={deviceId}
          onChange={(e) => setDeviceId(e.target.value)}
          options={unplaced.devices.map((d) => ({ value: String(d.id), label: label(d) }))}
        />
      )}
    </FormModal>
  );
}

/** Puts an Unplaced device on a shelf, at the right end. */
export function PlaceOnShelf({ projectId, shelfId, onClose, onSaved }: { projectId: number; shelfId: number; onClose: () => void; onSaved: (d: Device) => void }) {
  const toast = useToast();
  const unplaced = useUnplaced(projectId, 'shelf');
  const [deviceId, setDeviceId] = useState('');
  useEffect(() => {
    if (!deviceId && unplaced.devices?.length) setDeviceId(String(unplaced.devices[0].id));
  }, [deviceId, unplaced.devices]);
  return (
    <FormModal
      title="Place a device on this shelf"
      submitLabel="Place it"
      onClose={onClose}
      onSubmit={async () => {
        if (!deviceId) throw new Error('Choose a device');
        const d = await api.patch<Device>(`/api/devices/${deviceId}`, { placement: { type: 'tray', tray_id: shelfId } });
        toast.ok(`Placed ${d.code} on the shelf`);
        onSaved(d);
      }}
    >
      {!unplaced.devices ? (
        <Spinner />
      ) : unplaced.devices.length === 0 ? (
        <p className="small muted">No devices are waiting in Unplaced.</p>
      ) : (
        <SelectField
          label="Device"
          hint="It goes at the right end of the shelf; drag it in the rack drawing to reorder"
          value={deviceId}
          onChange={(e) => setDeviceId(e.target.value)}
          options={unplaced.devices.map((d) => ({ value: String(d.id), label: label(d) }))}
        />
      )}
    </FormModal>
  );
}

/** Saves a new left-to-right order for the devices on a shelf. */
export async function saveShelfOrder(shelfId: number, ordered: Device[]): Promise<void> {
  for (const [i, d] of ordered.entries()) {
    const p = d.placement;
    if (p.type !== 'tray' || p.position !== i + 1) {
      await api.patch(`/api/devices/${d.id}`, { placement: { type: 'tray', tray_id: shelfId, position: i + 1 } });
    }
  }
}

/** Puts one device somewhere: in a rack at a U, or in a room. Offers only
 * the kinds of place its type can go. */
export function PlaceDevice({ projectId, device, onClose, onSaved }: { projectId: number; device: Device; onClose: () => void; onSaved: (d: Device) => void }) {
  const toast = useToast();
  const types = useDeviceTypes(projectId);
  const places = useLoad(() => api.get<PlaceOption[]>(`/api/projects/${projectId}/places`), [projectId]);
  const kind = types.data?.find((t) => t.id === device.device_type.id)?.placement;
  const canRack = kind === 'rack' || kind === 'either' || kind === 'tray';
  const canRoom = kind === 'floor' || kind === 'either';
  const [where, setWhere] = useState<'rack' | 'room'>('rack');
  const [rackId, setRackId] = useState('');
  const [roomId, setRoomId] = useState('');
  const [u, setU] = useState('');
  const [face, setFace] = useState<'front' | 'rear' | 'both'>('front');
  const racks = (places.data ?? []).filter((p) => p.kind === 'rack').map((p) => ({ id: p.id, label: prettyPath(p.path) }));
  const rooms = roomChoices(places.data ?? []);
  const mode = canRack && (!canRoom || where === 'rack') ? 'rack' : 'room';
  useEffect(() => {
    if (!rackId && racks.length) setRackId(String(racks[0].id));
    if (!roomId && rooms.length) setRoomId(String(rooms[0].id));
  }, [racks.length, rooms.length]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!places.data || !types.data) return null;
  return (
    <FormModal
      title={`Put ${device.name ?? device.code} in a rack`}
      submitLabel="Place it"
      onClose={onClose}
      onSubmit={async () => {
        const placement =
          mode === 'rack'
            ? { type: 'rack', rack_id: Number(rackId), u: u ? Number(u) : null, face, mount: 'full_width' }
            : { type: 'room', room_id: Number(roomId), x: null, y: null, rotation: null };
        if (mode === 'rack' && !rackId) throw new Error('Add a rack first');
        if (mode === 'room' && !roomId) throw new Error('Add a location first');
        const d = await api.patch<Device>(`/api/devices/${device.id}`, { placement });
        toast.ok(`Placed ${d.code}`);
        onSaved(d);
      }}
    >
      {canRack && canRoom && (
        <SelectField
          label="Where does it go?"
          value={where}
          onChange={(e) => setWhere(e.target.value as 'rack' | 'room')}
          options={[
            { value: 'rack', label: 'In a rack' },
            { value: 'room', label: 'In a room (not in a rack)' },
          ]}
        />
      )}
      {mode === 'rack' ? (
        racks.length === 0 ? (
          <p className="small muted">There are no racks yet. Add one from the Overview or a location, then come back.</p>
        ) : (
          <>
            <SelectField label="Rack" value={rackId} onChange={(e) => setRackId(e.target.value)} options={racks.map((r) => ({ value: String(r.id), label: r.label }))} />
            <div className="grid-2">
              <TextField label="Position (U)" type="number" min={1} step={0.5} value={u} onChange={(e) => setU(e.target.value)} hint="Its lowest U. Empty: in the rack, position not known yet" />
              <SelectField
                label="Face"
                value={face}
                onChange={(e) => setFace(e.target.value as typeof face)}
                options={[
                  { value: 'front', label: 'Front' },
                  { value: 'rear', label: 'Rear' },
                  { value: 'both', label: 'Full depth (front and rear)' },
                ]}
              />
            </div>
            <p className="small muted">To put it on a shelf, open the rack and click the shelf.</p>
          </>
        )
      ) : rooms.length === 0 ? (
        <p className="small muted">There are no locations yet. Add one first.</p>
      ) : (
        <SelectField label="Where" value={roomId} onChange={(e) => setRoomId(e.target.value)} options={rooms.map((r) => ({ value: String(r.id), label: r.label }))} />
      )}
    </FormModal>
  );
}
