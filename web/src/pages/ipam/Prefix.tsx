import { ADDRESS_KIND_LABEL } from '../../types';
// One prefix: details, child prefixes, ranges, the IPv4 grid and its
// addresses; the next free address in one click.
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Pencil, Plus, Trash2, Wand2 } from 'lucide-react';
import { api } from '../../api';
import { useProject } from '../../layout/Shell';
import { link } from '../../links';
import type { IpAddress, IpRange, PrefixDetail, PrefixGrid } from '../../types';
import { Badge, Button, Card, Empty, ErrorBox, FormModal, PageHeader, Spinner, Table, Tabs, fmtTime, useLoad, useToast } from '../../ui';
import { KeyValues, useGoBack } from '../places/common';
import { DeviceList } from '../places/Sites';
import { AddressForm, PrefixForm, RANGE_KINDS, RangeForm, useVlans } from './Forms';
import { AddressTable, Utilization, usageDetail } from './Ipam';
import { DiscoveryCard } from './Discovery';

type Modal = { t: 'edit' } | { t: 'delete' } | { t: 'range'; r?: IpRange } | { t: 'address'; address?: string; next?: boolean } | { t: 'child' };

export function PrefixPage() {
  const { project } = useProject();
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const prefix = useLoad(() => api.get<PrefixDetail>(`/api/prefixes/${id}`), [id]);
  const vlans = useVlans(project.id);
  const [modal, setModal] = useState<Modal | null>(null);
  const [version, setVersion] = useState(0);
  const [params, setParams] = useSearchParams();
  const goBack = useGoBack();
  if (prefix.error) return <ErrorBox error={prefix.error} onRetry={prefix.reload} />;
  if (!prefix.data) return <Spinner />;
  const p = prefix.data;
  const reload = () => {
    setVersion((v) => v + 1);
    prefix.reload();
  };
  const vlan = p.vlan ?? vlans.data?.find((v) => v.id === p.vlan_id);
  const gridable = p.family === 4 && p.prefix_len >= 22;
  const asked = params.get('tab');
  const tab = asked === 'map' && !gridable ? 'devices' : (asked ?? 'devices');
  const usable = Number(p.size) - (p.family === 4 && p.prefix_len < 31 ? 2 : 0);
  const close = () => setModal(null);
  return (
    <div>
      <nav className="crumbs" aria-label="Breadcrumbs">
        {p.site ? (
          <>
            <Link to={link.sites(project.id)}>Sites</Link>
            <span aria-hidden> / </span>
            <Link to={link.site(project.id, p.site.id, 'network')}>{p.site.name}</Link>
          </>
        ) : (
          <Link to={link.ipam(project.id)}>IP addresses</Link>
        )}
        {p.parent && (
          <>
            <span aria-hidden> / </span>
            <Link to={link.prefix(project.id, p.parent.id)}>{p.parent.cidr}</Link>
          </>
        )}
      </nav>
      <PageHeader
        title={vlan ? <>{vlan.name}<span className="title-code">{p.cidr}</span></> : <span className="mono">{p.cidr}</span>}
        subtitle={[vlan ? `VLAN ${vlan.vid}` : null, p.description !== vlan?.name ? p.description : null, p.role !== 'other' ? p.role : null].filter(Boolean).join(' · ')}
        actions={
          p.can_edit && (
            <>
              <Button variant="primary" icon={<Wand2 size={15} />} onClick={() => setModal({ t: 'address', next: true })}>Next free address</Button>
              <Button icon={<Pencil size={15} />} onClick={() => setModal({ t: 'edit' })}>Edit</Button>
              <Button variant="danger" icon={<Trash2 size={15} />} onClick={() => setModal({ t: 'delete' })}>Delete</Button>
            </>
          )
        }
      />
      {p.missing_from_source_at && <div className="error-box" role="status">Not seen by {p.source} since {fmtTime(p.missing_from_source_at)}.</div>}
      <Tabs
        tabs={[
          { id: 'devices', label: 'Devices' },
          ...(gridable ? [{ id: 'map', label: 'Address map' }] : []),
          { id: 'addresses', label: `Addresses (${p.address_count})` },
          { id: 'details', label: 'Details and ranges' },
        ]}
        value={tab}
        onChange={(t) => setParams(t === 'devices' ? {} : { tab: t }, { replace: true })}
      />
      <div className="tab-panel">
      {tab === 'devices' && <DeviceList filter={{ prefix_id: p.id }} empty="No devices have an address in this subnet yet" />}
      {tab === 'details' && (
      <>
      <div className="grid-2">
        <Card title="Details">
          <KeyValues
            rows={[
              ['Status', <Badge tone={p.status === 'active' ? 'ok' : p.status === 'planned' ? 'info' : 'neutral'}>{p.status}</Badge>],
              ['Size', `${p.size} addresses${p.family === 4 ? ` (${usable} usable)` : ''}`],
              ['Used', p.utilization != null ? <Utilization value={p.utilization} detail={usageDetail(p)} /> : null],
              ['In use', usageDetail(p)],
              ['Gateway', p.gateway && <span className="mono">{p.gateway}</span>],
              ['DNS servers', p.dns_servers && <span className="mono">{p.dns_servers}</span>],
              ['Domain', p.domain_name],
              ['Source', p.source !== 'manual' ? p.source : null],
              ['Notes', p.notes && <span className="pre">{p.notes}</span>],
            ]}
          />
        </Card>
      </div>
      {p.children.length > 0 && (
        <Card title="Smaller prefixes inside" className="mt">
          <Table
            rows={p.children}
            rowKey={(c) => c.id}
            onRowClick={(c) => nav(link.prefix(project.id, c.id))}
            columns={[
              { key: 'cidr', label: 'Prefix', render: (c) => <Link to={link.prefix(project.id, c.id)} className="mono">{c.cidr}</Link> },
              { key: 'desc', label: 'Description', render: (c) => c.description },
              { key: 'role', label: 'Role', render: (c) => c.role },
              { key: 'status', label: 'Status', render: (c) => c.status },
            ]}
          />
        </Card>
      )}
      <DiscoveryCard prefixId={p.id} onChanged={reload} />
      </>
      )}
      {tab === 'map' && <div className="mb">
        <Card title="DHCP pools and reserved ranges" actions={p.can_edit && <Button variant="ghost" icon={<Plus size={15} />} onClick={() => setModal({ t: 'range' })}>Add range</Button>}>
          {p.ranges.length === 0 ? (
            <p className="small muted">No DHCP pools or reserved ranges.</p>
          ) : (
            <ul className="list">
              {p.ranges.map((r) => (
                <li key={r.id} className="row">
                  <span className={`swatch range-${r.kind}`} />
                  <span className="mono">{r.start_text} – {r.end_text}</span>
                  <span className="small muted">{RANGE_KINDS.find((k) => k.value === r.kind)?.label}{r.description ? ` · ${r.description}` : ''}</span>
                  <span className="grow" />
                  {p.can_edit && <Button variant="ghost" aria-label={`Edit range ${r.start_text}`} icon={<Pencil size={14} />} onClick={() => setModal({ t: 'range', r })} />}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>}
      {tab === 'map' && gridable && (
        <Card title="Address map">
          <AddressGrid
            prefixId={p.id}
            version={version}
            onCell={(off, addr) => {
              if (addr) nav(link.address(project.id, addr.id));
              else if (p.can_edit) setModal({ t: 'address', address: offsetToIp(p.cidr, off) });
            }}
          />
        </Card>
      )}
      {tab === 'map' && <FreeAddresses prefixId={p.id} version={version} canEdit={p.can_edit} onUse={(address) => setModal({ t: 'address', address })} />}
      {tab === 'addresses' && (
      <Card title={`Addresses${p.addresses_truncated ? ' (first ones)' : ''}`} actions={p.can_edit && <Button variant="ghost" icon={<Plus size={15} />} onClick={() => setModal({ t: 'address' })}>Add address</Button>}>
        {p.addresses.length === 0 ? <Empty title="No addresses documented here" /> : <AddressTable rows={p.addresses} projectId={project.id} onOpen={(a: IpAddress) => nav(link.address(project.id, a.id))} />}
      </Card>
      )}
      </div>
      {modal?.t === 'edit' && <PrefixForm projectId={project.id} existing={p} onClose={close} onSaved={reload} />}
      {modal?.t === 'range' && <RangeForm prefixId={p.id} existing={modal.r} onClose={close} onSaved={reload} />}
      {modal?.t === 'address' && (
        <AddressForm
          projectId={project.id}
          prefixId={p.id}
          address={modal.address}
          onClose={close}
          onSaved={(a) => {
            if (modal.next) toast.ok(`Documented ${a.address}`);
            reload();
          }}
        />
      )}
      {modal?.t === 'delete' && (
        <FormModal
          title={`Delete ${p.cidr}`}
          submitLabel="Delete"
          danger
          onClose={close}
          onSubmit={async () => {
            await api.del(`/api/prefixes/${p.id}`);
            toast.ok(`Deleted ${p.cidr}`);
            goBack(p.site ? link.site(project.id, p.site.id, 'network') : p.parent ? link.prefix(project.id, p.parent.id) : link.ipam(project.id));
          }}
        >
          <p>The prefix and its ranges are deleted. Its addresses stay documented and move to the next bigger prefix, if any.</p>
        </FormModal>
      )}
    </div>
  );
}

/** a.b.c.d/len + offset → address text (IPv4). */
export function offsetToIp(cidr: string, off: number): string {
  const [a, b, c, d] = cidr.split('/')[0].split('.').map(Number);
  const n = (((a << 24) >>> 0) + (b << 16) + (c << 8) + d + off) >>> 0;
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

function AddressGrid({ prefixId, version, onCell }: { prefixId: number; version: number; onCell: (offset: number, a?: IpAddress) => void }) {
  const grid = useLoad(() => api.get<PrefixGrid>(`/api/prefixes/${prefixId}/grid`), [prefixId, version]);
  const [showLeases, setShowLeases] = useState(true);
  if (grid.error) return <ErrorBox error={grid.error} />;
  if (!grid.data) return <Spinner />;
  const g = grid.data;
  const addrs = new Map(g.addresses.map((a) => [a.offset, a]));
  const leases = new Map(g.leases.map((l) => [l.offset, l]));
  const rangeAt = (o: number) => g.ranges.find((r) => o >= r.from && o <= r.to);
  const cells = [];
  for (let o = 0; o < g.size; o++) {
    const a = addrs.get(o);
    const l = showLeases ? leases.get(o) : undefined;
    const r = rangeAt(o);
    const special = o === g.network ? 'network' : o === g.broadcast ? 'broadcast' : o === g.gateway ? 'gateway' : null;
    const cls = ['cell', special ?? '', a ? `addr addr-${a.kind}` : '', r ? `range-${r.kind}` : '', l && !a ? 'lease' : ''].filter(Boolean).join(' ');
    const ip = offsetToIp(g.cidr, o);
    const title = [ip, special, a ? `${a.dns_name ?? a.description ?? a.device_path?.split('/').pop() ?? ADDRESS_KIND_LABEL[a.kind]}` : null, r ? `${r.kind.replace('_', ' ')}${r.description ? `: ${r.description}` : ''}` : null, l && !a ? `lease: ${l.hostname ?? l.mac ?? ''}` : null]
      .filter(Boolean)
      .join(' · ');
    cells.push(
      <button
        key={o}
        type="button"
        className={cls}
        title={title}
        aria-label={title}
        disabled={special === 'network' || special === 'broadcast'}
        onClick={() => onCell(o, a)}
      >
        {o % 256}
      </button>,
    );
  }
  return (
    <div className="stack">
      <div className="row small legend">
        <span><i className="cell addr addr-static" /> static</span>
        <span><i className="cell addr addr-dhcp_reservation" /> DHCP reservation</span>
        <span><i className="cell addr addr-dhcp" /> DHCP</span>
        <span><i className="cell range-dhcp_pool" /> DHCP pool</span>
        <span><i className="cell range-reserved" /> reserved range</span>
        <span><i className="cell gateway" /> gateway</span>
        {g.leases.length > 0 && (
          <label className="row">
            <input type="checkbox" checked={showLeases} onChange={(e) => setShowLeases(e.target.checked)} /> <i className="cell lease" /> DHCP leases ({g.leases.length})
          </label>
        )}
      </div>
      <div className="ip-grid">{cells}</div>
    </div>
  );
}

interface FreeRun {
  start: string;
  end: string;
  count: number | string;
  in_pool: boolean;
}

/** Free runs for display: static ones as they are (each is a block you can
 * use), DHCP ones merged into one row per pool, since DHCP hands those out
 * by itself and the gaps between them don't matter. */
export function groupFreeRuns(runs: FreeRun[]): (FreeRun & { spread?: boolean })[] {
  const out: (FreeRun & { spread?: boolean })[] = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    if (r.in_pool && last?.in_pool) {
      last.end = r.end;
      last.count = Number(last.count) + Number(r.count);
      last.spread = true;
    } else {
      out.push({ ...r });
    }
  }
  return out;
}

/** Free addresses as runs: outside the DHCP pools (for static use) and
 * inside them (DHCP will hand those out). */
function FreeAddresses({ prefixId, version, canEdit, onUse }: { prefixId: number; version: number; canEdit?: boolean; onUse: (address: string) => void }) {
  const free = useLoad(
    () =>
      api.get<{ free: number | string; free_outside_pools: number | string; free_in_pools: number | string; runs: FreeRun[]; truncated: boolean }>(
        `/api/prefixes/${prefixId}/free`,
      ),
    [prefixId, version],
  );
  return (
    <Card title="Free addresses" className="mt">
      <ErrorBox error={free.error} onRetry={free.reload} />
      {free.data && (
        <>
          <p className="small">
            <strong>{String(free.data.free_outside_pools)}</strong> free outside the DHCP pools (for static use) ·{' '}
            <strong>{String(free.data.free_in_pools)}</strong> free inside them (DHCP hands those out)
          </p>
          {free.data.runs.length === 0 ? (
            <Empty title="No free addresses" />
          ) : (
            <Table
              rows={groupFreeRuns(free.data.runs)}
              rowKey={(r) => r.start}
              columns={[
                {
                  key: 'range',
                  label: 'Free',
                  render: (r) => (
                    <>
                      <span className="mono">{r.start === r.end ? r.start : `${r.start} – ${r.end}`}</span>
                      {r.spread && <div className="small muted">spread through the pool, between addresses in use</div>}
                    </>
                  ),
                },
                { key: 'count', label: 'Free', render: (r) => String(r.count), className: 'num' },
                { key: 'where', label: 'For', render: (r) => (r.in_pool ? <Badge tone="info">DHCP hands these out</Badge> : <Badge tone="ok">static use</Badge>) },
                ...(canEdit
                  ? [{ key: 'use', label: '', render: (r: FreeRun) => (r.in_pool ? null : <Button variant="ghost" onClick={() => onUse(r.start)}>Use {r.start}</Button>) }]
                  : []),
              ]}
            />
          )}
          {free.data.truncated && <p className="small muted">Only the first 500 runs are listed.</p>}
        </>
      )}
    </Card>
  );
}
