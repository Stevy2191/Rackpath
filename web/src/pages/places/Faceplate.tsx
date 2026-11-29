// Ports drawn on a device in the rack, like its front panel, and the panel
// that opens when you click one: what's cabled to it and which end device
// (a PC, a phone, an access point) is plugged in.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plug, Unplug } from 'lucide-react';
import { api, qs } from '../../api';
import { link } from '../../links';
import type { Device, ListedPort } from '../../types';
import { Button, Card, ErrorBox, SelectField, fmtTime, message, useLoad } from '../../ui';
import { KeyValues } from './common';

export type PortColour = 'state' | 'vlan';

/** SFP cages and fibre ports are drawn wider than copper jacks. */
function isCage(p: ListedPort): boolean {
  return p.medium === 'fiber' || /sfp|qsfp|xfp|gbic/i.test(`${p.connector ?? ''} ${p.transceiver ?? ''}`);
}

export function portState(p: ListedPort): 'cabled' | 'device' | 'empty' {
  if (p.front || p.rear) return 'cabled';
  if (p.attached_device_id) return 'device';
  return 'empty';
}

function untagged(p: ListedPort) {
  return p.vlans.find((v) => v.mode === 'untagged') ?? null;
}

/** A steady colour per VLAN number. */
export function vlanColour(vid: number): string {
  return `hsl(${(vid * 47) % 360} 65% 50%)`;
}

export function portName(p: ListedPort): string {
  return p.interface_name ?? p.code;
}

function portTitle(p: ListedPort): string {
  const bits = [`Port ${portName(p)}`];
  if (p.front?.far.device_name || p.rear?.far.device_name) bits.push(`cabled to ${p.front?.far.device_name ?? p.rear?.far.device_name}`);
  else if (p.front || p.rear) bits.push('cabled');
  if (p.attached_device_name) bits.push(`end device ${p.attached_device_name}`);
  const v = untagged(p);
  if (v) bits.push(`VLAN ${v.vid}${v.name ? ` (${v.name})` : ''}`);
  if (bits.length === 1) bits.push('free');
  return bits.join(', ');
}

/** The ports of one device on one face: one row, or two (odd ports on top) when there are more than eight. */
export function Faceplate({
  ports,
  selected,
  colour,
  onPick,
}: {
  ports: ListedPort[];
  selected: number | null;
  colour: PortColour;
  onPick: (p: ListedPort) => void;
}) {
  if (ports.length === 0) return null;
  const sorted = [...ports].sort((a, b) => a.sort_order - b.sort_order || a.code.localeCompare(b.code, undefined, { numeric: true }));
  const rows = sorted.length > 8 ? [sorted.filter((_, i) => i % 2 === 0), sorted.filter((_, i) => i % 2 === 1)] : [sorted];
  return (
    <div className={`faceplate${rows.length === 1 ? ' one-row' : ''}`} role="group" aria-label="Ports">
      {rows.map((row, r) => (
        <div key={r} className="faceplate-row">
          {row.map((p) => {
            const v = untagged(p);
            const style = colour === 'vlan' && v ? { background: vlanColour(v.vid), borderColor: vlanColour(v.vid) } : undefined;
            return (
              <button
                key={p.id}
                type="button"
                className={`fp-port fp-${portState(p)}${isCage(p) ? ' fp-cage' : ''}${selected === p.id ? ' selected' : ''}${colour === 'vlan' ? ' fp-by-vlan' : ''}`}
                style={style}
                title={portTitle(p)}
                aria-label={portTitle(p)}
                aria-pressed={selected === p.id}
                data-port={p.code}
                onClick={(e) => {
                  e.stopPropagation();
                  onPick(p);
                }}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function PortKey({ colour, ports }: { colour: PortColour; ports: ListedPort[] }) {
  if (colour === 'vlan') {
    const vlans = new Map<number, string>();
    for (const p of ports) {
      const v = untagged(p);
      if (v) vlans.set(v.vid, v.name);
    }
    if (vlans.size === 0) return <p className="small muted">No ports have a VLAN yet.</p>;
    return (
      <div className="fp-key">
        {[...vlans.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([vid, name]) => (
            <span key={vid}>
              <i className="fp-port" style={{ background: vlanColour(vid), borderColor: vlanColour(vid) }} /> VLAN {vid}
              {name ? ` ${name}` : ''}
            </span>
          ))}
      </div>
    );
  }
  return (
    <div className="fp-key">
      <span><i className="fp-port fp-cabled" /> Cabled</span>
      <span><i className="fp-port fp-device" /> End device</span>
      <span><i className="fp-port fp-empty" /> Free</span>
    </div>
  );
}

function speed(mbps: number | null): string | null {
  if (!mbps) return null;
  return mbps >= 1000 ? `${mbps / 1000} Gb/s` : `${mbps} Mb/s`;
}

/** What's on a port, and connecting an end device to it. */
export function PortPanel({
  port,
  device,
  projectId,
  siteId,
  canEdit,
  onChanged,
  onClose,
}: {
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
  const endDevices = port.role === 'active' && port.medium !== 'power';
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
  const attach = async (deviceId: number | null) => {
    setBusy(true);
    try {
      await api.put(`/api/ports/${port.id}/attached`, { device_id: deviceId });
      setError(null);
      setChoice('');
      onChanged();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const cable = (c: ListedPort['front']) =>
    c && (
      <span>
        {c.far.device_name ? <Link to={link.device(projectId, c.far.device_id)}>{c.far.device_name}</Link> : c.far.path}
        {c.far.device_name && <span className="muted"> · {c.far.path.split('/').pop()}</span>}
      </span>
    );
  const v = port.vlans;
  return (
    <Card
      title={`Port ${portName(port)}`}
      actions={
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="stack">
        <p className="small muted">
          On <Link to={link.device(projectId, device.id)}>{device.name ?? device.code}</Link>
        </p>
        <ErrorBox error={error} />
        <KeyValues
          rows={[
            ['End device', port.attached_device_id ? <Link to={link.device(projectId, port.attached_device_id)}>{port.attached_device_name}</Link> : null],
            ['Cable (front)', cable(port.front)],
            ['Cable (rear)', cable(port.rear)],
            ['VLANs', v.length ? v.map((x) => `${x.vid}${x.name ? ` ${x.name}` : ''}${x.mode === 'tagged' ? ' (tagged)' : ''}`).join(', ') : null],
            ['Connector', [port.connector, port.transceiver].filter(Boolean).join(' · ') || null],
            ['Speed', speed(port.effective_speed ?? port.speed)],
            ['PoE', port.poe],
            ['Description', port.description],
          ]}
        />
        {endDevices && canEdit && port.attached_device_id && (
          <div>
            <Button icon={<Unplug size={15} />} disabled={busy} onClick={() => attach(null)}>
              Disconnect {port.attached_device_name}
            </Button>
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
                {canEdit && s.device_id !== port.attached_device_id && (
                  <Button variant="ghost" disabled={busy} onClick={() => attach(s.device_id)}>
                    Connect
                  </Button>
                )}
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
              <Button variant="primary" icon={<Plug size={15} />} disabled={!choice || busy} onClick={() => attach(Number(choice))}>
                Connect
              </Button>
            </div>
          </div>
        )}
        {!endDevices && port.role === 'passive' && <p className="small muted">A patch port: cable it from the Patching tab.</p>}
        <div className="row">
          <Link to={link.port(projectId, port.id)}>Open port</Link>
        </div>
      </div>
    </Card>
  );
}
