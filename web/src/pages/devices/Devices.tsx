import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowDownToLine, ExternalLink, MoveRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { api, qs } from '../../api';
import { useProject } from '../../layout/Shell';
import { link } from '../../links';
import type { Device, IpAddress } from '../../types';
import { ADDRESS_KIND_LABEL } from '../../types';
import { PortsPanel } from '../cabling/PortsPanel';
import { DevicePowerPanel } from '../power/Power';
import { DeviceTagsForm, TagChip, useTags } from '../ProjectSettings';
import { CsvButton, ReportButton } from '../Exports';
import { Badge, Button, Card, ErrorBox, PageHeader, SelectField, Spinner, Table, Tabs, TextField, fmtTime, message, useLoad, useToast } from '../../ui';
import { Crumbs, DeleteModal, KeyValues, NameWithCode, useDeviceTypes, useGoBack, visibleParts } from '../places/common';
import { ipSortKey, useSites } from '../places/Sites';
import { DeviceEdit, DeviceForm, MoveDevice, STATUSES } from './DeviceForm';
import { ShelfPanel } from '../places/Rack';
import { PlaceDevice, PlaceOnShelf } from '../places/Quick';
import { NewDeviceNotice } from '../ipam/Discovery';

export const statusTone = (s: Device['status']) => (s === 'active' ? 'ok' : s === 'faulty' ? 'danger' : s === 'planned' ? 'info' : s === 'spare' ? 'accent' : 'neutral');

/** A device's name with its code in small print. */
export function DeviceName({ d }: { d: Device }) {
  return (
    <>
      <NameWithCode name={d.name} code={d.code} />
      {d.new_since && (
        <>
          {' '}
          <Badge tone="warn">New</Badge>
        </>
      )}
    </>
  );
}

/** Where a device is, as a link. */
export function PlacementText({ d, projectId }: { d: Device; projectId: number }) {
  const p = d.placement;
  // Names where they're known: "Exhibit hall / Network rack", not "HALL / RK01".
  const parts = visibleParts(d.path.split('/').slice(1, -1)).map((x) => x.part);
  if (d.building_name && parts.length) parts[0] = d.building_name;
  if (p.type === 'rack' && d.rack_name && parts.length > 1) parts[parts.length - 1] = d.rack_name;
  const parent = parts.join(' / ');
  if (p.type === 'unplaced')
    return d.site ? <Link to={link.site(projectId, d.site.id)}>{d.site.name} (not in a rack)</Link> : <span className="muted">No site</span>;
  const to = p.type === 'rack' ? link.rack(projectId, p.rack_id) : p.type === 'room' ? link.room(projectId, p.room_id) : link.device(projectId, p.tray_id);
  const extra = p.type === 'rack' ? (p.mount.startsWith('zero') ? ' · zero-U' : p.u != null ? ` · U${p.u}` : ' · no position') : '';
  return (
    <span>
      <Link to={to}>{parent}</Link>
      {extra}
    </span>
  );
}

const PAGE = 100;

