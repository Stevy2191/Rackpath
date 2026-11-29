// Adding a device (by type or from a template), editing its details, and
// moving it somewhere else.
import { useEffect, useState } from 'react';
import { api, qs } from '../../api';
import type { Device, Mount, Placement } from '../../types';
import { FormModal, SelectField, Spinner, TextArea, TextField } from '../../ui';
import { num, useDeviceTypes, useForm, useTemplates } from '../places/common';
import { MoveDialog } from '../places/Move';
import { useSites } from '../places/Sites';

export const STATUSES = ['planned', 'active', 'spare', 'faulty', 'retired'] as const;
const statusOptions = STATUSES.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }));
const faceOptions = [
  { value: 'front', label: 'Front' },
  { value: 'rear', label: 'Rear' },
  { value: 'both', label: 'Full depth (front and rear)' },
];
const mountOptions: { value: Mount; label: string }[] = [
  { value: 'full_width', label: 'Full width' },
  { value: 'half_left', label: 'Left half' },
  { value: 'half_right', label: 'Right half' },
  { value: 'zero_u_left', label: 'Zero-U, left side' },
  { value: 'zero_u_right', label: 'Zero-U, right side' },
];

const fits = (where: Placement['type'], typePlacement: string) =>
  where === 'rack' ? typePlacement === 'rack' || typePlacement === 'either'
  : where === 'room' ? typePlacement === 'floor' || typePlacement === 'either'
  : where === 'tray' ? true // anything but another shelf (filtered by key below)
  : true;

