// Sites: the places a project's network lives. A site page lists every
// device there (racks are optional detail), and its buildings and racks.
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Building2, MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { api, qs } from '../../api';
import { useProject } from '../../layout/Shell';
import { link } from '../../links';
import type { Device, Location, Site, SiteNetwork } from '../../types';
import { Badge, Button, Empty, ErrorBox, FormModal, PageHeader, SelectField, Spinner, Table, Tabs, TextArea, TextField, useLoad, useToast } from '../../ui';
import { useDeviceTypes, useForm, useGoBack } from './common';
import { LocationForm } from './Locations';
import { AddRackButton } from './Quick';
import { DeviceForm } from '../devices/DeviceForm';
import { DeviceName, PlacementText, SwitchPort, statusTone } from '../devices/Devices';
import { Utilization, usageDetail } from '../ipam/Ipam';

export function useSites(projectId: number) {
  return useLoad(() => api.get<Site[]>(`/api/projects/${projectId}/sites`), [projectId]);
}

export function SitesPage() {
  const { project, canWrite } = useProject();
  const nav = useNavigate();
  const sites = useSites(project.id);
  const [adding, setAdding] = useState(false);
  return (
    <div>
      <PageHeader
        title="Sites"
        subtitle="A site is a place: your home, an office, a campus. Each site lists its devices, and has buildings with racks where you need them."
        actions={canWrite && <Button variant="primary" icon={<Plus size={16} />} onClick={() => setAdding(true)}>Add site</Button>}
      />
      <ErrorBox error={sites.error} onRetry={sites.reload} />
      {sites.loading && !sites.data && <Spinner />}
      {sites.data && (sites.data.length === 0 ? (
        <Empty title="No sites yet">Add your first site: your house, an office, a data centre.</Empty>
      ) : (
        <div className="grid-3">
          {sites.data.map((s) => <SiteCard key={s.id} site={s} />)}
        </div>
      ))}
      <UnsitedBuildings />
      {adding && <SiteForm projectId={project.id} onClose={() => setAdding(false)} onSaved={(s) => nav(link.site(project.id, s.id))} />}
    </div>
  );
}

/** Buildings that don't belong to a site (yet): still reachable, with a
 * nudge to give them one. */
function UnsitedBuildings() {
  const { project } = useProject();
  const all = useLoad(() => api.get<(Location & { counts: NonNullable<Location['counts']> })[]>(`/api/projects/${project.id}/locations`), [project.id]);
  const rows = (all.data ?? []).filter((l) => l.site_id == null);
  if (rows.length === 0) return null;
  return (
    <section className="mt" aria-label="Buildings without a site">
      <h2 className="section-title">Buildings without a site</h2>
      <p className="small muted">Edit a building to choose its site.</p>
      <BuildingCards rows={rows} />
    </section>
  );
}

function BuildingCards({ rows }: { rows: (Location & { counts: NonNullable<Location['counts']> })[] }) {
  const { project } = useProject();
  return (
    <div className="grid-3">
      {rows.map((l) => (
        <Link key={l.id} to={link.location(project.id, l.id)} className="card" style={{ color: 'inherit' }}>
          <div className="card-body">
            <div className="row">
              <Building2 size={16} />
              <strong>{l.name || l.code}</strong>
              {l.name && <span className="code-tag">{l.code}</span>}
            </div>
            <div className="small muted">
              {[l.counts.floors > 1 ? `${l.counts.floors} floors` : null, `${l.counts.racks} rack(s)`, `${l.counts.devices} device(s)`].filter(Boolean).join(' · ')}
            </div>
          </div>
        </Link>
      ))}
    </div>
  );
}

export function SiteCard({ site: s }: { site: Site }) {
  const { project } = useProject();
  return (
    <Link to={link.site(project.id, s.id)} className="card site-card" style={{ color: 'inherit' }}>
      <div className="card-body">
        <div className="row">
          <MapPin size={16} />
          <strong>{s.name}</strong>
          <span className="grow" />
          {s.ip_block && <span className="mono small muted">{s.ip_block}</span>}
        </div>
        {s.address && <div className="small muted">{s.address}</div>}
        <div className="small muted">
          {s.counts.devices} device(s) · {s.counts.buildings} building(s) · {s.counts.racks} rack(s)
        </div>
      </div>
    </Link>
  );
}

