// The panel beside the rack: what's on a port, or a device's ports.
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Cable, Plug, Unplug } from 'lucide-react';
import { api, qs } from '../../../api';
import { link } from '../../../links';
import type { CableOnPort, Device, ListedPort } from '../../../types.ts';
import { Button, Card, ErrorBox, SelectField, fmtTime, message, useLoad } from '../../../ui';
import { ConnectForm, freeSides } from '../../cabling/Connect';
import { TraceView } from '../../cabling/Trace';
import { KeyValues } from '../common';
import { USE_TEXT, portName, portUse, summary } from './cables.ts';
import { notDrawn } from './geometry.ts';

function speed(mbps: number | null): string | null {
  if (!mbps) return null;
  return mbps >= 1000 ? `${mbps / 1000} Gb/s` : `${mbps} Mb/s`;
}

/** What's on a port: its cables, and the end device plugged into it. */
export function PortSide({ port, device, projectId, siteId, canEdit, onChanged, onClose }: {
  port: ListedPort;
  device: Device;
  projectId: number;
  siteId: number | null;
  canEdit: boolean;
  onChanged: () => void;
  onClose: () => void;
}) {
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<'front' | 'rear' | null>(null);
  const [unplugging, setUnplugging] = useState<CableOnPort | null>(null);
  const [version, setVersion] = useState(0);
  const power = port.medium === 'power';
  const endDevices = port.role === 'active' && !power;
  const candidates = useLoad(
    () =>
      canEdit && endDevices
        ? api
            .get<{ devices: Device[] }>(`/api/projects/${projectId}/devices${qs({ ...(siteId ? { site_id: siteId } : {}), limit: 1000 })}`)
            .then((r) => r.devices.filter((d) => d.id !== device.id).sort((a, b) => (a.name ?? a.code).localeCompare(b.name ?? b.code)))
        : Promise.resolve([] as Device[]),
    [projectId, siteId, device.id, canEdit, endDevices],
  );
  const seen = useLoad(
    () =>
      endDevices
        ? api.get<{ seen: { device_id: number; name: string; address: string; seen_as: string; last_seen_at: string | null }[] }>(`/api/ports/${port.id}/seen`).then((r) => r.seen)
        : Promise.resolve([]),
    [port.id, endDevices],
  );
  const save = async (what: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await what();
      setError(null);
      setChoice('');
      setUnplugging(null);
      setVersion((v) => v + 1);
      onChanged();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const attach = (id: number | null) => save(() => api.put(`/api/ports/${port.id}/attached`, { device_id: id }));
  const panel = port.role === 'passive';
  const behind = (c: CableOnPort) => panel && c === port.rear;
  const cables = [port.front, port.rear].filter((c): c is CableOnPort => !!c);
  const sides = freeSides(port);
  return (
    <Card title={`Port ${portName(port)}`} actions={<Button variant="ghost" onClick={onClose}>Close</Button>}>
      <div className="stack">
        <p className="small muted">
          On <Link to={link.device(projectId, device.id)}>{device.name ?? device.code}</Link>, {USE_TEXT[portUse(port)]}
        </p>
        <ErrorBox error={error} />
        {cables.length > 0 && <TraceView portId={port.id} projectId={projectId} version={version} />}
        {canEdit && unplugging && (
          <div className="stack confirm" role="group" aria-label="Unplug this cable?">
            <p className="small">
              {behind(unplugging) ? 'Remove the cable behind this port' : 'Unplug the cable'} to {unplugging.far.device_name ?? 'the other end'} ({unplugging.far.path.split('/').pop()})? It’s deleted from both ends.
            </p>
            <div className="row">
              <Button variant="danger" busy={busy} onClick={() => save(() => api.del(`/api/connections/${unplugging.connection_id}`))}>
                {behind(unplugging) ? 'Yes, remove it' : 'Yes, unplug it'}
              </Button>
              <Button onClick={() => setUnplugging(null)}>Keep it</Button>
            </div>
          </div>
        )}
        {canEdit && !unplugging && (
          <div className="row wrap">
            {sides.map((side) => (
              <Button key={side} icon={<Cable size={15} />} onClick={() => setConnecting(side)}>
                {side === 'rear' ? 'Connect the cable behind it' : power ? 'Connect a power cord' : 'Connect a cable'}
              </Button>
            ))}
            {cables.map((c) => (
              <Button key={c.connection_id} icon={<Unplug size={15} />} onClick={() => setUnplugging(c)}>
                {behind(c) ? 'Remove the cable behind it' : 'Unplug'}
              </Button>
            ))}
          </div>
        )}
        <KeyValues
          rows={[
            ['End device', port.attached_device_id ? <Link to={link.device(projectId, port.attached_device_id)}>{port.attached_device_name}</Link> : null],
            ['VLANs', port.vlans.length ? port.vlans.map((x) => `${x.vid}${x.name ? ` ${x.name}` : ''}${x.mode === 'tagged' ? ' (tagged)' : ''}`).join(', ') : null],
            ['Connector', [port.connector, port.transceiver].filter(Boolean).join(' · ') || null],
            ['Speed', speed(port.effective_speed ?? port.speed)],
            ['PoE', port.poe],
            ['Description', port.description],
          ]}
        />
        {endDevices && canEdit && port.attached_device_id && (
          <div>
            <Button icon={<Unplug size={15} />} disabled={busy} onClick={() => attach(null)}>Disconnect {port.attached_device_name}</Button>
          </div>
        )}
        {endDevices && (seen.data ?? []).length > 0 && (
          <div className="stack">
            <strong className="small">Seen on this port</strong>
            {seen.data!.map((s) => (
              <div key={`${s.device_id}-${s.address}`} className="row">
                <span>
                  {s.name} <span className="mono muted small">{s.address}</span>
                  {s.last_seen_at && <span className="muted small"> · {fmtTime(s.last_seen_at)}</span>}
                </span>
                <span className="grow" />
                {canEdit && s.device_id !== port.attached_device_id && <Button variant="ghost" disabled={busy} onClick={() => attach(s.device_id)}>Connect</Button>}
              </div>
            ))}
          </div>
        )}
        {endDevices && canEdit && (
          <div className="stack">
            <SelectField
              label={port.attached_device_id ? 'Plug in a different device' : 'Plug in a device'}
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
              options={[
                { value: '', label: candidates.data ? 'Choose a device at this site…' : 'Loading…' },
                ...(candidates.data ?? []).map((d) => ({
                  value: String(d.id),
                  label: `${d.name ?? d.code}${d.ip ? ` · ${d.ip}` : ''}${d.attached_to ? ` (on ${d.attached_to.device_name} ${d.attached_to.port})` : ''}`,
                })),
              ]}
            />
            <div>
              <Button variant="primary" icon={<Plug size={15} />} disabled={!choice || busy} onClick={() => attach(Number(choice))}>Connect</Button>
            </div>
          </div>
        )}
        <div className="row">
          <Link to={link.port(projectId, port.id)}>Open port</Link>
        </div>
      </div>
      {connecting && (
        <ConnectForm
          projectId={projectId}
          from={port}
          side={connecting}
          onClose={() => setConnecting(null)}
          onSaved={() => {
            setConnecting(null);
            setVersion((v) => v + 1);
            onChanged();
          }}
        />
      )}
    </Card>
  );
}

/** A device's ports and where each one leads. */
export function DevicePorts({ device, ports, all, names, onPick }: { device: Device; ports: ListedPort[]; all: Map<number, ListedPort>; names: Map<number, string>; onPick: (p: ListedPort) => void }): ReactNode {
  const [free, setFree] = useState(false);
  useEffect(() => setFree(false), [device.id]);
  if (ports.length === 0) return null;
  const used = ports.filter((p) => portUse(p) === 'used');
  const missing = device.placement.type === 'rack' && device.placement.u != null ? notDrawn(ports) : [];
  const own = `${names.get(device.id) ?? ''} port `;
  const shown = free ? ports : used;
  return (
    <div className="stack">
      <strong className="small">Ports ({used.length} of {ports.length} in use)</strong>
      {shown.length > 0 && (
        <ul className="port-list">
          {shown.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => onPick(p)}>
                <span className="mono">{portName(p)}</span>
                <span className="muted">{portUse(p) === 'used' ? summary(p, all, names).split(`${own}${portName(p)}`).join('this port') : USE_TEXT[portUse(p)]}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {used.length < ports.length && (
        <div>
          <button type="button" className="link-btn" onClick={() => setFree(!free)}>{free ? 'Only ports in use' : 'Show the free ones too'}</button>
        </div>
      )}
      {missing.length > 0 && <p className="small muted">Not drawn, for lack of room: {missing.map(portName).join(', ')}</p>}
    </div>
  );
}