export function DevicesPage() {
  const { project, canWrite } = useProject();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const types = useDeviceTypes(project.id);
  const sites = useSites(project.id);
  const tags = useTags(project.id);
  const [q, setQ] = useState(params.get('q') ?? '');
  const [rows, setRows] = useState<Device[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [placing, setPlacing] = useState<Device | null>(null);
  const filters = {
    q: params.get('q') ?? undefined,
    device_type: params.get('type') ?? undefined,
    status: params.get('status') ?? undefined,
    site_id: params.get('site') ?? undefined,
    new: params.get('new') === '1' ? true : undefined,
    tag: params.get('tag') ?? undefined,
  };
  const key = JSON.stringify(filters);

  const load = async (after?: number) => {
    try {
      const r = await api.get<{ devices: Device[]; next_after_id: number | null }>(
        `/api/projects/${project.id}/devices${qs({ ...JSON.parse(key), limit: PAGE, after_id: after })}`,
      );
      setRows((old) => (after ? [...(old ?? []), ...r.devices] : r.devices));
      setNext(r.next_after_id);
      setError(null);
    } catch (e) {
      setError(message(e));
    }
  };
  useEffect(() => {
    setRows(null);
    load();
  }, [project.id, key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Typing filters after a short pause.
  useEffect(() => {
    const t = setTimeout(() => setParam('q', q), 300);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  function setParam(k: string, v: string) {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    if (p.toString() !== params.toString()) setParams(p, { replace: true });
  }

  return (
    <div>
      <PageHeader
        title="Devices"
        actions={
          <>
            <CsvButton projectId={project.id} table="devices" label="Devices CSV" />
            <CsvButton projectId={project.id} table="connections" label="Cables CSV" />
            {canWrite && <Button variant="primary" icon={<Plus size={16} />} onClick={() => setAdding(true)}>Add device</Button>}
          </>
        }
      />
      <div className="filters">
        <TextField label="Search" placeholder="Code, name, serial, hostname…" value={q} onChange={(e) => setQ(e.target.value)} />
        <SelectField
          label="Type"
          value={params.get('type') ?? ''}
          onChange={(e) => setParam('type', e.target.value)}
          options={[{ value: '', label: 'Any type' }, ...(types.data ?? []).map((t) => ({ value: t.key, label: t.label }))]}
        />
        <SelectField
          label="Status"
          value={params.get('status') ?? ''}
          onChange={(e) => setParam('status', e.target.value)}
          options={[{ value: '', label: 'Any status' }, ...STATUSES.map((s) => ({ value: s, label: s }))]}
        />
        {(tags.data?.length ?? 0) > 0 && (
          <SelectField
            label="Tag"
            value={params.get('tag') ?? ''}
            onChange={(e) => setParam('tag', e.target.value)}
            options={[{ value: '', label: 'Any tag' }, ...(tags.data ?? []).map((t) => ({ value: t.name, label: t.name }))]}
          />
        )}
        <SelectField
          label="Show"
          value={params.get('new') === '1' ? 'new' : ''}
          onChange={(e) => setParam('new', e.target.value === 'new' ? '1' : '')}
          options={[
            { value: '', label: 'All devices' },
            { value: 'new', label: 'New (added by scans or integrations)' },
          ]}
        />
        {(sites.data?.length ?? 0) > 1 && (
          <SelectField
            label="Site"
            value={params.get('site') ?? ''}
            onChange={(e) => setParam('site', e.target.value)}
            options={[{ value: '', label: 'All sites' }, ...(sites.data ?? []).map((s) => ({ value: String(s.id), label: s.name }))]}
          />
        )}
      </div>
      <ErrorBox error={error} onRetry={() => load()} />
      {!rows ? (
        <Spinner />
      ) : (
        <>
          <Table
            rows={rows}
            rowKey={(d) => d.id}
            onRowClick={(d) => nav(link.device(project.id, d.id))}
            empty="No devices match"
            columns={[
              { key: 'name', label: 'Name', render: (d) => <Link to={link.device(project.id, d.id)} onClick={(e) => e.stopPropagation()}><DeviceName d={d} /></Link>, sort: (d) => (d.name ?? d.code).toLowerCase() },
              { key: 'type', label: 'Type', render: (d) => d.device_type.label, sort: (d) => d.device_type.label },
              { key: 'site', label: 'Site', render: (d) => d.site?.name ?? <span className="muted">—</span>, sort: (d) => d.site?.name ?? '~' },
              { key: 'ip', label: 'IP address', render: (d) => d.ip && <span className="mono">{d.ip}</span>, sort: (d) => ipSortKey(d.ip) },
              {
                key: 'where',
                label: 'Rack or building',
                render: (d) =>
                  d.placement.type === 'unplaced' ? (
                    canWrite ? (
                      <Button
                        variant="ghost"
                        icon={<ArrowDownToLine size={14} />}
                        aria-label={`Put ${d.name ?? d.code} in a rack`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setPlacing(d);
                        }}
                      >
                        Put in a rack
                      </Button>
                    ) : (
                      <span className="muted">—</span>
                    )
                  ) : (
                    <PlacementText d={d} projectId={project.id} />
                  ),
                sort: (d) => d.path,
              },
              { key: 'model', label: 'Model', render: (d) => [d.manufacturer, d.model].filter(Boolean).join(' ') },
              { key: 'status', label: 'Status', render: (d) => <Badge tone={statusTone(d.status)}>{d.status}</Badge>, sort: (d) => d.status },
            ]}
          />
          {next && (
            <div className="row" style={{ justifyContent: 'center', marginTop: '1rem' }}>
              <Button onClick={() => load(next)}>Load more</Button>
            </div>
          )}
        </>
      )}
      {placing && (
        <PlaceDevice
          projectId={project.id}
          device={placing}
          onClose={() => setPlacing(null)}
          onSaved={(d) => setRows((old) => old?.map((x) => (x.id === d.id ? d : x)) ?? null)}
        />
      )}
      {adding && (
        <DeviceForm
          projectId={project.id}
          placement={{ type: 'unplaced', site_id: params.get('site') ? Number(params.get('site')) : undefined }}
          onClose={() => setAdding(false)}
          onSaved={(d) => nav(link.device(project.id, d.id))}
        />
      )}
    </div>
  );
}

export function DevicePage() {
  const { project, canWrite } = useProject();
  const { id } = useParams();
  const toast = useToast();
  const goBack = useGoBack();
  const dev = useLoad(() => api.get<Device>(`/api/devices/${id}`), [id]);
  const [modal, setModal] = useState<'edit' | 'move' | 'delete' | 'tags' | 'shelf-add' | 'shelf-place' | 'place' | null>(null);
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') ?? 'overview') as 'overview' | 'ports' | 'power' | 'addresses';
  if (dev.error) return <ErrorBox error={dev.error} onRetry={dev.reload} />;
  if (!dev.data) return <Spinner />;
  const d = dev.data;
  const p = d.placement;
  const links = p.type === 'rack' ? [undefined, undefined, undefined, link.rack(project.id, p.rack_id)] : p.type === 'room' ? [undefined, undefined, link.room(project.id, p.room_id)] : [];
  return (
    <div>
      <Crumbs path={d.path} links={links} trail={d.trail} site={d.site} last={d.name} />
      <PageHeader
        title={d.name ? <>{d.name}<span className="title-code">{d.code}</span></> : <span className="mono">{d.code}</span>}
        subtitle={<>{d.device_type.label} · <Badge tone={statusTone(d.status)}>{d.status}</Badge></>}
        actions={
          <>
            <ReportButton type="device" id={d.id} />
            {d.can_edit && (
              <>
                <Button icon={<Pencil size={15} />} onClick={() => setModal('edit')}>Edit</Button>
                <Button icon={<MoveRight size={15} />} onClick={() => setModal('move')}>Move</Button>
                <Button variant="danger" icon={<Trash2 size={15} />} onClick={() => setModal('delete')}>Delete</Button>
              </>
            )}
          </>
        }
      />
      <NewDeviceNotice device={d} onChanged={dev.reload} />
      {p.type === 'unplaced' && !d.site && d.can_edit && (
        <div className="notice row mb" role="status">
          <ArrowDownToLine size={16} />
          <span>
            <strong>No site yet.</strong> Choose the site it belongs to, or put it in a rack.
          </span>
          <span className="grow" />
          <Button variant="primary" onClick={() => setModal('move')}>Choose</Button>
        </div>
      )}
      <Tabs
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'ports', label: 'Ports' },
          { id: 'power', label: 'Power' },
          { id: 'addresses', label: 'IP addresses' },
        ]}
        value={tab}
        onChange={(t) => setParams(t === 'overview' ? {} : { tab: t }, { replace: true })}
      />
      <div className="tab-panel">
        {(tab === 'overview' || tab === 'ports') && canWrite && d.suggested_layout && (
          <p className="small">
            Rackpath knows the ports of this model. <Link to={link.layout(project.id, d.id, d.suggested_layout.template_id)}>Use the {d.suggested_layout.model} layout?</Link>
          </p>
        )}
        {tab === 'overview' && (
          <>
          {d.missing_from_source_at && (
            <div className="error-box" role="status">Not seen by {d.source} since {fmtTime(d.missing_from_source_at)}.</div>
          )}
          <div className="grid-2">
            <Card title="Details">
              <KeyValues
                rows={[
                  ['Site', d.site && <Link to={link.site(project.id, d.site.id)}>{d.site.name}</Link>],
                  ['Rack or building', d.placement.type === 'unplaced' ? (d.can_edit ? <Button variant="ghost" icon={<ArrowDownToLine size={14} />} onClick={() => setModal('place')}>Put it in a rack</Button> : null) : <PlacementText d={d} projectId={project.id} />],
                  ['IP address', d.ip && <span className="mono">{d.ip}</span>],
                  ['Switch port', d.attached_to && <SwitchPort at={d.attached_to} projectId={project.id} />],
                  ['Model', [d.manufacturer, d.model].filter(Boolean).join(' ')],
                  ['Height', d.u_height != null ? `${d.u_height}U` : null],
                  ['Serial number', d.serial_number && <span className="mono">{d.serial_number}</span>],
                  ['Asset tag', d.asset_tag],
                  ['Hostname', d.hostname && <span className="mono">{d.hostname}</span>],
                  ['MAC', d.mac && <span className="mono">{d.mac}</span>],
                  ['OS', d.os],
                  ['Firmware', d.firmware],
                  [
                'Tags',
                (d.tags.length > 0 || d.can_edit) && (
                  <span className="row">
                    {d.tags.map((t) => <TagChip key={t.id} tag={t} />)}
                    {d.can_edit && <Button variant="ghost" onClick={() => setModal('tags')}>{d.tags.length ? 'Change' : 'Add tags'}</Button>}
                  </span>
                ),
              ],
                ]}
              />
            </Card>
            <Card title="Lifecycle">
              <KeyValues
                rows={[
                  ['Purchased', d.purchase_date],
                  ['Warranty until', d.warranty_expiry],
                  ['In service since', d.in_service_date],
                  ['Source', d.source === 'manual' ? null : (d.external_url ? <a href={d.external_url} target="_blank" rel="noreferrer">{d.source} <ExternalLink size={12} /></a> : d.source)],
                  ['Notes', d.notes && <span className="pre">{d.notes}</span>],
                ]}
              />
            </Card>
          </div>
          {d.device_type.key === 'tray' && d.placement.type === 'rack' && (
            <Card title="On this shelf" className="mt">
              <ShelfPanel
                shelf={d}
                items={d.on_tray ?? []}
                projectId={project.id}
                canEdit={!!d.can_edit}
                waiting
                onAdd={() => setModal('shelf-add')}
                onPlace={() => setModal('shelf-place')}
              />
            </Card>
          )}
          </>
        )}
        {tab === 'ports' && canWrite && d.device_type.key !== 'tray' && <p><Link to={link.layout(project.id, d.id)}>Edit port layout</Link></p>}
        {tab === 'ports' && <PortsPanel projectId={project.id} deviceId={d.id} canEdit={!!d.can_edit && d.placement.type !== 'unplaced'} />}
        {tab === 'ports' && d.placement.type === 'unplaced' && <p className="small muted">Cables are drawn between devices in a building; put it in a rack (or a building) first.</p>}
        {tab === 'power' && <DevicePowerPanel projectId={project.id} deviceId={d.id} typeKey={d.device_type.key} canEdit={!!d.can_edit} />}
        {tab === 'addresses' && <DeviceAddresses projectId={project.id} deviceId={d.id} />}
      </div>
      {modal === 'place' && <PlaceDevice projectId={project.id} device={d} onClose={() => setModal(null)} onSaved={dev.reload} />}
      {modal === 'shelf-add' && <DeviceForm projectId={project.id} placement={{ type: 'tray', tray_id: d.id }} onClose={() => setModal(null)} onSaved={dev.reload} />}
      {modal === 'shelf-place' && <PlaceOnShelf projectId={project.id} shelfId={d.id} onClose={() => setModal(null)} onSaved={dev.reload} />}
      {modal === 'tags' && <DeviceTagsForm projectId={project.id} deviceId={d.id} current={d.tags.map((t) => t.id)} onClose={() => setModal(null)} onSaved={dev.reload} />}
      {modal === 'edit' && <DeviceEdit device={d} onClose={() => setModal(null)} onSaved={dev.reload} />}
      {modal === 'move' && <MoveDevice device={d} projectId={project.id} onClose={() => setModal(null)} onSaved={dev.reload} />}
      {modal === 'delete' && (
        <DeleteModal
          kind="device"
          code={d.code}
          url={`/api/devices/${d.id}`}
          devices={d.on_tray?.length ?? 0}
          onClose={() => setModal(null)}
          onDone={() => {
            toast.ok(`Deleted ${d.name ?? d.code}`);
            goBack(d.site ? link.site(project.id, d.site.id) : link.devices(project.id));
          }}
        />
      )}
    </div>
  );
}

function DeviceAddresses({ projectId, deviceId }: { projectId: number; deviceId: number }) {
  const list = useLoad(
    () => api.get<{ addresses: IpAddress[] }>(`/api/projects/${projectId}/addresses${qs({ device_id: deviceId, limit: 500 })}`).then((r) => r.addresses),
    [projectId, deviceId],
  );
  if (list.error) return <ErrorBox error={list.error} onRetry={list.reload} />;
  if (!list.data) return <Spinner />;
  return (
    <Table
      rows={list.data}
      rowKey={(a) => a.id}
      empty="No IP addresses documented for this device"
      columns={[
        { key: 'address', label: 'Address', render: (a) => <Link to={link.address(projectId, a.id)} className="mono">{a.address}{a.prefix_len != null ? `/${a.prefix_len}` : ''}</Link>, sort: (a) => a.address },
        { key: 'port', label: 'Port', render: (a) => (a.port_id ? <Link to={link.port(projectId, a.port_id)} className="mono">{a.port_path?.split('/').pop()}</Link> : null) },
        { key: 'dns', label: 'DNS name', render: (a) => a.dns_name, sort: (a) => a.dns_name ?? '' },
        { key: 'role', label: 'Role', render: (a) => a.role, sort: (a) => a.role },
        { key: 'kind', label: 'Type', render: (a) => ADDRESS_KIND_LABEL[a.kind], sort: (a) => a.kind },
        { key: 'source', label: 'Source', render: (a) => a.source },
      ]}
    />
  );
}

/** "core-sw · port 14": the switch port an end device is plugged into. */
export function SwitchPort({ at, projectId }: { at: NonNullable<Device['attached_to']>; projectId: number }) {
  return (
    <span>
      <Link to={link.device(projectId, at.device_id)} onClick={(e) => e.stopPropagation()}>{at.device_name}</Link>
      <span className="muted"> · </span>
      <Link to={link.port(projectId, at.port_id)} onClick={(e) => e.stopPropagation()}>port {at.port}</Link>
    </span>
  );
}