export function SiteForm({ projectId, existing, onClose, onSaved }: { projectId: number; existing?: Site; onClose: () => void; onSaved: (s: Site) => void }) {
  const f = useForm({
    name: existing?.name ?? '',
    ip_block: existing?.ip_block ?? '',
    address: existing?.address ?? '',
    notes: existing?.notes ?? '',
    code: existing?.code ?? '',
  });
  return (
    <FormModal
      title={existing ? `Edit ${existing.name}` : 'Add site'}
      onClose={onClose}
      onSubmit={async () => {
        const body = { ...f.values, code: f.values.code || undefined };
        onSaved(existing ? await api.patch<Site>(`/api/sites/${existing.id}`, body) : await api.post<Site>(`/api/projects/${projectId}/sites`, body));
      }}
    >
      <TextField label="Name" required maxLength={100} placeholder="e.g. Home, Main office, Fairgrounds" {...f.bind('name')} />
      <TextField
        label="IP block (optional)"
        placeholder="e.g. 10.10.0.0/16"
        hint="The addresses this site uses. Its VLAN subnets sit inside it."
        className="input mono"
        {...f.bind('ip_block')}
      />
      <TextField label="Address (optional)" maxLength={255} {...f.bind('address')} />
      <TextArea label="Notes" {...f.bind('notes')} />
      {existing && <TextField label="Code" maxLength={16} hint="A short label used in reports and paths" {...f.bind('code')} />}
    </FormModal>
  );
}

type SiteTab = 'devices' | 'buildings' | 'network';

export function SitePage() {
  const { project } = useProject();
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const goBack = useGoBack();
  const [params, setParams] = useSearchParams();
  const tab = (['buildings', 'network'].includes(params.get('tab') ?? '') ? params.get('tab') : 'devices') as SiteTab;
  const site = useLoad(() => api.get<Site>(`/api/sites/${id}`), [id]);
  const [modal, setModal] = useState<'edit' | 'delete' | 'device' | 'building' | null>(null);
  if (site.error) return <ErrorBox error={site.error} onRetry={site.reload} />;
  if (!site.data) return <Spinner />;
  const s = site.data;
  return (
    <div>
      <nav className="crumbs" aria-label="Breadcrumbs">
        <Link to={link.sites(project.id)}>Sites</Link>
        <span aria-hidden> / </span>
        <span>{s.name}</span>
      </nav>
      <PageHeader
        title={s.name}
        subtitle={
          <>
            {s.address}
            {s.address && s.ip_block && ' · '}
            {s.ip_block && <span className="mono">{s.ip_block}</span>}
          </>
        }
        actions={
          s.can_edit && (
            <>
              <Button variant="primary" icon={<Plus size={15} />} onClick={() => setModal('device')}>Add device</Button>
              <Button icon={<Building2 size={15} />} onClick={() => setModal('building')}>Add building</Button>
              <Button icon={<Pencil size={15} />} onClick={() => setModal('edit')}>Edit</Button>
              <Button variant="danger" icon={<Trash2 size={15} />} onClick={() => setModal('delete')}>Delete</Button>
            </>
          )
        }
      />
      <Tabs
        tabs={[
          { id: 'devices', label: `Devices (${s.counts.devices})` },
          { id: 'buildings', label: `Buildings and racks (${s.counts.buildings})` },
          { id: 'network', label: 'Network' },
        ]}
        value={tab}
        onChange={(t) => setParams(t === 'devices' ? {} : { tab: t }, { replace: true })}
      />
      <div className="tab-panel">
        {tab === 'devices' && <SiteDevices siteId={s.id} />}
        {tab === 'buildings' && <SiteBuildings site={s} onAdd={() => setModal('building')} />}
        {tab === 'network' && <SiteNetworkTab site={s} onEditSite={() => setModal('edit')} />}
      </div>
      {modal === 'edit' && <SiteForm projectId={project.id} existing={s} onClose={() => setModal(null)} onSaved={() => site.reload()} />}
      {modal === 'device' && (
        <DeviceForm
          projectId={project.id}
          placement={{ type: 'unplaced', site_id: s.id }}
          onClose={() => setModal(null)}
          onSaved={(d) => nav(link.device(project.id, d.id))}
        />
      )}
      {modal === 'building' && (
        <LocationForm projectId={project.id} siteId={s.id} onClose={() => setModal(null)} onSaved={(l) => nav(link.location(project.id, l.id))} />
      )}
      {modal === 'delete' && (
        <FormModal
          title={`Delete ${s.name}`}
          submitLabel="Delete"
          danger
          onClose={() => setModal(null)}
          onSubmit={async () => {
            await api.del(`/api/sites/${s.id}`);
            toast.ok(`Deleted ${s.name}`);
            goBack(link.sites(project.id));
          }}
        >
          {s.counts.buildings + s.counts.devices > 0 ? (
            <p>{s.name} still has {s.counts.buildings} building(s) and {s.counts.devices} device(s). Move or delete them first.</p>
          ) : (
            <p>This deletes the site {s.name}. It has no buildings or devices.</p>
          )}
        </FormModal>
      )}
    </div>
  );
}

/** Every device at the site, wherever it is. */
function SiteDevices({ siteId }: { siteId: number }) {
  return <DeviceList filter={{ site_id: siteId }} empty="No devices at this site yet" />;
}