export function DeviceForm({
  projectId,
  placement,
  initial,
  onClose,
  onSaved,
}: {
  projectId: number;
  placement: Placement;
  /** Starting values, e.g. from the IP address the device is made for. */
  initial?: { name?: string | null; hostname?: string | null; mac?: string | null };
  onClose: () => void;
  onSaved: (d: Device) => void;
}) {
  const types = useDeviceTypes(projectId);
  const templates = useTemplates(projectId);
  const sites = useSites(projectId);
  const [site, setSite] = useState(placement.type === 'unplaced' && placement.site_id ? String(placement.site_id) : '');
  const [codeTouched, setCodeTouched] = useState(false);
  const f = useForm({
    device_type_id: '',
    template_id: '',
    code: '',
    name: initial?.name ?? '',
    hostname: initial?.hostname ?? '',
    mac: initial?.mac ?? '',
    status: 'active',
    u: placement.type === 'rack' && placement.u != null ? String(placement.u) : '',
    u_height: '1',
    face: placement.type === 'rack' ? placement.face : 'front',
    mount: placement.type === 'rack' ? placement.mount : 'full_width',
    manufacturer: '',
    model: '',
    serial_number: '',
    notes: '',
  });
  const usableTypes = sortTypes((types.data ?? []).filter((t) => fits(placement.type, t.placement) && !(placement.type === 'tray' && t.key === 'tray')));
  const typeId = f.values.device_type_id;
  const typeKey = usableTypes.find((t) => String(t.id) === typeId)?.key;
  // Rack-mount kinds get a height wherever they're added (also unplaced).
  const rackish = ['rack', 'either'].includes(usableTypes.find((t) => String(t.id) === typeId)?.placement ?? '') && placement.type !== 'room' && placement.type !== 'tray';
  // Templates (model port layouts) for the chosen type.
  const usableTemplates = (templates.data ?? []).filter((t) => t.device_type === typeKey);
  const source: 'type' | 'template' = f.values.template_id && usableTemplates.some((t) => String(t.id) === f.values.template_id) ? 'template' : 'type';

  // Server (the most common addition) when it fits, once the list arrives.
  const setValues = f.setValues;
  useEffect(() => {
    const preferred = usableTypes.find((t) => t.key === DEFAULT_TYPE) ?? usableTypes[0];
    setValues((v) => ({ ...v, device_type_id: v.device_type_id || String(preferred?.id ?? '') }));
  }, [usableTypes.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Suggest the next free code for the chosen type and place.
  const where = placement.type === 'rack' ? { rack_id: placement.rack_id } : placement.type === 'room' ? { room_id: placement.room_id } : placement.type === 'tray' ? { tray_id: placement.tray_id } : {};
  const whereKey = JSON.stringify(where);
  useEffect(() => {
    if (!typeId || codeTouched) return;
    api
      .get<{ code: string }>(`/api/projects/${projectId}/next-code${qs({ device_type_id: typeId, ...JSON.parse(whereKey) })}`)
      .then((r) => setValues((v) => ({ ...v, code: r.code })))
      .catch(() => {});
  }, [typeId, codeTouched, projectId, whereKey, setValues]);

  if (!types.data || !templates.data) return null;
  const v = f.values;
  const zeroU = v.mount.startsWith('zero');
  const siteList = sites.data ?? [];
  const chosenSite = site || (siteList.length === 1 ? String(siteList[0].id) : '');
  return (
    <FormModal
      title="Add device"
      wide
      onClose={onClose}
      onSubmit={async () => {
        const place =
          placement.type === 'rack'
            ? { type: 'rack', rack_id: placement.rack_id, u: zeroU ? null : num(v.u), face: v.face, mount: v.mount }
            : placement.type === 'unplaced'
              ? { type: 'unplaced', site_id: chosenSite ? Number(chosenSite) : null }
              : placement;
        const body: Record<string, unknown> = {
          code: v.code || undefined,
          name: v.name,
          status: v.status,
          placement: place,
          serial_number: v.serial_number,
          notes: v.notes,
        };
        if (initial) {
          body.hostname = v.hostname;
          body.mac = v.mac || null;
        }
        if (source === 'template') {
          body.template_id = Number(v.template_id);
        } else {
          body.device_type_id = Number(v.device_type_id);
          body.manufacturer = v.manufacturer;
          body.model = v.model;
          if (rackish && !zeroU) body.u_height = num(v.u_height) ?? undefined;
        }
        onSaved(await api.post<Device>(`/api/projects/${projectId}/devices`, body));
      }}
    >
      <div className="grid-2">
        <TextField label="Name" placeholder="e.g. Core switch, pve1" {...f.bind('name')} />
        <SelectField
          label="Type"
          {...f.bind('device_type_id')}
          onChange={(e) => f.setValues((x) => ({ ...x, device_type_id: e.target.value, template_id: '' }))}
          options={usableTypes.map((t) => ({ value: String(t.id), label: t.label }))}
        />
      </div>
      {placement.type === 'unplaced' && siteList.length > 1 && (
        <SelectField
          label="Site"
          hint="Where it is. Put it in a rack later if you want; most devices never need one."
          value={chosenSite}
          onChange={(e) => setSite(e.target.value)}
          options={[{ value: '', label: 'Choose a site…' }, ...siteList.map((s) => ({ value: String(s.id), label: s.name }))]}
        />
      )}
      {usableTemplates.length > 0 && (
        <SelectField
          label="Template (optional)"
          hint="A model with its ports, height and power already set up"
          {...f.bind('template_id')}
          options={[
            { value: '', label: 'None: enter the model yourself' },
            ...usableTemplates.map((t) => ({ value: String(t.id), label: `${t.name}${t.u_height ? ` (${t.u_height}U)` : ''}${t.builtin ? ' · built-in' : ''}` })),
          ]}
        />
      )}
      {source === 'type' && (
        <div className="grid-3">
          <TextField label="Manufacturer" {...f.bind('manufacturer')} />
          <TextField label="Model" {...f.bind('model')} />
          {rackish && !zeroU && <TextField label="Height (U)" type="number" min={0.5} max={60} step={0.5} {...f.bind('u_height')} />}
        </div>
      )}
      <div className="grid-2">
        <TextField
          label="Code (for labels)"
          maxLength={16}
          value={v.code}
          onChange={(e) => {
            setCodeTouched(true);
            f.set('code', e.target.value);
          }}
          hint="A short label, filled in for you"
        />
        <SelectField label="Status" {...f.bind('status')} options={statusOptions} />
        <TextField label="Serial number" {...f.bind('serial_number')} />
        {initial && (
          <>
            <TextField label="Hostname" {...f.bind('hostname')} />
            <TextField label="MAC address" {...f.bind('mac')} />
          </>
        )}
      </div>
      {placement.type === 'rack' && (
        <div className="grid-3">
          <SelectField label="Mount" {...f.bind('mount')} options={mountOptions} />
          {!zeroU && <TextField label="Lowest U" type="number" min={1} step={0.5} hint="Blank to add it without a position" {...f.bind('u')} />}
          {!zeroU && <SelectField label="Face" {...f.bind('face')} options={faceOptions} />}
        </div>
      )}
      <TextArea label="Notes" {...f.bind('notes')} />
    </FormModal>
  );
}

export function DeviceEdit({ device, onClose, onSaved }: { device: Device; onClose: () => void; onSaved: () => void }) {
  const types = useDeviceTypes(device.project_id);
  const f = useForm({
    name: device.name ?? '',
    device_type_id: String(device.device_type.id),
    ip: device.ip ?? '',
    status: device.status,
    code: device.code,
    manufacturer: device.manufacturer ?? '',
    model: device.model ?? '',
    serial_number: device.serial_number ?? '',
    asset_tag: device.asset_tag ?? '',
    hostname: device.hostname ?? '',
    mac: device.mac ?? '',
    os: device.os ?? '',
    firmware: device.firmware ?? '',
    u_height: device.u_height != null ? String(device.u_height) : '',
    purchase_date: device.purchase_date ?? '',
    warranty_expiry: device.warranty_expiry ?? '',
    in_service_date: device.in_service_date ?? '',
    notes: device.notes ?? '',
  });
  const v = f.values;
  const hasDetails = [device.manufacturer, device.model, device.serial_number, device.asset_tag, device.hostname, device.mac, device.os, device.firmware, device.purchase_date, device.warranty_expiry, device.in_service_date, device.notes].some(Boolean);
  return (
    <FormModal
      title={`Edit ${device.name ?? device.code}`}
      wide
      onClose={onClose}
      onSubmit={async () => {
        const { ip, ...rest } = v;
        await api.patch(`/api/devices/${device.id}`, {
          ...rest,
          device_type_id: Number(v.device_type_id),
          u_height: num(v.u_height) ?? undefined,
          mac: v.mac || null,
          purchase_date: v.purchase_date || null,
          warranty_expiry: v.warranty_expiry || null,
          in_service_date: v.in_service_date || null,
        });
        // Its IP address: change the one it has, or add one.
        const newIp = ip.trim();
        if (newIp !== (device.ip ?? '')) {
          if (device.ip_id && newIp) await api.patch(`/api/addresses/${device.ip_id}`, { address: newIp });
          else if (device.ip_id) await api.patch(`/api/addresses/${device.ip_id}`, { device_id: null });
          else if (newIp) await api.post(`/api/projects/${device.project_id}/addresses`, { address: newIp, device_id: device.id });
        }
        onSaved();
      }}
    >
      <div className="grid-2">
        <TextField label="Name" {...f.bind('name')} />
        <SelectField
          label="Type"
          {...f.bind('device_type_id')}
          options={(types.data ? sortTypes(types.data) : [device.device_type]).map((t) => ({ value: String(t.id), label: t.label }))}
        />
        <TextField label="IP address" className="input mono" placeholder="e.g. 10.1.10.25" hint={device.ip ? 'Changing it moves its address; empty unlinks it' : 'Optional'} {...f.bind('ip')} />
        <SelectField label="Status" {...f.bind('status')} options={statusOptions} />
      </div>
      <details className="more" open={hasDetails}>
        <summary>More details (optional): make and model, serial, MAC, hostname, dates, notes</summary>
        <div className="grid-3">
          <TextField label="Manufacturer" {...f.bind('manufacturer')} />
          <TextField label="Model" {...f.bind('model')} />
          <TextField label="Height (U)" type="number" min={0.5} step={0.5} {...f.bind('u_height')} />
          <TextField label="Serial number" {...f.bind('serial_number')} />
          <TextField label="Asset tag" {...f.bind('asset_tag')} />
          <TextField label="Code (for labels)" required maxLength={16} {...f.bind('code')} />
          <TextField label="Hostname" {...f.bind('hostname')} />
          <TextField label="MAC address" {...f.bind('mac')} />
          <TextField label="Operating system" {...f.bind('os')} />
          <TextField label="Firmware" {...f.bind('firmware')} />
          <TextField label="Purchased" type="date" {...f.bind('purchase_date')} />
          <TextField label="Warranty until" type="date" {...f.bind('warranty_expiry')} />
          <TextField label="In service since" type="date" {...f.bind('in_service_date')} />
        </div>
        <TextArea label="Notes" {...f.bind('notes')} />
      </details>
    </FormModal>
  );
}

export interface PlaceOption {
  kind: 'location' | 'floor' | 'room' | 'rack';
  id: number;
  path: string;
}

/** Moves a device to a rack position, a room, or the Unplaced list, with a
 * preview of what the move does (cables cut, a code clash). */
export function MoveDevice({ device, projectId, onClose, onSaved }: { device: Device; projectId: number; onClose: () => void; onSaved: () => void }) {
  const p = device.placement;
  const [kind, setKind] = useState<'rack' | 'room' | 'unplaced'>(p.type === 'room' ? 'room' : p.type === 'unplaced' ? 'unplaced' : 'rack');
  const sites = useSites(projectId);
  const [site, setSite] = useState(String(device.site?.id ?? ''));
  const [target, setTarget] = useState(p.type === 'rack' ? String(p.rack_id) : p.type === 'room' ? String(p.room_id) : '');
  const f = useForm({
    u: p.type === 'rack' && p.u != null ? String(p.u) : '',
    face: p.type === 'rack' ? p.face : 'front',
    mount: p.type === 'rack' ? p.mount : 'full_width',
  });
  const [places, setPlaces] = useState<PlaceOption[] | null>(null);
  useEffect(() => {
    api.get<PlaceOption[]>(`/api/projects/${projectId}/places`).then(setPlaces, () => setPlaces([]));
  }, [projectId]);
  const options = (places ?? []).filter((x) => x.kind === kind);
  const zeroU = f.values.mount.startsWith('zero');
  const id = Number(target || options[0]?.id) || null;
  const placement =
    kind === 'unplaced'
      ? { type: 'unplaced', site_id: site ? Number(site) : (sites.data?.[0]?.id ?? null) }
      : !id
        ? null
        : kind === 'room'
          ? { type: 'room', room_id: id, x: null, y: null, rotation: null }
          : { type: 'rack', rack_id: id, u: zeroU ? null : num(f.values.u), face: f.values.face, mount: f.values.mount };
  return (
    <MoveDialog
      title={`Move ${device.name ?? device.code}`}
      resource={{ type: 'device', id: device.id }}
      target={placement ? { placement } : null}
      onClose={onClose}
      onMoved={() => onSaved()}
    >
      <SelectField
        label="Move to"
        value={kind}
        onChange={(e) => {
          setKind(e.target.value as typeof kind);
          setTarget('');
        }}
        options={[
          { value: 'rack', label: 'A rack' },
          { value: 'room', label: 'A building or room, not in a rack' },
          { value: 'unplaced', label: 'Just a site (no building)' },
        ]}
      />
      {kind === 'unplaced' && (
        <SelectField
          label="Site"
          value={site || String(sites.data?.[0]?.id ?? '')}
          onChange={(e) => setSite(e.target.value)}
          options={(sites.data ?? []).map((s) => ({ value: String(s.id), label: s.name }))}
        />
      )}
      {kind !== 'unplaced' &&
        (places ? (
          <SelectField label={kind === 'rack' ? 'Rack' : 'Room'} value={target} onChange={(e) => setTarget(e.target.value)} options={options.map((o) => ({ value: String(o.id), label: o.path.split('/').slice(1).join(' / ') }))} />
        ) : (
          <Spinner />
        ))}
      {kind === 'rack' && (
        <div className="grid-3">
          <SelectField label="Mount" {...f.bind('mount')} options={mountOptions} />
          {!zeroU && <TextField label="Lowest U" type="number" min={1} step={0.5} {...f.bind('u')} />}
          {!zeroU && <SelectField label="Face" {...f.bind('face')} options={faceOptions} />}
        </div>
      )}
    </MoveDialog>
  );
}

/** Pre-selected in the Type list when it fits where the device goes. */
const DEFAULT_TYPE = 'server';

/** Types in alphabetical order. */
function sortTypes<T extends { key: string; label: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => a.label.localeCompare(b.label));
}