/** A searchable list of devices: those at a site, or with an address in a
 * subnet (`filter` is the device list's query). */
export function DeviceList({ filter, empty }: { filter: Record<string, number>; empty: string }) {
  const { project } = useProject();
  const nav = useNavigate();
  const types = useDeviceTypes(project.id);
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const key = JSON.stringify(filter);
  const list = useLoad(
    () => api.get<{ devices: Device[] }>(`/api/projects/${project.id}/devices${qs({ ...JSON.parse(key), limit: 1000 })}`).then((r) => r.devices),
    [project.id, key],
  );
  if (list.error) return <ErrorBox error={list.error} onRetry={list.reload} />;
  if (!list.data) return <Spinner />;
  const needle = q.trim().toLowerCase();
  const rows = list.data.filter(
    (d) =>
      (!type || d.device_type.key === type) &&
      (!needle || [d.name, d.code, d.ip, d.hostname, d.mac, d.model].some((x) => x?.toLowerCase().includes(needle))),
  );
  const present = new Set(list.data.map((d) => d.device_type.key));
  return (
    <>
      <div className="filters">
        <TextField label="Search" placeholder="Name, IP, hostname, MAC…" value={q} onChange={(e) => setQ(e.target.value)} />
        <SelectField
          label="Type"
          value={type}
          onChange={(e) => setType(e.target.value)}
          options={[{ value: '', label: 'Any type' }, ...(types.data ?? []).filter((t) => present.has(t.key)).map((t) => ({ value: t.key, label: t.label }))]}
        />
      </div>
      <Table
        rows={rows}
        rowKey={(d) => d.id}
        onRowClick={(d) => nav(link.device(project.id, d.id))}
        empty={list.data.length ? 'No devices match' : empty}
        columns={[
          { key: 'name', label: 'Name', render: (d) => <DeviceName d={d} />, sort: (d) => (d.name ?? d.code).toLowerCase() },
          { key: 'type', label: 'Type', render: (d) => d.device_type.label, sort: (d) => d.device_type.label },
          { key: 'ip', label: 'IP address', render: (d) => d.ip && <span className="mono">{d.ip}</span>, sort: (d) => ipSortKey(d.ip) },
          ...(list.data.some((x) => x.attached_to)
            ? [{ key: 'port', label: 'Switch port', render: (d: Device) => d.attached_to && <SwitchPort at={d.attached_to} projectId={project.id} />, sort: (d: Device) => (d.attached_to ? `${d.attached_to.device_name} ${d.attached_to.port.padStart(4, '0')}` : '~') }]
            : []),
          { key: 'where', label: 'Rack or building', render: (d) => (d.placement.type === 'unplaced' ? <span className="muted">—</span> : <PlacementText d={d} projectId={project.id} />), sort: (d) => d.path },
          { key: 'status', label: 'Status', render: (d) => <Badge tone={statusTone(d.status)}>{d.status}</Badge>, sort: (d) => d.status },
        ]}
      />
    </>
  );
}

/** Sorts IPv4 addresses numerically ("10.1.20.9" before "10.1.20.10"). */
export function ipSortKey(ip: string | null): string {
  if (!ip) return '~';
  const parts = ip.split('.');
  return parts.length === 4 ? parts.map((p) => p.padStart(3, '0')).join('.') : ip;
}

function SiteBuildings({ site, onAdd }: { site: Site; onAdd: () => void }) {
  const { project } = useProject();
  const all = useLoad(() => api.get<(Location & { counts: NonNullable<Location['counts']> })[]>(`/api/projects/${project.id}/locations`), [project.id]);
  if (all.error) return <ErrorBox error={all.error} onRetry={all.reload} />;
  if (!all.data) return <Spinner />;
  const rows = all.data.filter((l) => l.site_id === site.id);
  return (
    <>
      {rows.length === 0 ? (
        <Empty title="No buildings yet">
          You only need a building for racks (or floors and rooms). Devices can belong to the site without one.
          {site.can_edit && (
            <div className="mt">
              <Button variant="primary" icon={<Plus size={15} />} onClick={onAdd}>Add building</Button>
            </div>
          )}
        </Empty>
      ) : (
        <BuildingCards rows={rows} />
      )}
      {site.can_edit && rows.length > 0 && (
        <div className="row mt">
          <AddRackButton projectId={project.id} />
        </div>
      )}
    </>
  );
}

/** The /24 a VLAN gets in a site's IPv4 block: 10.10.0.0/16 and VLAN 20
 * give 10.10.20.0/24 (the same rule as the server). */
export function vlanSubnet(block: string | null, vid: number): string | null {
  if (!block || !Number.isInteger(vid) || vid < 1 || vid > 255) return null;
  const [addr, lenText] = block.split('/');
  const len = Number(lenText);
  const o = addr.split('.').map(Number);
  if (o.length !== 4 || o.some((x) => !Number.isInteger(x)) || len < 8 || len > 16) return null;
  const base = ((o[0] << 24) >>> 0) + (o[1] << 16) + (o[2] << 8) + o[3];
  const net = (base | (vid << 8)) >>> 0;
  const size = 2 ** (32 - len);
  if (net < base || net + 256 > base + size) return null;
  return `${net >>> 24}.${(net >>> 16) & 255}.${(net >>> 8) & 255}.0/24`;
}

function SiteNetworkTab({ site, onEditSite }: { site: Site; onEditSite: () => void }) {
  const { project } = useProject();
  const net = useLoad(() => api.get<SiteNetwork>(`/api/sites/${site.id}/network`), [site.id]);
  const [adding, setAdding] = useState(false);
  if (net.error) return <ErrorBox error={net.error} onRetry={net.reload} />;
  if (!net.data) return <Spinner />;
  const n = net.data;
  return (
    <>
      {n.ip_block ? (
        <p className="small muted">
          {site.name} uses <span className="mono">{n.ip_block}</span>. Each VLAN gets a /24 numbered by the VLAN: VLAN 20 is{' '}
          <span className="mono">{vlanSubnet(n.ip_block, 20) ?? 'typed in'}</span>.
        </p>
      ) : (
        <div className="notice row mb" role="status">
          <span>Give {site.name} its IP block (e.g. 10.10.0.0/16) so its subnets are grouped here and VLAN subnets fill themselves in.</span>
          <span className="grow" />
          {site.can_edit && <Button onClick={onEditSite}>Set the block</Button>}
        </div>
      )}
      {n.subnets.length === 0 ? (
        <Empty title="No subnets yet">
          {n.can_edit && (
            <div className="mt">
              <Button variant="primary" icon={<Plus size={15} />} onClick={() => setAdding(true)}>Add a VLAN</Button>
            </div>
          )}
        </Empty>
      ) : (
        <div className="grid-3">
          {n.subnets.map((p) => (
            <Link key={p.id} to={link.prefix(project.id, p.id)} className="card" style={{ color: 'inherit' }}>
              <div className="card-body subnet-card">
                <div className="row">
                  <strong>{p.vlan?.name ?? p.description ?? p.cidr}</strong>
                  <span className="grow" />
                  {p.vlan && <Badge tone="accent">VLAN {p.vlan.vid}</Badge>}
                </div>
                <div className="mono small">{p.cidr}</div>
                {p.utilization != null && <div><Utilization value={p.utilization} detail={usageDetail(p)} /></div>}
                <div className="small muted">
                  {p.device_count} device(s) · {p.in_use} address(es) in use{p.dhcp_pool_size ? ` · DHCP pool of ${p.dhcp_pool_size}` : ''}
                </div>
              </div>
            </Link>
          ))}
          {n.can_edit && (
            <button type="button" className="card card-add" onClick={() => setAdding(true)}>
              <Plus size={16} /> Add a VLAN
            </button>
          )}
        </div>
      )}
      {adding && <AddVlan site={site} block={n.ip_block} onClose={() => setAdding(false)} onSaved={() => net.reload()} />}
    </>
  );
}

function AddVlan({ site, block, onClose, onSaved }: { site: Site; block: string | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [vid, setVid] = useState('');
  const [name, setName] = useState('');
  const [cidr, setCidr] = useState('');
  const [typed, setTyped] = useState(false);
  const auto = vlanSubnet(block, Number(vid));
  const shown = typed ? cidr : (auto ?? '');
  return (
    <FormModal
      title={`Add a VLAN to ${site.name}`}
      onClose={onClose}
      onSubmit={async () => {
        const p = await api.post<{ cidr: string }>(`/api/sites/${site.id}/vlans`, { vid: Number(vid), name, cidr: shown || undefined });
        toast.ok(`VLAN ${vid} added: ${p.cidr}`);
        onSaved();
      }}
    >
      <div className="grid-2">
        <TextField label="VLAN number" type="number" min={1} max={4094} required value={vid} onChange={(e) => setVid(e.target.value)} placeholder="20" />
        <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Data, Voice, Cameras" hint="Needed for a VLAN the project doesn't have yet" />
      </div>
      <TextField
        label="Subnet"
        className="input mono"
        value={shown}
        onChange={(e) => {
          setTyped(true);
          setCidr(e.target.value);
        }}
        placeholder={vlanSubnet(block, 20) ?? 'e.g. 10.10.20.0/24'}
        hint={
          block
            ? Number(vid) > 255 && !typed
              ? "VLAN numbers above 255 don't fit the third octet: type this one's subnet."
              : `Filled in from ${site.name}'s block (${block}) and the VLAN number. Change it if this one is different.`
            : 'The site has no IP block, so type the subnet.'
        }
      />
    </FormModal>
  );
}
